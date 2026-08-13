# Tasks, environments & variables

- **Tasks**: named commands with descriptions, dependencies, per-task allowed runners, status + last exit code + output history, task-run history, and cancellation
- **Environments**: per-project environment sets (development, staging, …), switchable per project
- **Variables**: key/value pairs per environment with server-side **variable resolution** in task commands (`[[KEY]]`, plus built-ins `[[PROJECT_NAME]]`, `[[CWD]]`)
