import {
  type TerminalInterceptorOptions,
  type TerminalInputInterceptor,
  type TerminalLifecycleHook,
  type TerminalLifecycleHookPayload,
  type TerminalOutputInterceptor,
  type TerminalPluginContext,
  type TerminalPluginEvents,
  type TerminalRenderHook,
  type TerminalRenderHookPayload,
  type TerminalRenderStageHandle,
} from "../terminal-plugin-types";
import {
  type TerminalPluginRuntimeDisposerKind,
  type TerminalPluginRuntime,
  type TerminalRegisteredInterceptor,
  registerPluginInterceptor,
  applyPluginInterceptors,
  runPluginHooks,
  attachRuntimeDisposer,
  onPluginEvent,
  emitPluginEvent,
} from "../terminal-plugin-runtime";
import { normalizeShaderStage } from "../../runtime/shader-stages";
import type { TerminalShaderStage } from "../../runtime/types";
import type { TerminalPaneHandle } from "../terminal-pane-handle";
import type { Terminal } from "../terminal";

export type TerminalPluginHostDeps = {
  terminal: Terminal;
  panes: () => TerminalPaneHandle[];
  pane: (id: number) => TerminalPaneHandle | null;
  activePane: () => TerminalPaneHandle | null;
  focusedPane: () => TerminalPaneHandle | null;
  addRenderStage: (
    stage: TerminalShaderStage,
    ownerPluginId: string | null,
  ) => TerminalRenderStageHandle;
};

export class TerminalPluginDispatcher {
  private readonly deps: TerminalPluginHostDeps;
  private readonly pluginListeners = new Map<
    keyof TerminalPluginEvents,
    Set<(payload: unknown) => void>
  >();
  private readonly inputInterceptors: Array<TerminalRegisteredInterceptor<TerminalInputInterceptor>> =
    [];
  private readonly outputInterceptors: Array<TerminalRegisteredInterceptor<TerminalOutputInterceptor>> =
    [];
  private readonly lifecycleHooks: Array<TerminalRegisteredInterceptor<TerminalLifecycleHook>> = [];
  private readonly renderHooks: Array<TerminalRegisteredInterceptor<TerminalRenderHook>> = [];
  private nextInterceptorId = 1;
  private nextInterceptorOrder = 1;

  constructor(deps: TerminalPluginHostDeps) {
    this.deps = deps;
  }

  createPluginContext(runtime: TerminalPluginRuntime): TerminalPluginContext {
    return {
      terminal: this.deps.terminal,
      options: runtime.options,
      panes: this.deps.panes,
      pane: this.deps.pane,
      activePane: this.deps.activePane,
      focusedPane: this.deps.focusedPane,
      on: <E extends keyof TerminalPluginEvents>(
        event: E,
        listener: (payload: TerminalPluginEvents[E]) => void,
      ) => {
        return {
          dispose: this.attachRuntimeDisposer(
            runtime,
            "event",
            this.onPluginEvent(event, listener),
          ),
        };
      },
      addInputInterceptor: (interceptor, options) => {
        return {
          dispose: this.attachRuntimeDisposer(
            runtime,
            "input-interceptor",
            this.addInputInterceptor(runtime.plugin.id, interceptor, options),
          ),
        };
      },
      addOutputInterceptor: (interceptor, options) => {
        return {
          dispose: this.attachRuntimeDisposer(
            runtime,
            "output-interceptor",
            this.addOutputInterceptor(runtime.plugin.id, interceptor, options),
          ),
        };
      },
      addLifecycleHook: (hook, options) => {
        return {
          dispose: this.attachRuntimeDisposer(
            runtime,
            "lifecycle-hook",
            this.addLifecycleHook(runtime.plugin.id, hook, options),
          ),
        };
      },
      addRenderHook: (hook, options) => {
        return {
          dispose: this.attachRuntimeDisposer(
            runtime,
            "render-hook",
            this.addRenderHook(runtime.plugin.id, hook, options),
          ),
        };
      },
      addRenderStage: (stage) => {
        const rawId = stage?.id?.trim?.() ?? "";
        if (!rawId) {
          throw new Error(`Terminal plugin ${runtime.plugin.id} render stage id is required`);
        }
        const stageId = `${runtime.plugin.id}:${rawId}`;
        const normalized = normalizeShaderStage({ ...stage, id: stageId });
        const handle = this.deps.addRenderStage(normalized, runtime.plugin.id);
        return {
          ...handle,
          dispose: this.attachRuntimeDisposer(runtime, "render-stage", handle.dispose),
        };
      },
    };
  }

  applyInputInterceptors(paneId: number, text: string, source: string): string | null {
    return this.applyInterceptors(this.inputInterceptors, "input", { paneId, text, source });
  }

  applyOutputInterceptors(paneId: number, text: string, source: string): string | null {
    return this.applyInterceptors(this.outputInterceptors, "output", { paneId, text, source });
  }

  runLifecycleHooks(payload: TerminalLifecycleHookPayload): void {
    this.runHooks(this.lifecycleHooks, "lifecycle", payload);
  }

  runRenderHooks(payload: TerminalRenderHookPayload): void {
    this.runHooks(this.renderHooks, "render", payload);
  }

  emitPluginEvent<E extends keyof TerminalPluginEvents>(
    event: E,
    payload: TerminalPluginEvents[E],
  ): void {
    emitPluginEvent(this.pluginListeners, event, payload);
  }

  private attachRuntimeDisposer(
    runtime: TerminalPluginRuntime,
    kind: TerminalPluginRuntimeDisposerKind,
    dispose: () => void,
  ): () => void {
    return attachRuntimeDisposer(runtime, kind, dispose);
  }

  private addInputInterceptor(
    pluginId: string,
    interceptor: TerminalInputInterceptor,
    options?: TerminalInterceptorOptions,
  ): () => void {
    return this.registerInterceptor(this.inputInterceptors, pluginId, interceptor, options);
  }

  private addOutputInterceptor(
    pluginId: string,
    interceptor: TerminalOutputInterceptor,
    options?: TerminalInterceptorOptions,
  ): () => void {
    return this.registerInterceptor(this.outputInterceptors, pluginId, interceptor, options);
  }

  private addLifecycleHook(
    pluginId: string,
    hook: TerminalLifecycleHook,
    options?: TerminalInterceptorOptions,
  ): () => void {
    return this.registerInterceptor(this.lifecycleHooks, pluginId, hook, options);
  }

  private addRenderHook(
    pluginId: string,
    hook: TerminalRenderHook,
    options?: TerminalInterceptorOptions,
  ): () => void {
    return this.registerInterceptor(this.renderHooks, pluginId, hook, options);
  }

  private registerInterceptor<T extends (payload: unknown) => string | null | void>(
    bucket: Array<TerminalRegisteredInterceptor<T>>,
    pluginId: string,
    interceptor: T,
    options?: TerminalInterceptorOptions,
  ): () => void {
    const result = registerPluginInterceptor(bucket, pluginId, interceptor, options, {
      nextId: this.nextInterceptorId,
      nextOrder: this.nextInterceptorOrder,
    });
    this.nextInterceptorId = result.nextId;
    this.nextInterceptorOrder = result.nextOrder;
    return result.dispose;
  }

  private applyInterceptors<TPayload extends { text: string }>(
    bucket: Array<TerminalRegisteredInterceptor<(payload: TPayload) => string | null | void>>,
    kind: "input" | "output",
    payload: TPayload,
  ): string | null {
    return applyPluginInterceptors(bucket, kind, payload);
  }

  private runHooks<TPayload>(
    bucket: Array<TerminalRegisteredInterceptor<(payload: TPayload) => void>>,
    kind: "lifecycle" | "render",
    payload: TPayload,
  ): void {
    runPluginHooks(bucket, kind, payload);
  }

  private onPluginEvent<E extends keyof TerminalPluginEvents>(
    event: E,
    listener: (payload: TerminalPluginEvents[E]) => void,
  ): () => void {
    return onPluginEvent(this.pluginListeners, event, listener);
  }
}
