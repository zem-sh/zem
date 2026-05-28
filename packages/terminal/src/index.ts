// terminal public API - high-level integration first.

export {
  TERMINAL_PLUGIN_API_VERSION,
  Terminal,
  TerminalPaneHandle,
  createTerminal,
} from "./surface/terminal";
export type {
  TerminalOptions,
  TerminalAppOptionsInput,
  TerminalAppOptionsContext,
  TerminalDomOptions,
  TerminalPaneApi,
  TerminalSurface,
  TerminalPluginApiRange,
  TerminalPlugin,
  TerminalPluginCleanup,
  TerminalPluginContext,
  TerminalPluginDisposable,
  TerminalPluginEvents,
  TerminalPluginInfo,
  TerminalPluginRequires,
  TerminalInputInterceptor,
  TerminalInputInterceptorPayload,
  TerminalInterceptorOptions,
  TerminalLifecycleHook,
  TerminalLifecycleHookPayload,
  TerminalPluginLoadResult,
  TerminalPluginLoadStatus,
  TerminalPluginManifestEntry,
  TerminalPluginRegistry,
  TerminalPluginRegistryEntry,
  TerminalRenderHook,
  TerminalRenderHookPayload,
  TerminalOutputInterceptor,
  TerminalOutputInterceptorPayload,
  TerminalRenderStageHandle,
} from "./surface/terminal";
export type {
  TerminalPaneSearchUiOptions,
  TerminalPaneSearchUiStyleOptions,
  TerminalPaneSearchUiOpenOptions,
  TerminalPaneSearchUiCloseOptions,
} from "./surface/pane-search-ui";

export type {
  TerminalFontHintTarget,
  TerminalFontSource,
  TerminalUrlFontSource,
  TerminalBufferFontSource,
  TerminalLocalFontSource,
  TerminalFontPreset,
  TerminalShaderStage,
  TerminalShaderStageMode,
  TerminalShaderStageBackend,
  TerminalShaderStageSource,
} from "./runtime/types";
