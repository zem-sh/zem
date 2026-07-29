use crate::builders::Addon;

fn serialize_commands(commands: &[crate::builders::Command], prefix: &str, toml: &mut String) {
    for cmd in commands {
        toml.push_str(&format!("\n{}\nname = \"{}\"\n", prefix, cmd.name));
        if !cmd.title.is_empty() {
            toml.push_str(&format!("title = \"{}\"\n", cmd.title));
        }
        if !cmd.description.is_empty() {
            toml.push_str(&format!("description = \"{}\"\n", cmd.description));
        }
        if !cmd.icon.is_empty() {
            toml.push_str(&format!("icon = \"{}\"\n", cmd.icon));
        }
        for opt in &cmd.options {
            toml.push_str(&format!(
                "\n{}.option\nname = \"{}\"\nlabel = \"{}\"\ntype = \"{}\"\n",
                prefix, opt.name, opt.label, opt.option_type
            ));
            if !opt.default.is_empty() {
                toml.push_str(&format!("default = \"{}\"\n", opt.default));
            }
            for choice in &opt.choices {
                toml.push_str(&format!(
                    "\n{}.option.choice\nvalue = \"{}\"\nlabel = \"{}\"\n",
                    prefix, choice.value, choice.label
                ));
            }
        }
    }
}

/// Generate a TOML manifest from an Addon definition.
pub(crate) fn generate_manifest(addon: &Addon) -> String {
    let platforms = addon.platforms.iter().map(|p| format!("\"{}\"", p)).collect::<Vec<_>>().join(", ");
    let mut toml = format!(
        "id               = \"{}\"\nname             = \"{}\"\nversion          = \"{}\"\ndescription      = \"{}\"\nauthor           = \"{}\"\nmin_zem_version = \"{}\"\nplatforms        = [{}]\n",
        addon.id, addon.name, addon.version, addon.description, addon.author, addon.min_zem_version, platforms,
    );

    for pane in &addon.panes {
        toml.push_str(&format!("\n[[pane]]\nname = \"{}\"\n", pane.name));
        if let Some(ref collection) = pane.collection {
            toml.push_str(&format!("collection = \"{}\"\n", collection));
        }
        serialize_commands(&pane.commands, "[[pane.command]]", &mut toml);
    }

    for event in &addon.app_events {
        toml.push_str(&format!("\n[[event]]\ntype = \"{}\"\n", event.event_type));
    }

    for action in &addon.actions {
        toml.push_str(&format!("\n[[action]]\nid = \"{}\"\n", action.id));
        if !action.title.is_empty() {
            toml.push_str(&format!("title = \"{}\"\n", action.title));
        }
        if !action.icon.is_empty() {
            toml.push_str(&format!("icon = \"{}\"\n", action.icon));
        }
        if !action.description.is_empty() {
            toml.push_str(&format!("description = \"{}\"\n", action.description));
        }
        if !action.action.is_empty() {
            toml.push_str(&format!("action = \"{}\"\n", action.action));
        }
    }

    for cmd in &addon.global_commands {
        toml.push_str(&format!("\n[[action]]\nid = \"{}\"\n", cmd.name));
        if !cmd.title.is_empty() {
            toml.push_str(&format!("title = \"{}\"\n", cmd.title));
        }
        if !cmd.icon.is_empty() {
            toml.push_str(&format!("icon = \"{}\"\n", cmd.icon));
        }
        if !cmd.description.is_empty() {
            toml.push_str(&format!("description = \"{}\"\n", cmd.description));
        }
        toml.push_str(&format!("action = \"{}\"\n", cmd.name));
    }

    for field in &addon.config_fields {
        toml.push_str(&format!("\n[[config]]\nname = \"{}\"\n", field.name));
        if !field.label.is_empty() && field.label != field.name {
            toml.push_str(&format!("label = \"{}\"\n", field.label));
        }
        toml.push_str(&format!("type = \"{}\"\n", field.field_type));
        if !field.default.is_empty() {
            toml.push_str(&format!("default = \"{}\"\n", field.default));
        }
        if !field.description.is_empty() {
            toml.push_str(&format!("description = \"{}\"\n", field.description));
        }
        for choice in &field.choices {
            toml.push_str(&format!("\n[[config.choice]]\nvalue = \"{}\"\nlabel = \"{}\"\n", choice.value, choice.label));
        }
    }

    toml
}
