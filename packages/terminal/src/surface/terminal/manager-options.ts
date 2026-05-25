import type { DesktopNotification } from "../../input";
import type { CreateTerminalAppPaneManagerOptions, TerminalManagedAppPane } from "../pane-app-manager";
import type { TerminalPluginEvents, TerminalRenderHookPayload } from "../terminal-plugin-types";
import type { TerminalFontSource } from "../../runtime/types";
import type { TerminalPluginOps } from "./plugin-ops";
import type { TerminalShaderOps } from "./shader-ops";

type PaneManagerEventHandlers = Pick<
  CreateTerminalAppPaneManagerOptions,
  "onPaneCreated" | "onPaneClosed" | "onPaneSplit" | "onActivePaneChange" | "onLayoutChanged"
>;

type MergedPaneAppOptionsDeps = {
  appOptions: CreateTerminalAppPaneManagerOptions["appOptions"] | undefined;
  getFontSources: () => TerminalFontSource[] | undefined;
  onDesktopNotification?: (notification: DesktopNotification & { paneId: number }) => void;
  shaderOps: Pick<
    TerminalShaderOps,
    "normalizePaneShaderStages" | "setPaneBaseShaderStages" | "buildMergedShaderStages"
  >;
  pluginOps: Pick<TerminalPluginOps, "applyInputInterceptors" | "applyOutputInterceptors">;
  runRenderHooks: (payload: TerminalRenderHookPayload) => void;
};

type PaneManagerCallbacksDeps = PaneManagerEventHandlers & {
  shaderOps: Pick<TerminalShaderOps, "syncPaneShaderStages" | "removePaneBaseShaderStages">;
  emitPluginEvent: <E extends keyof TerminalPluginEvents>(
    event: E,
    payload: TerminalPluginEvents[E],
  ) => void;
};

export function createMergedPaneAppOptions(
  deps: MergedPaneAppOptionsDeps,
): CreateTerminalAppPaneManagerOptions["appOptions"] {
  return (context) => {
    const paneId = context.id;
    const resolved =
      typeof deps.appOptions === "function" ? deps.appOptions(context) : (deps.appOptions ?? {});
    const resolvedBeforeInput = resolved.beforeInput;
    const resolvedBeforeRenderOutput = resolved.beforeRenderOutput;
    const resolvedCallbacks = resolved.callbacks;
    const paneBaseStages = deps.shaderOps.normalizePaneShaderStages(resolved.shaderStages, paneId);
    deps.shaderOps.setPaneBaseShaderStages(paneId, paneBaseStages);

    const fontSources = deps.getFontSources();
    return {
      ...resolved,
      ...(fontSources ? { fontSources } : {}),
      shaderStages: deps.shaderOps.buildMergedShaderStages(paneBaseStages),
      callbacks:
        deps.onDesktopNotification || resolvedCallbacks?.onDesktopNotification
          ? {
              ...resolvedCallbacks,
              onDesktopNotification: (notification) => {
                resolvedCallbacks?.onDesktopNotification?.(notification);
                deps.onDesktopNotification?.({ ...notification, paneId });
              },
            }
          : resolvedCallbacks,
      beforeInput: ({ text, source }) => {
        const maybeUserText = resolvedBeforeInput?.({ text, source });
        if (maybeUserText === null) return null;
        const current = maybeUserText === undefined ? text : maybeUserText;
        return deps.pluginOps.applyInputInterceptors(paneId, current, source);
      },
      beforeRenderOutput: ({ text, source }) => {
        deps.runRenderHooks({
          phase: "before",
          paneId,
          text,
          source,
          dropped: false,
        });
        const maybeUserText = resolvedBeforeRenderOutput?.({ text, source });
        if (maybeUserText === null) {
          deps.runRenderHooks({
            phase: "after",
            paneId,
            text,
            source,
            dropped: true,
          });
          return null;
        }
        const current = maybeUserText === undefined ? text : maybeUserText;
        const next = deps.pluginOps.applyOutputInterceptors(paneId, current, source);
        deps.runRenderHooks({
          phase: "after",
          paneId,
          text: next === null ? current : next,
          source,
          dropped: next === null,
        });
        return next;
      },
    };
  };
}

export function createPaneManagerEventHandlers(
  deps: PaneManagerCallbacksDeps,
): PaneManagerEventHandlers {
  return {
    onPaneCreated: (pane: TerminalManagedAppPane) => {
      deps.shaderOps.syncPaneShaderStages(pane.id);
      deps.emitPluginEvent("pane:created", { paneId: pane.id });
      deps.onPaneCreated?.(pane);
    },
    onPaneClosed: (pane: TerminalManagedAppPane) => {
      deps.shaderOps.removePaneBaseShaderStages(pane.id);
      deps.emitPluginEvent("pane:closed", { paneId: pane.id });
      deps.onPaneClosed?.(pane);
    },
    onPaneSplit: (sourcePane, createdPane, direction) => {
      deps.emitPluginEvent("pane:split", {
        sourcePaneId: sourcePane.id,
        createdPaneId: createdPane.id,
        direction,
      });
      deps.onPaneSplit?.(sourcePane, createdPane, direction);
    },
    onActivePaneChange: (pane) => {
      deps.emitPluginEvent("pane:active-changed", { paneId: pane?.id ?? null });
      deps.onActivePaneChange?.(pane);
    },
    onLayoutChanged: () => {
      deps.emitPluginEvent("layout:changed", {});
      deps.onLayoutChanged?.();
    },
  };
}
