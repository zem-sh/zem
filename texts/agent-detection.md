# Coding-agent detection (headless)

Zem watches every terminal pane and **detects coding agents running inside it** — no wrapper, no plugin, works with whatever agent you run in the shell:

- **21 agents supported out of the box**: Pi, Claude Code, Codex, Gemini CLI, Cursor, Devin, Antigravity, Cline, OMP, Mastra Code, OpenCode, GitHub Copilot, Kimi Code, Kiro, Droid, Amp, Grok, Hermes, Kilo Code, Qoder, Maki
- Detects agents by process tree + command line (aliases and path fragments handle `npx`/node-wrapped installs)
- Reads the agent's **live status** — `working` / `idle` / `blocked` (waiting on a permission prompt, y/n, select) / `error` — from terminal output, on-screen TUI state, and title spinners (including braille spinners), with full-screen TUI support and stale-screen staleness heuristics
- Pane status reflects the agent: an agent pane shows `working`, `blocked`, or `done` (finished while unfocused, awaiting review) instead of a generic command status
- Detected agents land in a live **Agents collection** in the sidebar, and a status-bar **Agents action** lists every running agent (agent name · colored status, clickable to jump to the pane)
- Per-agent toggles and custom status markers, applied live without restarts; agent errors surface as notifications with the failure message
