use anyhow::Result;

pub(crate) fn handle_integration() -> Result<()> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string());
    let shell_name = std::path::Path::new(&shell)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("sh");

    println!("# Maal shell integration for command status tracking");
    println!("# Add this to your shell config (~/.zshrc, ~/.bashrc, etc.)");
    println!("#");
    println!("# This enables the server to track command status (running/idle/error)");
    println!("# via OSC 1337 escape sequences.");
    println!();

    match shell_name {
        "zsh" => {
            println!("# Detected shell: zsh");
            println!("function preexec() {{");
            println!("    printf '\\033]1337;CmdText;%s\\007' \"$1\"");
            println!("    printf '\\033]1337;CmdStart\\007'");
            println!("}}");
            println!();
            println!("function precmd() {{");
            println!("    printf '\\033]1337;CmdEnd;exit=%d\\007' $?");
            println!("    printf '\\033]7;file://%s%s\\007' \"$(hostname -s)\" \"$PWD\"");
            println!("}}");
        }
        "bash" => {
            println!("# Detected shell: bash");
            println!("__maal_cmd_start() {{");
            println!("    printf '\\033]1337;CmdText;%s\\007' \"$BASH_COMMAND\"");
            println!("    printf '\\033]1337;CmdStart\\007'");
            println!("}}");
            println!("__maal_cmd_end() {{ printf '\\033]1337;CmdEnd;exit=%d\\007' $?; }}");
            println!("__maal_cwd_report() {{ printf '\\033]7;file://%s%s\\007' \"$(hostname -s)\" \"$PWD\"; }}");
            println!("trap '__maal_cmd_start' DEBUG");
            println!("PROMPT_COMMAND=\"${{PROMPT_COMMAND:+$PROMPT_COMMAND;}} __maal_cmd_end; __maal_cwd_report\"");
        }
        _ => {
            println!("# Detected shell: {} (generic)", shell_name);
            println!("# Place these in your shell's pre-command and post-command hooks:");
            println!();
            println!("# Before each command:");
            println!("printf '\\033]1337;CmdStart\\007'");
            println!();
            println!("# After each command (with exit code in $?):");
            println!("# printf '\\033]1337;CmdEnd;exit=%d\\007' $?");
        }
    }

    println!();
    println!("# To verify, run: maal-server integration --test");
    Ok(())
}
