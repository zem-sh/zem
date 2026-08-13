# Terminal pane

- Full PTY terminal with configurable scrollback (default 10 MB), **scrollback persistence & autosave** to the database — a pane keeps its history across reconnects and restarts
- **Shell integration** (zsh / bash / fish, auto-injected) using OSC 7 + OSC 133: live CWD tracking, dynamic pane titles (current directory or running command), command start/end detection, exit codes, and "running / idle / error" pane status
- Command completion **notifications** (configurable duration threshold, opt-in for successes, failures always notify)
- **Launch mode** — a pane can run a command directly (`launch.command`), with the running program as its title and its process lifecycle handled headlessly
- Replay of the last command after reconnect
