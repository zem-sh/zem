import type { TerminalPaneSplitDirection } from "./panes-types";
import type { TerminalShaderStage } from "../runtime/types";
import type { TerminalPaneHandle } from "./terminal-pane-handle";
import type { Terminal } from "./terminal";

/** Current Terminal plugin API version. */
export const TERMINAL_PLUGIN_API_VERSION = 1;

/** Plugin API version requirements. */
export type TerminalPluginApiRange = {
  min: number;
  max?: number;
};

/** Optional compatibility requirements declared by plugins. */
export type TerminalPluginRequires = {
  pluginApi?: number | TerminalPluginApiRange;
};

/** Diagnostics snapshot for a plugin. */
export type TerminalPluginInfo = {
  id: string;
  version: string | null;
  apiVersion: number | null;
  requires: TerminalPluginRequires | null;
  active: boolean;
  activatedAt: number | null;
  lastError: string | null;
  listeners: number;
  inputInterceptors: number;
  outputInterceptors: number;
  lifecycleHooks: number;
  renderHooks: number;
  renderStages: number;
};

/** Declarative plugin manifest entry for registry-based loading. */
export type TerminalPluginManifestEntry = {
  id: string;
  enabled?: boolean;
  options?: unknown;
};

/** Provider entry for plugin registry lookups. */
export type TerminalPluginRegistryEntry = TerminalPlugin | (() => TerminalPlugin | Promise<TerminalPlugin>);

/** Registry shape accepted by loadPlugins. */
export type TerminalPluginRegistry =
  | ReadonlyMap<string, TerminalPluginRegistryEntry>
  | Record<string, TerminalPluginRegistryEntry>;

/** Status for manifest-driven plugin load attempts. */
export type TerminalPluginLoadStatus = "loaded" | "skipped" | "missing" | "failed";

/** Result row returned by loadPlugins. */
export type TerminalPluginLoadResult = {
  id: string;
  status: TerminalPluginLoadStatus;
  error: string | null;
};

/** Event payloads emitted by the Terminal plugin host. */
export type TerminalPluginEvents = {
  "plugin:activated": { pluginId: string };
  "plugin:deactivated": { pluginId: string };
  "pane:created": { paneId: number };
  "pane:closed": { paneId: number };
  "pane:split": {
    sourcePaneId: number;
    createdPaneId: number;
    direction: TerminalPaneSplitDirection;
  };
  "pane:active-changed": { paneId: number | null };
  "layout:changed": {};
  "pane:resized": { paneId: number; cols: number; rows: number };
  "pane:focused": { paneId: number };
  "pane:blurred": { paneId: number };
};

/** A disposable resource returned by plugin APIs. */
export type TerminalPluginDisposable = {
  dispose: () => void;
};

/** Optional cleanup return supported by plugin activation. */
export type TerminalPluginCleanup = void | (() => void) | TerminalPluginDisposable;

/** Payload passed to input interceptors before terminal/program input is written. */
export type TerminalInputInterceptorPayload = {
  paneId: number;
  text: string;
  source: string;
};

/** Payload passed to output interceptors before PTY data is rendered. */
export type TerminalOutputInterceptorPayload = {
  paneId: number;
  text: string;
  source: string;
};

/** Input interceptor contract. */
export type TerminalInputInterceptor = (
  payload: TerminalInputInterceptorPayload,
) => string | null | void;

/** Output interceptor contract. */
export type TerminalOutputInterceptor = (
  payload: TerminalOutputInterceptorPayload,
) => string | null | void;

/** Payload passed to lifecycle hooks registered by plugins. */
export type TerminalLifecycleHookPayload = {
  phase: "before" | "after";
  action:
    | "create-initial-pane"
    | "split-active-pane"
    | "split-pane"
    | "close-pane"
    | "set-active-pane"
    | "mark-pane-focused"
    | "connect-pty"
    | "disconnect-pty"
    | "resize"
    | "focus"
    | "blur";
  paneId?: number | null;
  sourcePaneId?: number;
  createdPaneId?: number | null;
  direction?: TerminalPaneSplitDirection;
  cols?: number;
  rows?: number;
  ok?: boolean;
  error?: string | null;
};

/** Lifecycle hook contract. */
export type TerminalLifecycleHook = (payload: TerminalLifecycleHookPayload) => void;

/** Payload passed to render hooks registered by plugins. */
export type TerminalRenderHookPayload = {
  phase: "before" | "after";
  paneId: number;
  text: string;
  source: string;
  dropped: boolean;
};

/** Render hook contract. */
export type TerminalRenderHook = (payload: TerminalRenderHookPayload) => void;

/** Shared options for interceptor ordering. */
export type TerminalInterceptorOptions = {
  priority?: number;
};

export type TerminalRenderStageHandle = {
  id: string;
  setUniforms: (uniforms: number[]) => void;
  setEnabled: (value: boolean) => void;
  dispose: () => void;
};

/** Context object provided to each plugin on activation. */
export type TerminalPluginContext = {
  terminal: Terminal;
  options: unknown;
  panes: () => TerminalPaneHandle[];
  pane: (id: number) => TerminalPaneHandle | null;
  activePane: () => TerminalPaneHandle | null;
  focusedPane: () => TerminalPaneHandle | null;
  on: <E extends keyof TerminalPluginEvents>(
    event: E,
    listener: (payload: TerminalPluginEvents[E]) => void,
  ) => TerminalPluginDisposable;
  addInputInterceptor: (
    interceptor: TerminalInputInterceptor,
    options?: TerminalInterceptorOptions,
  ) => TerminalPluginDisposable;
  addOutputInterceptor: (
    interceptor: TerminalOutputInterceptor,
    options?: TerminalInterceptorOptions,
  ) => TerminalPluginDisposable;
  addLifecycleHook: (
    hook: TerminalLifecycleHook,
    options?: TerminalInterceptorOptions,
  ) => TerminalPluginDisposable;
  addRenderHook: (
    hook: TerminalRenderHook,
    options?: TerminalInterceptorOptions,
  ) => TerminalPluginDisposable;
  addRenderStage: (stage: TerminalShaderStage) => TerminalRenderStageHandle;
};

/** Plugin contract for extending Terminal behavior. */
export type TerminalPlugin = {
  id: string;
  version?: string;
  apiVersion?: number;
  requires?: TerminalPluginRequires;
  activate: (
    context: TerminalPluginContext,
    options?: unknown,
  ) => TerminalPluginCleanup | Promise<TerminalPluginCleanup>;
};
