use crate::builders::Addon;

/// Generate a TOML manifest from an Addon definition.
pub(crate) fn generate_manifest(addon: &Addon) -> String {
    let platforms = addon.platforms.iter().map(|p| format!("\"{}\"", p)).collect::<Vec<_>>().join(", ");
    let mut toml = format!(
        "id               = \"{}\"\nname             = \"{}\"\nversion          = \"{}\"\ndescription      = \"{}\"\nauthor           = \"{}\"\nmin_zem_version = \"{}\"\nplatforms        = [{}]\n",
        addon.id, addon.name, addon.version, addon.description, addon.author, addon.min_zem_version, platforms,
    );

    for cmd in &addon.global_commands {
        toml.push_str(&format!("\n[[command]]\nname = \"{}\"\n", cmd.name));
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
            toml.push_str(&format!("\n[[command.option]]\nname = \"{}\"\nlabel = \"{}\"\ntype = \"{}\"\n", opt.name, opt.label, opt.option_type));
            if !opt.default.is_empty() {
                toml.push_str(&format!("default = \"{}\"\n", opt.default));
            }
            for choice in &opt.choices {
                toml.push_str(&format!("\n[[command.option.choice]]\nvalue = \"{}\"\nlabel = \"{}\"\n", choice.value, choice.label));
            }
        }
    }

    for pane in &addon.panes {
        toml.push_str(&format!("\n[[pane]]\nname = \"{}\"\n", pane.name));
        if let Some(ref collection) = pane.collection {
            toml.push_str(&format!("collection = \"{}\"\n", collection));
        }
        for cmd in &pane.commands {
            toml.push_str(&format!("\n[[pane.command]]\nname = \"{}\"\n", cmd.name));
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
                toml.push_str(&format!("\n[[pane.command.option]]\nname = \"{}\"\nlabel = \"{}\"\ntype = \"{}\"\n", opt.name, opt.label, opt.option_type));
                if !opt.default.is_empty() {
                    toml.push_str(&format!("default = \"{}\"\n", opt.default));
                }
                for choice in &opt.choices {
                    toml.push_str(&format!("\n[[pane.command.option.choice]]\nvalue = \"{}\"\nlabel = \"{}\"\n", choice.value, choice.label));
                }
            }
        }
    }

    for event in &addon.app_events {
        toml.push_str(&format!("\n[[event]]\ntype = \"{}\"\n", event.event_type));
    }

    for status in &addon.statuses {
        toml.push_str(&format!("\n[[status]]\nid = \"{}\"\n", status.id));
        if !status.action.is_empty() {
            toml.push_str(&format!("action = \"{}\"\n", status.action));
        }
    }

    toml
}
