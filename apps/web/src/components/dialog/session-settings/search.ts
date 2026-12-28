import type { DialogSearchItem } from '../dialog-layout'
import type { TaskExecutor } from '@/lib/api/types'

const ITEMS: DialogSearchItem[] = [
  {
    id: 'session-general-color',
    tab: 'general',
    title: 'Color',
    description: 'Pick a background color or keep the default surface',
    keywords: ['appearance', 'background', 'sidebar', 'theme', 'session color'],
    section: 'APPEARANCE',
    targetId: 'session-general-color',
  },
  {
    id: 'session-general-color-default',
    tab: 'general',
    title: 'Default session color',
    description: 'Use the default surface for this session',
    keywords: ['appearance', 'background', 'reset color'],
    section: 'APPEARANCE',
    targetId: 'session-general-color',
  },
  {
    id: 'session-general-default-layout',
    tab: 'general',
    title: 'Default Layout',
    description: 'Layout engine new tabs in this session start on',
    keywords: ['layout', 'default', 'tiling', 'floating', 'engine', 'addon', 'new tab'],
    section: 'DEFAULT LAYOUT',
    targetId: 'session-general-default-layout',
  },
  {
    id: 'session-general-default-layout-inherit',
    tab: 'general',
    title: 'Use server default layout',
    description: 'Inherit the server default layout for new tabs in this session',
    keywords: ['layout', 'inherit', 'server default', 'reset layout'],
    section: 'DEFAULT LAYOUT',
    targetId: 'session-general-default-layout',
  },
  {
    id: 'session-directory-current',
    tab: 'general',
    title: 'Current directory',
    description: 'The directory new panes start in',
    keywords: ['cwd', 'working directory', 'folder', 'path', 'directory'],
    section: 'DIRECTORY',
    targetId: 'session-directory-current',
  },
  {
    id: 'session-directory-search',
    tab: 'general',
    title: 'Change working directory',
    description: 'Search or type a path for new panes',
    keywords: ['cwd', 'directory', 'folder', 'path', 'search path'],
    section: 'DIRECTORY',
    targetId: 'session-directory-search',
  },
  {
    id: 'session-directory-save',
    tab: 'general',
    title: 'Save session settings',
    description: 'Apply the session color and working directory changes',
    keywords: ['cwd', 'directory', 'save', 'color'],
    section: 'DIRECTORY',
    targetId: 'session-directory',
  },
  {
    id: 'session-tasks',
    tab: 'tasks',
    title: 'Tasks',
    description: 'Bash scripts you can run for this session.',
    keywords: ['task', 'script', 'automation', 'run'],
    targetId: 'session-tasks',
  },
  {
    id: 'session-tasks-add',
    tab: 'tasks',
    title: 'Add Task',
    description: 'Create a Bash script you can run for this session',
    keywords: ['new task', 'script', 'add task'],
    targetId: 'session-tasks',
  },
  {
    id: 'session-environments',
    tab: 'environments',
    title: 'Environments',
    description: 'Manage where your session variables are available.',
    keywords: ['environment', 'variables', 'staging', 'production'],
    targetId: 'session-environments',
  },
  {
    id: 'session-environments-add',
    tab: 'environments',
    title: 'Add Environment',
    description: 'Create an environment to organize session variables',
    keywords: ['new environment', 'variables'],
    targetId: 'session-environments',
  },
  {
    id: 'session-environments-create',
    tab: 'environments',
    title: 'Create an environment',
    description: 'Create an environment first to add variables',
    keywords: ['new environment', 'variables'],
    targetId: 'session-environments',
  },
  {
    id: 'session-variables',
    tab: 'variables',
    title: 'Environment Variables',
    description: 'Values available to this session.',
    keywords: ['env', 'variables', 'secrets'],
    targetId: 'session-variables',
  },
  {
    id: 'session-variables-add',
    tab: 'variables',
    title: 'Add Variable',
    description: 'Add an environment variable to this session',
    keywords: ['env', 'variable', 'name', 'value'],
    targetId: 'session-variables',
  },
  {
    id: 'session-variables-filter',
    tab: 'variables',
    title: 'Filter variables by environment',
    description: 'Show variables from all environments or a single environment',
    keywords: ['environment', 'filter', 'all environments'],
    targetId: 'session-variables',
  },
]

export const SESSION_SETTINGS_SEARCH_ITEMS: readonly DialogSearchItem[] = ITEMS

export function buildSessionTaskSearchItems(
  tasks: readonly {
    name: string
    script: string
    executor?: TaskExecutor
    description: string
    depends: readonly string[]
    schedule: { type: string }
  }[],
): DialogSearchItem[] {
  return tasks
    .filter((task) => task.name.trim().length > 0)
    .map((task) => {
      const executor = task.executor?.type === 'addon_operation' ? task.executor : null
      const summary = executor
        ? `${executor.addon_id}:${executor.operation} · ${executor.kind} · ${executor.scope}`
        : task.script.split('\n')[0]
      return {
        id: `session-task:${task.name}`,
        tab: 'tasks',
        title: task.name,
        description: task.description || summary || 'Task',
        keywords: [
          'task',
          'script',
          ...(executor ? [executor.addon_id, executor.operation, executor.kind, executor.scope, 'addon', 'operation'] : []),
          ...task.depends,
          task.schedule.type,
        ],
        section: 'TASKS',
        targetId: `session-task:${task.name}`,
      }
    })
}

export function buildSessionEnvironmentSearchItems(
  environments: readonly { name: string }[],
): DialogSearchItem[] {
  return environments.map((environment) => ({
    id: `session-environment:${environment.name}`,
    tab: 'environments',
    title: environment.name,
    description: 'Environment',
    keywords: ['environment', 'variables'],
    section: 'ENVIRONMENTS',
    targetId: `session-environment:${environment.name}`,
  }))
}

export function buildSessionVariableSearchItems(
  variables: readonly { key: string; environment: string }[],
): DialogSearchItem[] {
  return variables.map((variable) => ({
    id: `session-variable:${variable.environment}:${variable.key}`,
    tab: 'variables',
    title: variable.key,
    description: `Environment variable · ${variable.environment}`,
    keywords: ['environment variable', 'env', variable.environment],
    section: 'ENVIRONMENT VARIABLES',
    targetId: `session-variable:${variable.environment}:${variable.key}`,
  }))
}
