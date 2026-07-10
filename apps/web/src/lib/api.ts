import { getClient, hasClient } from "./connect-client";

function client() {
  if (!hasClient()) {
    throw new Error("No server connected. Please add a server first.");
  }
  return getClient();
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface CreatePaneArgs {
  tab_id: number
  kind: string
  name: string
  cwd?: string
  icon?: string
  description?: string
  width: number
  height: number
  position: number
  column_idx: number
  row_idx: number
  extra?: string
}

// ─── Workspace API ────────────────────────────────────────────────────────────

export const workspaceApi = {
  list: async (sessionId?: number) => {
    const res = await client().listWorkspaces({ sessionId: sessionId ?? 0 });
    return res.workspaces;
  },

  create: async (name: string, cwd?: string, icon?: string) => {
    const res = await client().createWorkspace({ name, cwd, icon });
    return res.workspace!;
  },

  update: async (id: number, name?: string, cwd?: string, icon?: string, pinned?: boolean, activeEnvironment?: number) => {
    const res = await client().updateWorkspace({
      id,
      name,
      cwd,
      icon,
      pinned,
      activeEnvironmentId: activeEnvironment,
    });
    return res.workspace!;
  },

  delete: (id: number) =>
    client().deleteWorkspace({ id }),
}

// ─── Tab API ────────────────────────────────────────────────────────────────

export const tabApi = {
  list: async (workspaceId: number) => {
    const res = await client().listTabs({ workspaceId });
    return res.tabs;
  },

  create: async (workspaceId: number, name: string, icon?: string) => {
    const res = await client().createTab({ workspaceId, name, icon });
    return res.tab!;
  },

  update: async (id: number, name?: string, icon?: string, position?: number, pinned?: boolean) => {
    const res = await client().updateTab({ id, name, icon, position, pinned });
    return res.tab!;
  },

  delete: (id: number) =>
    client().deleteTab({ id }),
}

// ─── Pane API ─────────────────────────────────────────────────────────────

export const paneApi = {
  listByTab: async (tabId: number) => {
    const res = await client().listPanes({ tabId });
    return res.panes;
  },

  listByWorkspace: async (workspaceId: number) => {
    const res = await client().listPanes({ workspaceId });
    return res.panes;
  },

  create: async (args: {
    tabId: number;
    kind: string;
    name: string;
    cwd?: string;
    icon?: string;
    description?: string;
    width: number;
    height: number;
    position: number;
    columnIdx: number;
    rowIdx: number;
    extra?: string;
  }) => {
    const res = await client().createPane({
      tabId: args.tabId,
      kind: args.kind,
      name: args.name,
      cwd: args.cwd,
      icon: args.icon,
      description: args.description,
      width: args.width,
      height: args.height,
      position: args.position,
      columnIdx: args.columnIdx,
      rowIdx: args.rowIdx,
      extra: args.extra,
    });
    return res.pane!;
  },

  update: async (id: number, args?: { name?: string; cwd?: string; status?: string; width?: number; height?: number; columnIdx?: number; rowIdx?: number; position?: number }) => {
    const res = await client().updatePane({
      id,
      name: args?.name,
      cwd: args?.cwd,
      status: args?.status,
      width: args?.width,
      height: args?.height,
      columnIdx: args?.columnIdx,
      rowIdx: args?.rowIdx,
      position: args?.position,
    });
    return res.pane!;
  },

  delete: (id: number) =>
    client().deletePane({ id }),
}

// ─── Env API ──────────────────────────────────────────────────────────────────

export const envApi = {
  list: async (workspaceId: number, environment?: string) => {
    const res = await client().listVariable({ workspaceId, environment });
    return res.vars;
  },

  get: async (workspaceId: number, key: string, environment?: string) => {
    const res = await client().getVariable({ workspaceId, environment, key });
    return res.var;
  },

  set: async (workspaceId: number, key: string, value: string, environment: string = 'development') =>
    client().setVariable({ workspaceId, environment, key, value }),

  remove: async (workspaceId: number, key: string, environment?: string) =>
    client().removeVariable({ workspaceId, environment, key }),
}

export const environmentApi = {
  list: async (workspaceId: number) => {
    const res = await client().listEnvironments({ workspaceId });
    return res.environments;
  },

  create: async (workspaceId: number, name: string) => {
    const res = await client().createEnvironment({ workspaceId, name });
    return res.environment!;
  },

  delete: (id: number) =>
    client().deleteEnvironment({ id }),

  getActive: async (workspaceId: number) => {
    const res = await client().getWorkspace({ id: workspaceId });
    const ws = res.workspace!;
    return { workspaceId: ws.id, activeEnvironmentId: ws.activeEnvironmentId };
  },

  setActive: async (workspaceId: number, environmentId: number) => {
    const res = await client().updateWorkspace({ id: workspaceId, activeEnvironmentId: environmentId });
    const ws = res.workspace!;
    return { workspaceId: ws.id, activeEnvironmentId: ws.activeEnvironmentId };
  },
}

// ─── Tasks API ────────────────────────────────────────────────────────────────

export const tasksApi = {
  list: async (workspaceId: number) => {
    const res = await client().listTasks({ workspaceId });
    return res.tasks;
  },

  get: async (workspaceId: number, name: string) => {
    const res = await client().getTask({ workspaceId, name });
    return res.task;
  },

  add: async (workspaceId: number, name: string, command: string, description?: string, depends?: string[]) => {
    const res = await client().addTask({ workspaceId, name, command, description, depends: depends ?? [] });
    return res.task!;
  },

  run: async (workspaceId: number, name: string) => {
    const res = await client().runTask({ workspaceId, name });
    return { exitCode: res.exitCode, output: res.output };
  },

  remove: async (workspaceId: number, name: string) =>
    client().removeTask({ workspaceId, name }),
}

// ─── User API ──────────────────────────────────────────────────────────────

export const userApi = {
  getUserInfo: async () => {
    try {
      const res = await client().getUserInfo({ uuid: "" });
      return {
        uuid: res.uuid,
        username: res.username,
        focusedWorkspaceId: res.focusedWorkspaceId,
        focusedTabId: res.focusedTabId,
        focusedPaneId: res.focusedPaneId,
      };
    } catch {
      return null;
    }
  },

  setFocus: async (focus: {
    focusedWorkspaceId?: number;
    focusedTabId?: number;
    focusedPaneId?: number;
  }) => {
    await client().setFocus({
      focusedWorkspaceId: focus.focusedWorkspaceId,
      focusedTabId: focus.focusedTabId,
      focusedPaneId: focus.focusedPaneId,
    });
  },
}

// ─── Addon API ────────────────────────────────────────────────────────────────

export const addonApi = {
  listInstalled: async () => {
    const res = await client().listAddons({});
    return res.addons;
  },
}

// ─── Command API ──────────────────────────────────────────────────────────────

export const commandApi = {
  run: async (command: string, opts?: { addon?: string; pane?: string; params?: string }) => {
    const stream = client().executeAddonCommand({
      addonId: opts?.addon ?? "",
      command,
      params: opts?.params ?? "",
      paneId: 0,
      pane: opts?.pane ?? "",
    });
    const results: Array<{ isFinal: boolean; result: string; error: string }> = [];
    for await (const msg of stream) {
      results.push({ isFinal: msg.isFinal, result: msg.result, error: msg.error });
      if (msg.isFinal) break;
    }
    const last = results[results.length - 1];
    return {
      success: !last?.error,
      data: (() => { try { return JSON.parse(last?.result ?? "{}"); } catch { return {}; } })(),
      error: last?.error || undefined,
    };
  },
}

// ─── Session API ─────────────────────────────────────────────────────────────

export const sessionApi = {
  list: async () => {
    const res = await client().listSessions({});
    return res.sessions;
  },

  get: async (id: number) => {
    const res = await client().getSession({ id });
    return res.session;
  },

  create: async (name: string) => {
    const res = await client().createSession({ name });
    return res.session!;
  },

  delete: async (id: number) => {
    await client().deleteSession({ id });
  },

  rename: async (id: number, name: string) => {
    await client().renameSession({ id, name });
  },
}

// ─── Utility ──────────────────────────────────────────────────────────────

export function timeAgo(dateStr: string): string {
  if (!dateStr) return '-'
  try {
    const date = new Date(dateStr)
    if (isNaN(date.getTime())) return '-'
    const now = new Date()
    const seconds = Math.floor((now.getTime() - date.getTime()) / 1000)

    if (seconds < 0) return 'just now'
    if (seconds < 60) return 'just now'
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
    if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`
    return `${Math.floor(seconds / 604800)}w ago`
  } catch {
    return '-'
  }
}

// ─── Re-export types from proto ───────────────────────────────────────────

export type {
  Workspace,
  Tab,
  Pane,
  Environment,
  Variable,
  Task,
  RunTaskResponse,
  AddonInfo,
} from "@zem/proto/zem_pb";

export type EnvVar = import("@zem/proto/zem_pb").Variable;
