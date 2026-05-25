import type { DesktopNotification } from "../input";
import {
  createTerminalAppPaneManager,
  type TerminalAppPaneManager,
  type CreateTerminalAppPaneManagerOptions,
  type TerminalManagedAppPane,
  type TerminalManagedPaneStyleOptions,
  type TerminalManagedPaneSearchUiStyleOptions,
  type TerminalPaneAppOptionsInput,
} from "./pane-app-manager";
import type { TerminalPaneSplitDirection } from "./panes-types";
import type { TerminalFontSource, TerminalShaderStage } from "../runtime/types";
import { TerminalPaneHandle } from "./terminal-pane-handle";
import { TerminalActivePaneApi } from "./terminal/active-pane-api";
import {
  createMergedPaneAppOptions,
  createPaneManagerEventHandlers,
} from "./terminal/manager-options";
import {
  TERMINAL_PLUGIN_API_VERSION,
  type TerminalPluginApiRange,
  type TerminalPluginRequires,
  type TerminalPluginInfo,
  type TerminalPluginManifestEntry,
  type TerminalPluginRegistryEntry,
  type TerminalPluginRegistry,
  type TerminalPluginLoadStatus,
  type TerminalPluginLoadResult,
  type TerminalPluginEvents,
  type TerminalPluginDisposable,
  type TerminalPluginCleanup,
  type TerminalInputInterceptorPayload,
  type TerminalOutputInterceptorPayload,
  type TerminalInputInterceptor,
  type TerminalOutputInterceptor,
  type TerminalLifecycleHookPayload,
  type TerminalLifecycleHook,
  type TerminalRenderHookPayload,
  type TerminalRenderHook,
  type TerminalInterceptorOptions,
  type TerminalRenderStageHandle,
  type TerminalPluginContext,
  type TerminalPlugin,
} from "./terminal-plugin-types";
import { TerminalPluginOps } from "./terminal/plugin-ops";
import * as paneOps from "./terminal/pane-ops";
import { TerminalShaderOps } from "./terminal/shader-ops";

export { TerminalPaneHandle } from "./terminal-pane-handle";
export type { TerminalPaneApi } from "./terminal-pane-handle";
export { TERMINAL_PLUGIN_API_VERSION } from "./terminal-plugin-types";
export type {
  TerminalPluginApiRange,
  TerminalPluginRequires,
  TerminalPluginInfo,
  TerminalPluginManifestEntry,
  TerminalPluginRegistryEntry,
  TerminalPluginRegistry,
  TerminalPluginLoadStatus,
  TerminalPluginLoadResult,
  TerminalPluginEvents,
  TerminalPluginDisposable,
  TerminalPluginCleanup,
  TerminalInputInterceptorPayload,
  TerminalOutputInterceptorPayload,
  TerminalInputInterceptor,
  TerminalOutputInterceptor,
  TerminalLifecycleHookPayload,
  TerminalLifecycleHook,
  TerminalRenderHookPayload,
  TerminalRenderHook,
  TerminalInterceptorOptions,
  TerminalRenderStageHandle,
  TerminalPluginContext,
  TerminalPlugin,
} from "./terminal-plugin-types";

/**
 * Top-level configuration for creating a Terminal instance.
 */
export type TerminalOptions = Omit<CreateTerminalAppPaneManagerOptions, "appOptions"> & {
  /** Per-pane app options, static or factory. */
  appOptions?: CreateTerminalAppPaneManagerOptions["appOptions"];
  /** Font sources applied to every pane. */
  fontSources?: TerminalPaneAppOptionsInput["fontSources"];
  /** Global shader stages synchronized to all panes. */
  shaderStages?: TerminalShaderStage[];
  /** Global handler for desktop notifications emitted by any pane. */
  onDesktopNotification?: (notification: DesktopNotification & { paneId: number }) => void;
  /** Whether to create the first pane automatically (default true). */
  createInitialPane?: boolean | { focus?: boolean };
};

/**
 * Main entry point for the terminal terminal widget. Manages a set of
 * split panes, each running its own terminal app, and exposes
 * convenience methods that operate on the active pane.
 */
export class Terminal extends TerminalActivePaneApi {
  readonly paneManager: TerminalAppPaneManager;
  private fontSources: TerminalFontSource[] | undefined;
  private readonly shaderOps: TerminalShaderOps;
  private readonly pluginOps: TerminalPluginOps;

  constructor(options: TerminalOptions) {
    super();
    const {
      createInitialPane = true,
      appOptions,
      fontSources,
      shaderStages,
      onDesktopNotification,
      onPaneCreated,
      onPaneClosed,
      onPaneSplit,
      onActivePaneChange,
      onLayoutChanged,
      ...paneManagerOptions
    } = options;

    this.fontSources = fontSources ? [...fontSources] : undefined;
    this.shaderOps = new TerminalShaderOps(
      {
        getPanes: () => this.paneManager.getPanes(),
        getPaneById: (id) => this.paneManager.getPaneById(id),
      },
      shaderStages,
    );
    this.pluginOps = new TerminalPluginOps({
      terminal: this,
      panes: () => this.panes(),
      pane: (id) => this.pane(id),
      activePane: () => this.activePane(),
      focusedPane: () => this.focusedPane(),
      addRenderStage: (stage, ownerPluginId) =>
        this.shaderOps.addManagedShaderStage(stage, ownerPluginId),
    });

    const mergedAppOptions = createMergedPaneAppOptions({
      appOptions,
      getFontSources: () => this.fontSources,
      onDesktopNotification,
      shaderOps: this.shaderOps,
      pluginOps: this.pluginOps,
      runRenderHooks: (payload) => this.runRenderHooks(payload),
    });

    const paneManagerEventHandlers = createPaneManagerEventHandlers({
      shaderOps: this.shaderOps,
      emitPluginEvent: (event, payload) => this.emitPluginEvent(event, payload),
      onPaneCreated,
      onPaneClosed,
      onPaneSplit,
      onActivePaneChange,
      onLayoutChanged,
    });

    this.paneManager = createTerminalAppPaneManager({
      ...paneManagerOptions,
      appOptions: mergedAppOptions,
      ...paneManagerEventHandlers,
    });

    if (createInitialPane) {
      const focus =
        typeof createInitialPane === "object" ? (createInitialPane.focus ?? true) : true;
      this.createInitialPane({ focus });
    }
  }

  getPanes(): TerminalManagedAppPane[] {
    return this.paneManager.getPanes();
  }

  getPaneById(id: number): TerminalManagedAppPane | null {
    return this.paneManager.getPaneById(id);
  }

  getActivePane(): TerminalManagedAppPane | null {
    return this.paneManager.getActivePane();
  }

  getFocusedPane(): TerminalManagedAppPane | null {
    return this.paneManager.getFocusedPane();
  }

  panes(): TerminalPaneHandle[] {
    return paneOps.panes(this.paneLookup());
  }

  pane(id: number): TerminalPaneHandle | null {
    return paneOps.pane(this.paneLookup(), id);
  }

  activePane(): TerminalPaneHandle | null {
    return paneOps.activePane(this.paneLookup());
  }

  focusedPane(): TerminalPaneHandle | null {
    return paneOps.focusedPane(this.paneLookup());
  }

  forEachPane(visitor: (pane: TerminalPaneHandle) => void): void {
    paneOps.forEachPane(this.paneLookup(), visitor);
  }

  async setFontSources(sources: TerminalFontSource[]): Promise<void> {
    this.fontSources = sources.length ? [...sources] : undefined;
    const panes = this.getPanes();
    const updates: Array<Promise<void>> = new Array(panes.length);
    for (let i = 0; i < panes.length; i += 1) {
      updates[i] = panes[i].app.setFontSources(this.fontSources ?? []);
    }
    await Promise.all(updates);
  }

  setShaderStages(stages: TerminalShaderStage[]): void {
    this.shaderOps.setShaderStages(stages);
  }

  getShaderStages(): TerminalShaderStage[] {
    return this.shaderOps.getShaderStages();
  }

  addShaderStage(stage: TerminalShaderStage): TerminalRenderStageHandle {
    return this.shaderOps.addShaderStage(stage);
  }

  removeShaderStage(id: string): boolean {
    return this.shaderOps.removeShaderStage(id);
  }

  createInitialPane(options?: { focus?: boolean }): TerminalManagedAppPane {
    return paneOps.createInitialPane(this.paneManager, this.lifecycleHooks(), options);
  }

  splitActivePane(direction: TerminalPaneSplitDirection): TerminalManagedAppPane | null {
    return paneOps.splitActivePane(
      this.paneManager,
      this.paneLookup(),
      this.lifecycleHooks(),
      direction,
    );
  }

  splitPane(id: number, direction: TerminalPaneSplitDirection): TerminalManagedAppPane | null {
    return paneOps.splitPane(this.paneManager, this.lifecycleHooks(), id, direction);
  }

  closePane(id: number): boolean {
    return paneOps.closePane(this.paneManager, this.lifecycleHooks(), id);
  }

  getPaneStyleOptions(): Readonly<Required<TerminalManagedPaneStyleOptions>> {
    return paneOps.getPaneStyleOptions(this.paneManager);
  }

  setPaneStyleOptions(options: TerminalManagedPaneStyleOptions): void {
    paneOps.setPaneStyleOptions(this.paneManager, options);
  }

  getSearchUiStyleOptions(): Readonly<Required<TerminalManagedPaneSearchUiStyleOptions>> {
    return paneOps.getSearchUiStyleOptions(this.paneManager);
  }

  setSearchUiStyleOptions(options: TerminalManagedPaneSearchUiStyleOptions): void {
    paneOps.setSearchUiStyleOptions(this.paneManager, options);
  }

  setActivePane(id: number, options?: { focus?: boolean }): void {
    paneOps.setActivePane(this.paneManager, this.paneLookup(), this.lifecycleHooks(), id, options);
  }

  markPaneFocused(id: number, options?: { focus?: boolean }): void {
    paneOps.markPaneFocused(
      this.paneManager,
      this.paneLookup(),
      this.lifecycleHooks(),
      id,
      options,
    );
  }

  requestLayoutSync(): void {
    this.paneManager.requestLayoutSync();
  }

  hideContextMenu(): void {
    this.paneManager.hideContextMenu();
  }

  async use(plugin: TerminalPlugin, options?: unknown): Promise<void> {
    await this.pluginOps.use(plugin, options);
  }

  async loadPlugins(
    manifest: ReadonlyArray<TerminalPluginManifestEntry>,
    registry: TerminalPluginRegistry,
  ): Promise<TerminalPluginLoadResult[]> {
    return this.pluginOps.loadPlugins(manifest, registry);
  }

  unuse(pluginId: string): boolean {
    return this.pluginOps.unuse(pluginId);
  }

  plugins(): string[] {
    return this.pluginOps.plugins();
  }

  pluginInfo(pluginId: string): TerminalPluginInfo | null;
  pluginInfo(): TerminalPluginInfo[];
  pluginInfo(pluginId?: string): TerminalPluginInfo | TerminalPluginInfo[] | null {
    if (typeof pluginId === "string") return this.pluginOps.pluginInfo(pluginId);
    return this.pluginOps.pluginInfo();
  }

  destroy(): void {
    this.pluginOps.destroy();
    this.shaderOps.clear();
    this.paneManager.destroy();
  }

  connectPty(url = ""): void {
    paneOps.connectPty(this.paneLookup(), this.lifecycleHooks(), url);
  }

  disconnectPty(): void {
    paneOps.disconnectPty(this.paneLookup(), this.lifecycleHooks());
  }

  resize(cols: number, rows: number): void {
    paneOps.resize(this.paneLookup(), this.lifecycleAndPluginHooks(), cols, rows);
  }

  focus(): void {
    paneOps.focus(this.paneLookup(), this.lifecycleAndPluginHooks());
  }

  blur(): void {
    paneOps.blur(this.paneLookup(), this.lifecycleAndPluginHooks());
  }

  private paneLookup(): {
    getPanes: () => TerminalManagedAppPane[];
    getPaneById: (id: number) => TerminalManagedAppPane | null;
    getActivePane: () => TerminalManagedAppPane | null;
    getFocusedPane: () => TerminalManagedAppPane | null;
    openPaneSearch: TerminalAppPaneManager["openPaneSearch"];
    closePaneSearch: TerminalAppPaneManager["closePaneSearch"];
    togglePaneSearch: TerminalAppPaneManager["togglePaneSearch"];
    isPaneSearchOpen: TerminalAppPaneManager["isPaneSearchOpen"];
    getSearchUiStyleOptions: TerminalAppPaneManager["getSearchUiStyleOptions"];
    setSearchUiStyleOptions: TerminalAppPaneManager["setSearchUiStyleOptions"];
  } {
    const paneManager = this.paneManager;
    return {
      getPanes: () => this.getPanes(),
      getPaneById: (id) => this.getPaneById(id),
      getActivePane: () => this.getActivePane(),
      getFocusedPane: () => this.getFocusedPane(),
      openPaneSearch: (id, options) => {
        paneManager.openPaneSearch(id, options);
      },
      closePaneSearch: (id, options) => {
        paneManager.closePaneSearch(id, options);
      },
      togglePaneSearch: (id, options) => {
        paneManager.togglePaneSearch(id, options);
      },
      isPaneSearchOpen: (id) => paneManager.isPaneSearchOpen(id),
      getSearchUiStyleOptions: () => paneManager.getSearchUiStyleOptions(),
      setSearchUiStyleOptions: (options) => {
        paneManager.setSearchUiStyleOptions(options);
      },
    };
  }

  private lifecycleHooks(): {
    runLifecycleHooks: (payload: TerminalLifecycleHookPayload) => void;
  } {
    return {
      runLifecycleHooks: (payload) => this.runLifecycleHooks(payload),
    };
  }

  private lifecycleAndPluginHooks(): {
    runLifecycleHooks: (payload: TerminalLifecycleHookPayload) => void;
    emitPluginEvent: <E extends keyof TerminalPluginEvents>(
      event: E,
      payload: TerminalPluginEvents[E],
    ) => void;
  } {
    return {
      runLifecycleHooks: (payload) => this.runLifecycleHooks(payload),
      emitPluginEvent: (event, payload) => this.emitPluginEvent(event, payload),
    };
  }

  protected requireActivePaneHandle(): TerminalPaneHandle {
    return paneOps.requireActivePaneHandle(this.paneLookup());
  }

  private runLifecycleHooks(payload: TerminalLifecycleHookPayload): void {
    this.pluginOps.runLifecycleHooks(payload);
  }

  private runRenderHooks(payload: TerminalRenderHookPayload): void {
    this.pluginOps.runRenderHooks(payload);
  }

  private emitPluginEvent<E extends keyof TerminalPluginEvents>(
    event: E,
    payload: TerminalPluginEvents[E],
  ): void {
    this.pluginOps.emitPluginEvent(event, payload);
  }
}

/** Create a new Terminal instance with the given options. */
export function createTerminal(options: TerminalOptions): Terminal {
  return new Terminal(options);
}
