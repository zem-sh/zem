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
        assert!(toml.contains(&format!(
            "min_zem_protocol_version = {}",
            zem_addon_protocol::ADDON_PROTOCOL_VERSION
        )));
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
    fn pane_variants_are_written_under_their_pane_and_ask_for_protocol_four() {
        let toml = generate_manifest(
            &Addon::new()
                .id("sh.zem.base")
                .name("base")
                .pane(
                    crate::builders::Pane::new("terminal").variant(
                        crate::builders::PaneVariant::new("claude", "Claude Code")
                            .icon("nerd:sparkle")
                            .description("Run Claude Code")
                            .params(serde_json::json!({ "command": "claude" })),
                    ),
                )
                .pane(crate::builders::Pane::new("notes")),
        );
        let terminal = toml
            .split("[[pane]]")
            .find(|section| section.starts_with("\nname = \"terminal\""))
            .expect("terminal pane present");
        assert!(terminal.contains("[[pane.variant]]"));
        assert!(terminal.contains("id = \"claude\""));
        assert!(terminal.contains("title = \"Claude Code\""));
        assert!(terminal.contains("icon = \"nerd:sparkle\""));
        assert!(terminal.contains("description = \"Run Claude Code\""));
        assert!(terminal.contains("params = \"{\\\"command\\\":\\\"claude\\\"}\""));
        let notes = toml
            .split("[[pane]]")
            .find(|section| section.starts_with("\nname = \"notes\""))
            .expect("notes pane present");
        assert!(!notes.contains("[[pane.variant]]"));
        assert!(toml.contains(&format!(
            "min_zem_protocol_version = {}",
            zem_addon_protocol::ADDON_PROTOCOL_VERSION
        )));
    }

    #[test]
    fn variants_without_params_omit_the_key_and_plain_panes_stay_at_protocol_one() {
        let with_variant = generate_manifest(
            &Addon::new().id("sh.zem.base").name("base").pane(
                crate::builders::Pane::new("explorer")
                    .variant(crate::builders::PaneVariant::new("home", "Home directory")),
            ),
        );
        assert!(!with_variant.contains("params ="));
        assert!(with_variant.contains("[[pane.variant]]"));
        assert!(with_variant.contains(&format!(
            "min_zem_protocol_version = {}",
            zem_addon_protocol::ADDON_PROTOCOL_VERSION
        )));

        let plain = generate_manifest(
            &Addon::new()
                .id("sh.zem.base")
                .name("base")
                .pane(crate::builders::Pane::new("notes")),
        );
        assert!(!plain.contains("[[pane.variant]]"));
        assert!(plain.contains(&format!(
            "min_zem_protocol_version = {}",
            zem_addon_protocol::ADDON_PROTOCOL_VERSION
        )));
    }

    #[test]
    fn pane_scoped_config_fields_are_written_and_ask_for_protocol_five() {
        let toml = generate_manifest(
            &Addon::new()
                .id("sh.zem.base")
                .name("base")
                .pane(crate::builders::Pane::new("terminal"))
                .config(
                    crate::builders::ConfigField::new("max_scrollback_size")
                        .pane("terminal")
                        .default("10"),
                )
                .config(crate::builders::ConfigField::new("time_format").default("24h")),
        );
        let scoped = toml
            .split("[[config]]")
            .find(|section| section.starts_with("\nname = \"max_scrollback_size\""))
            .expect("scoped config present");
        assert!(scoped.contains("pane = \"terminal\""));
        let global = toml
            .split("[[config]]")
            .find(|section| section.starts_with("\nname = \"time_format\""))
            .expect("global config present");
        assert!(!global.contains("pane ="));
        assert!(toml.contains(&format!(
            "min_zem_protocol_version = {}",
            zem_addon_protocol::ADDON_PROTOCOL_VERSION
        )));
    }

    #[test]
    fn sectioned_config_fields_write_section_and_group_and_ask_for_protocol_six() {
        let toml = generate_manifest(
            &Addon::new()
                .id("sh.zem.base")
                .name("base")
                .pane(crate::builders::Pane::new("terminal"))
                .config(
                    crate::builders::ConfigField::new("agents.claude.enabled")
                        .pane("terminal")
                        .section("Detect")
                        .group("Claude Code")
                        .label("Enabled")
                        .field_type("boolean")
                        .default("true"),
                )
                .config(
                    crate::builders::ConfigField::new("agents.enabled")
                        .pane("terminal")
                        .section("Detect")
                        .field_type("boolean"),
                ),
        );
        let scoped = toml
            .split("[[config]]")
            .find(|section| section.starts_with("\nname = \"agents.claude.enabled\""))
            .expect("agent config present");
        assert!(scoped.contains("section = \"Detect\""));
        assert!(scoped.contains("group = \"Claude Code\""));
        let master = toml
            .split("[[config]]")
            .find(|section| section.starts_with("\nname = \"agents.enabled\""))
            .expect("master config present");
        assert!(master.contains("section = \"Detect\""));
        assert!(!master.contains("group ="));
        assert!(toml.contains(&format!(
            "min_zem_protocol_version = {}",
            zem_addon_protocol::ADDON_PROTOCOL_VERSION
        )));
    }

    #[test]
    fn pane_operations_write_requires_instance_explicitly() {
        let toml = generate_manifest(
            &Addon::new().id("sh.zem.base").name("base").pane(
                crate::builders::Pane::new("explorer")
                    .query("list_directory", |_req, _ctx| async {
                        Ok(serde_json::json!({}))
                    })
                    .kind_only_query("search_dirs", |_req, _ctx| async {
                        Ok(serde_json::json!({}))
                    })
                    .kind_only_mutation("stage_upload", |_req, _ctx| async {
                        Ok(serde_json::json!({}))
                    }),
            ),
        );
        let list = toml
            .split("[[pane.query]]")
            .find(|section| section.starts_with("\nname = \"list_directory\""))
            .expect("instance query present");
        assert!(list.contains("requires_instance = true"));
        let search = toml
            .split("[[pane.query]]")
            .find(|section| section.starts_with("\nname = \"search_dirs\""))
            .expect("kind-only query present");
        assert!(search.contains("requires_instance = false"));
        let upload = toml
            .split("[[pane.mutation]]")
            .find(|section| section.starts_with("\nname = \"stage_upload\""))
            .expect("kind-only mutation present");
        assert!(upload.contains("requires_instance = false"));
    }

    #[test]
    fn top_level_operations_are_written_with_scope_and_without_panes() {
        let toml = generate_manifest(
            &Addon::new()
                .id("com.example.repo")
                .name("repo")
                .query(
                    "repository_status",
                    crate::builders::OperationScope::Session,
                    |_req, _ctx| async { Ok(serde_json::json!({})) },
                )
                .mutation(
                    "refresh_index",
                    crate::builders::OperationScope::Server,
                    |_req, _ctx| async { Ok(serde_json::json!({})) },
                ),
        );
        let query = toml
            .split("[[query]]")
            .find(|section| section.contains("name = \"repository_status\""))
            .expect("session query present");
        assert!(query.contains("scope = \"session\""));
        let mutation = toml
            .split("[[mutation]]")
            .find(|section| section.contains("name = \"refresh_index\""))
            .expect("server mutation present");
        assert!(mutation.contains("scope = \"server\""));
        assert!(!toml.contains("[[pane]]"));
    }

    #[test]
    fn backend_operation_params_render_as_nested_tables() {
        use crate::builders::{BackendOperation, OperationParam, OperationScope};
        let toml = generate_manifest(
            &Addon::new().id("com.example.repo").name("repo").operation(
                BackendOperation::mutation(
                    "create_worktree",
                    OperationScope::Server,
                    |_req, _ctx| async { Ok(serde_json::json!({})) },
                )
                .title("Create worktree")
                .description("Create a session for a worktree")
                .params(vec![
                    OperationParam::string("path")
                        .title("Worktree path")
                        .required(),
                    OperationParam::boolean("reuse").default_value("false"),
                    OperationParam::select("mode", &[("worktree", "Worktree"), ("clone", "Clone")]),
                ]),
            ),
        );
        assert!(toml.contains("[[mutation]]\nname = \"create_worktree\"\nscope = \"server\"\ntitle = \"Create worktree\"\ndescription = \"Create a session for a worktree\""));
        assert!(toml.contains("[[mutation.params]]\nname = \"path\"\ntype = \"string\"\ntitle = \"Worktree path\"\nrequired = true"));
        assert!(toml.contains(
            "[[mutation.params]]\nname = \"reuse\"\ntype = \"boolean\"\ndefault = \"false\""
        ));
        assert!(toml.contains("[[mutation.params]]\nname = \"mode\"\ntype = \"select\""));
        assert!(
            toml.contains("[[mutation.params.choice]]\nvalue = \"worktree\"\nlabel = \"Worktree\"")
        );
        assert!(toml.contains("[[mutation.params.choice]]\nvalue = \"clone\"\nlabel = \"Clone\""));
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
            "\n{}\nname = \"{}\"\nrequires_instance = {}\n",
            prefix,
            toml_string(&operation.name),
            operation.requires_instance
        ));
    }
}

fn serialize_backend_operations(
    operations: &[crate::builders::BackendOperation],
    table: &str,
    toml: &mut String,
) {
    for operation in operations {
        toml.push_str(&format!(
            "\n[[{}]]\nname = \"{}\"\nscope = \"{}\"\n",
            table,
            toml_string(&operation.name),
            operation.scope.as_str()
        ));
        if !operation.title.is_empty() {
            toml.push_str(&format!("title = \"{}\"\n", toml_string(&operation.title)));
        }
        if !operation.description.is_empty() {
            toml.push_str(&format!(
                "description = \"{}\"\n",
                toml_string(&operation.description)
            ));
        }
        if !operation.icon.is_empty() {
            toml.push_str(&format!("icon = \"{}\"\n", toml_string(&operation.icon)));
        }
        for param in &operation.params {
            toml.push_str(&format!(
                "\n[[{}.params]]\nname = \"{}\"\ntype = \"{}\"\n",
                table,
                toml_string(&param.name),
                param.param_type.as_str()
            ));
            if !param.title.is_empty() {
                toml.push_str(&format!("title = \"{}\"\n", toml_string(&param.title)));
            }
            if !param.description.is_empty() {
                toml.push_str(&format!(
                    "description = \"{}\"\n",
                    toml_string(&param.description)
                ));
            }
            if param.required {
                toml.push_str("required = true\n");
            }
            if !param.default_value.is_empty() {
                toml.push_str(&format!(
                    "default = \"{}\"\n",
                    toml_string(&param.default_value)
                ));
            }
            if !param.placeholder.is_empty() {
                toml.push_str(&format!(
                    "placeholder = \"{}\"\n",
                    toml_string(&param.placeholder)
                ));
            }
            for choice in &param.choices {
                toml.push_str(&format!(
                    "\n[[{}.params.choice]]\nvalue = \"{}\"\nlabel = \"{}\"\n",
                    table,
                    toml_string(&choice.value),
                    toml_string(&choice.label)
                ));
            }
        }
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
        toml.push_str(&format!(
            "author           = \"{}\"\n",
            toml_string(&addon.author)
        ));
    }
    if !addon.repository.is_empty() {
        toml.push_str(&format!(
            "repository       = \"{}\"\n",
            toml_string(&addon.repository)
        ));
    }
    // Every SDK request now requires trusted execution metadata from the host.
    let protocol_version = addon
        .min_zem_protocol_version
        .max(zem_addon_protocol::ADDON_PROTOCOL_VERSION);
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

    serialize_backend_operations(&addon.backend_queries, "query", &mut toml);
    serialize_backend_operations(&addon.backend_mutations, "mutation", &mut toml);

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
        for variant in &pane.variants {
            toml.push_str(&format!(
                "\n[[pane.variant]]\nid = \"{}\"\ntitle = \"{}\"\n",
                toml_string(&variant.id),
                toml_string(&variant.title)
            ));
            if !variant.icon.is_empty() {
                toml.push_str(&format!("icon = \"{}\"\n", toml_string(&variant.icon)));
            }
            if !variant.description.is_empty() {
                toml.push_str(&format!(
                    "description = \"{}\"\n",
                    toml_string(&variant.description)
                ));
            }
            let has_params = match &variant.params {
                serde_json::Value::Null => false,
                serde_json::Value::Object(map) => !map.is_empty(),
                _ => true,
            };
            if has_params {
                let params =
                    serde_json::to_string(&variant.params).unwrap_or_else(|_| "{}".to_string());
                toml.push_str(&format!("params = \"{}\"\n", toml_string(&params)));
            }
        }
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
        if !field.pane.is_empty() {
            toml.push_str(&format!("pane = \"{}\"\n", toml_string(&field.pane)));
        }
        if !field.section.is_empty() {
            toml.push_str(&format!("section = \"{}\"\n", toml_string(&field.section)));
        }
        if !field.group.is_empty() {
            toml.push_str(&format!("group = \"{}\"\n", toml_string(&field.group)));
        }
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
