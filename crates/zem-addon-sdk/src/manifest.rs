use crate::builders::Addon;

#[cfg(test)]
mod tests {
    use super::generate_manifest;
    use crate::builders::Addon;

    #[test]
    fn repository_is_written_when_set() {
        let toml = generate_manifest(
            &Addon::new()
                .id("sh.zem.base")
                .name("base")
                .repository("https://github.com/zem-sh/base"),
        );
        assert!(toml.contains("repository       = \"https://github.com/zem-sh/base\""));
    }

    #[test]
    fn repository_line_is_omitted_when_unset() {
        let toml = generate_manifest(&Addon::new().id("sh.zem.base").name("base"));
        assert!(!toml.contains("repository"));
    }

    #[test]
    fn a_pane_that_serves_an_origin_says_so_and_asks_for_the_protocol_that_knows_it() {
        let toml = generate_manifest(
            &Addon::new().id("sh.zem.base").name("base").pane(
                crate::builders::Pane::new("browser")
                    .serve(|_request, _ctx| async { Err("nothing here".to_string()) }),
            ),
        );
        assert!(toml.contains("serves_origin = true"));
        assert!(toml.contains(&format!(
            "min_zem_protocol_version = {}",
            zem_addon_protocol::ADDON_PROTOCOL_VERSION
        )));
    }

    #[test]
    fn a_pane_that_serves_nothing_says_nothing() {
        let toml = generate_manifest(
            &Addon::new()
                .id("sh.zem.base")
                .name("base")
                .pane(crate::builders::Pane::new("notes")),
        );
        assert!(!toml.contains("serves_origin"));
        assert!(toml.contains("min_zem_protocol_version = 1"));
    }

    #[test]
    fn collection_default_enabled_is_only_written_when_false() {
        let toml = generate_manifest(
            &Addon::new()
                .id("sh.zem.base")
                .name("base")
                .collection("Agents", "Agents")
                .collection_with_default_enabled("Explorer", "Explorer", false),
        );
        let explorer = toml
            .split("[[collection]]")
            .find(|section| section.contains("id = \"Explorer\""))
            .expect("Explorer collection present");
        assert!(explorer.contains("default_enabled = false"));
        let agents = toml
            .split("[[collection]]")
            .find(|section| section.contains("id = \"Agents\""))
            .expect("Agents collection present");
        assert!(!agents.contains("default_enabled"));
    }

    #[test]
    fn a_layout_engine_is_written_and_asks_for_the_protocol_that_knows_it() {
        let toml = generate_manifest(
            &Addon::new()
                .id("com.example.wm")
                .name("wm")
                .layout(crate::builders::Layout::new("i3").title("i3")),
        );
        assert!(toml.contains("[[layout]]"));
        assert!(toml.contains("name = \"i3\""));
        assert!(toml.contains("title = \"i3\""));
        assert!(toml.contains(&format!(
            "min_zem_protocol_version = {}",
            zem_addon_protocol::ADDON_PROTOCOL_VERSION
        )));
    }
}

fn toml_string(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('\n', "\\n")
        .replace('\r', "\\r")
}

fn serialize_operations(
    operations: &[crate::builders::PaneOperation],
    prefix: &str,
    toml: &mut String,
) {
    for operation in operations {
        toml.push_str(&format!(
            "\n{}\nname = \"{}\"\n",
            prefix,
            toml_string(&operation.name)
        ));
    }
}

/// Generate a TOML manifest from an Addon definition.
pub fn generate_manifest(addon: &Addon) -> String {
    let platforms = addon
        .platforms
        .iter()
        .map(|platform| format!("\"{}\"", toml_string(platform)))
        .collect::<Vec<_>>()
        .join(", ");
    let mut toml = format!(
        "id               = \"{}\"\nname             = \"{}\"\nversion          = \"{}\"\ndescription      = \"{}\"\n",
        toml_string(&addon.id),
        toml_string(&addon.name),
        toml_string(&addon.version),
        toml_string(&addon.description),
    );
    if !addon.author.is_empty() {
        toml.push_str(&format!("author           = \"{}\"\n", toml_string(&addon.author)));
    }
    if !addon.repository.is_empty() {
        toml.push_str(&format!(
            "repository       = \"{}\"\n",
            toml_string(&addon.repository)
        ));
    }
    // A pane that serves a local origin says so in its manifest, and the host
    // that reads it has to be one that knows the key: an older host would fail
    // to parse the manifest at all, so the addon asks for the version that
    // understands it.
    let protocol_version = if addon.panes.iter().any(|pane| pane.serve_handler.is_some())
        || !addon.layouts.is_empty()
    {
        addon
            .min_zem_protocol_version
            .max(zem_addon_protocol::ADDON_PROTOCOL_VERSION)
    } else {
        addon.min_zem_protocol_version
    };
    toml.push_str(&format!(
        "min_zem_version = \"{}\"\nmin_zem_protocol_version = {}\nplatforms        = [{}]\n",
        toml_string(&addon.min_zem_version),
        protocol_version,
        platforms,
    ));
    if !addon.required_zem_capabilities.is_empty() {
        let capabilities = addon
            .required_zem_capabilities
            .iter()
            .map(|capability| format!("\"{}\"", toml_string(capability)))
            .collect::<Vec<_>>()
            .join(", ");
        toml.push_str(&format!("required_zem_capabilities = [{}]\n", capabilities));
    }

    for pane in &addon.panes {
        toml.push_str(&format!(
            "\n[[pane]]\nname = \"{}\"\n",
            toml_string(&pane.name)
        ));
        if !pane.icon.is_empty() {
            toml.push_str(&format!("icon = \"{}\"\n", toml_string(&pane.icon)));
        }
        if let Some(collection) = &pane.collection {
            toml.push_str(&format!("collection = \"{}\"\n", toml_string(collection)));
        }
        if pane.serve_handler.is_some() {
            toml.push_str("serves_origin = true\n");
        }
        serialize_operations(&pane.queries, "[[pane.query]]", &mut toml);
        serialize_operations(&pane.mutations, "[[pane.mutation]]", &mut toml);
    }

    for layout in &addon.layouts {
        toml.push_str(&format!(
            "\n[[layout]]\nname = \"{}\"\n",
            toml_string(&layout.name)
        ));
        if !layout.title.is_empty() {
            toml.push_str(&format!("title = \"{}\"\n", toml_string(&layout.title)));
        }
    }

    for collection in &addon.collections {
        toml.push_str(&format!(
            "\n[[collection]]\nid = \"{}\"\n",
            toml_string(&collection.id)
        ));
        if !collection.name.is_empty() && collection.name != collection.id {
            toml.push_str(&format!("name = \"{}\"\n", toml_string(&collection.name)));
        }
        if !collection.default_enabled {
            toml.push_str("default_enabled = false\n");
        }
    }

    for event in &addon.app_events {
        toml.push_str(&format!(
            "\n[[event]]\ntype = \"{}\"\n",
            toml_string(&event.event_type)
        ));
    }

    for action in &addon.actions {
        toml.push_str(&format!(
            "\n[[action]]\nid = \"{}\"\n",
            toml_string(&action.id)
        ));
        if action.handler.is_some() {
            toml.push_str("executable = true\n");
        }
        if !action.requires_write {
            toml.push_str("requires_write = false\n");
        }
        if !action.title.is_empty() {
            toml.push_str(&format!("title = \"{}\"\n", toml_string(&action.title)));
        }
        if !action.icon.is_empty() {
            toml.push_str(&format!("icon = \"{}\"\n", toml_string(&action.icon)));
        }
        if !action.description.is_empty() {
            toml.push_str(&format!(
                "description = \"{}\"\n",
                toml_string(&action.description)
            ));
        }
        if !action.location.is_empty() {
            toml.push_str(&format!(
                "location = \"{}\"\n",
                toml_string(&action.location)
            ));
        }
    }

    for field in &addon.config_fields {
        toml.push_str(&format!(
            "\n[[config]]\nname = \"{}\"\n",
            toml_string(&field.name)
        ));
        if !field.label.is_empty() && field.label != field.name {
            toml.push_str(&format!("label = \"{}\"\n", toml_string(&field.label)));
        }
        toml.push_str(&format!("type = \"{}\"\n", toml_string(&field.field_type)));
        if !field.default.is_empty() {
            toml.push_str(&format!("default = \"{}\"\n", toml_string(&field.default)));
        }
        if !field.description.is_empty() {
            toml.push_str(&format!(
                "description = \"{}\"\n",
                toml_string(&field.description)
            ));
        }
        for choice in &field.choices {
            toml.push_str(&format!(
                "\n[[config.choice]]\nvalue = \"{}\"\nlabel = \"{}\"\n",
                toml_string(&choice.value),
                toml_string(&choice.label)
            ));
        }
    }

    toml
}
