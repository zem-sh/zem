# Version Control pane

- Full git workflow: status, **staging/unstaging**, discard, commit, log, diff (per-file and diff stats)
- Branches: list, create, checkout, delete — plus branch switching straight from the status bar
- **Stashes**: create, list, pop, drop
- **Conflict resolution**: read conflicted files, resolve inline with an interactive conflict resolver
- **GitHub integration**: repo info, PR list/detail/reviews, issues, **create / merge / update PRs**, checkout a PR into a local branch (`pr-<number>`) — token stored in addon settings, rate-limit awareness
- Live status bar items: current branch, uncommitted-change count, ahead/behind vs upstream — all reactive to file changes and CWD changes via the server file watcher
