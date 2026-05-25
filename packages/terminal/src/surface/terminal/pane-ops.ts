import type {
  TerminalAppPaneManager,
  TerminalManagedAppPane,
  TerminalManagedPaneStyleOptions,
  TerminalManagedPaneSearchUiStyleOptions,
} from "../pane-app-manager";
import type { TerminalPaneManager, TerminalPaneSplitDirection } from "../panes-types";
import { TerminalPaneHandle } from "../terminal-pane-handle";
import type { TerminalLifecycleHookPayload, TerminalPluginEvents } from "../terminal-plugin-types";
import type {
  TerminalPaneSearchUiCloseOptions,
  TerminalPaneSearchUiOpenOptions,
} from "../pane-search-ui";

type TerminalPaneLookup = {
  getPanes: () => TerminalManagedAppPane[];
  getPaneById: (id: number) => TerminalManagedAppPane | null;
  getActivePane: () => TerminalManagedAppPane | null;
  getFocusedPane: () => TerminalManagedAppPane | null;
  openPaneSearch: (id: number, options?: TerminalPaneSearchUiOpenOptions) => void;
  closePaneSearch: (id: number, options?: TerminalPaneSearchUiCloseOptions) => void;
  togglePaneSearch: (
    id: number,
    options?: TerminalPaneSearchUiOpenOptions & TerminalPaneSearchUiCloseOptions,
  ) => void;
  isPaneSearchOpen: (id: number) => boolean;
  getSearchUiStyleOptions: () => Readonly<Required<TerminalManagedPaneSearchUiStyleOptions>>;
  setSearchUiStyleOptions: (options: TerminalManagedPaneSearchUiStyleOptions) => void;
};

type TerminalLifecycleEmitter = {
  runLifecycleHooks: (payload: TerminalLifecycleHookPayload) => void;
  emitPluginEvent: <E extends keyof TerminalPluginEvents>(
    event: E,
    payload: TerminalPluginEvents[E],
  ) => void;
};

export function requirePaneById(
  getPaneById: (id: number) => TerminalManagedAppPane | null,
  id: number,
): TerminalManagedAppPane {
  const pane = getPaneById(id);
  if (!pane) throw new Error(`Terminal pane ${id} does not exist`);
  return pane;
}

export function makePaneHandle(
  lookup: Pick<
    TerminalPaneLookup,
    | "getPaneById"
    | "openPaneSearch"
    | "closePaneSearch"
    | "togglePaneSearch"
    | "isPaneSearchOpen"
    | "getSearchUiStyleOptions"
    | "setSearchUiStyleOptions"
  >,
  id: number,
): TerminalPaneHandle {
  return new TerminalPaneHandle(() => requirePaneById(lookup.getPaneById, id), {
    open: (paneId, options) => {
      lookup.openPaneSearch(paneId, options);
    },
    close: (paneId, options) => {
      lookup.closePaneSearch(paneId, options);
    },
    toggle: (paneId, options) => {
      lookup.togglePaneSearch(paneId, options);
    },
    isOpen: (paneId) => lookup.isPaneSearchOpen(paneId),
    getStyleOptions: () => lookup.getSearchUiStyleOptions(),
    setStyleOptions: (options) => {
      lookup.setSearchUiStyleOptions(options);
    },
  });
}

export function requireActivePaneHandle(
  lookup: Pick<
    TerminalPaneLookup,
    | "getActivePane"
    | "getPaneById"
    | "openPaneSearch"
    | "closePaneSearch"
    | "togglePaneSearch"
    | "isPaneSearchOpen"
    | "getSearchUiStyleOptions"
    | "setSearchUiStyleOptions"
  >,
): TerminalPaneHandle {
  const pane = lookup.getActivePane();
  if (!pane) {
    throw new Error("Terminal has no active pane. Create or focus a pane first.");
  }
  return makePaneHandle(lookup, pane.id);
}

export function panes(
  lookup: Pick<
    TerminalPaneLookup,
    | "getPanes"
    | "getPaneById"
    | "openPaneSearch"
    | "closePaneSearch"
    | "togglePaneSearch"
    | "isPaneSearchOpen"
    | "getSearchUiStyleOptions"
    | "setSearchUiStyleOptions"
  >,
): TerminalPaneHandle[] {
  return lookup.getPanes().map((pane) => makePaneHandle(lookup, pane.id));
}

export function pane(
  lookup: Pick<
    TerminalPaneLookup,
    | "getPaneById"
    | "openPaneSearch"
    | "closePaneSearch"
    | "togglePaneSearch"
    | "isPaneSearchOpen"
    | "getSearchUiStyleOptions"
    | "setSearchUiStyleOptions"
  >,
  id: number,
): TerminalPaneHandle | null {
  if (!lookup.getPaneById(id)) return null;
  return makePaneHandle(lookup, id);
}

export function activePane(
  lookup: Pick<
    TerminalPaneLookup,
    | "getActivePane"
    | "getPaneById"
    | "openPaneSearch"
    | "closePaneSearch"
    | "togglePaneSearch"
    | "isPaneSearchOpen"
    | "getSearchUiStyleOptions"
    | "setSearchUiStyleOptions"
  >,
): TerminalPaneHandle | null {
  const active = lookup.getActivePane();
  if (!active) return null;
  return makePaneHandle(lookup, active.id);
}

export function focusedPane(
  lookup: Pick<
    TerminalPaneLookup,
    | "getFocusedPane"
    | "getPaneById"
    | "openPaneSearch"
    | "closePaneSearch"
    | "togglePaneSearch"
    | "isPaneSearchOpen"
    | "getSearchUiStyleOptions"
    | "setSearchUiStyleOptions"
  >,
): TerminalPaneHandle | null {
  const focused = lookup.getFocusedPane();
  if (!focused) return null;
  return makePaneHandle(lookup, focused.id);
}

export function forEachPane(
  lookup: Pick<
    TerminalPaneLookup,
    | "getPanes"
    | "getPaneById"
    | "openPaneSearch"
    | "closePaneSearch"
    | "togglePaneSearch"
    | "isPaneSearchOpen"
    | "getSearchUiStyleOptions"
    | "setSearchUiStyleOptions"
  >,
  visitor: (pane: TerminalPaneHandle) => void,
): void {
  const all = lookup.getPanes();
  for (let i = 0; i < all.length; i += 1) {
    visitor(makePaneHandle(lookup, all[i].id));
  }
}

export function createInitialPane(
  paneManager: TerminalPaneManager<TerminalManagedAppPane>,
  hooks: Pick<TerminalLifecycleEmitter, "runLifecycleHooks">,
  options?: { focus?: boolean },
): TerminalManagedAppPane {
  hooks.runLifecycleHooks({ phase: "before", action: "create-initial-pane" });
  const pane = paneManager.createInitialPane(options);
  hooks.runLifecycleHooks({
    phase: "after",
    action: "create-initial-pane",
    paneId: pane.id,
    ok: true,
  });
  return pane;
}

export function splitActivePane(
  paneManager: TerminalPaneManager<TerminalManagedAppPane>,
  lookup: Pick<TerminalPaneLookup, "getActivePane">,
  hooks: Pick<TerminalLifecycleEmitter, "runLifecycleHooks">,
  direction: TerminalPaneSplitDirection,
): TerminalManagedAppPane | null {
  const sourcePaneId = lookup.getActivePane()?.id ?? null;
  hooks.runLifecycleHooks({
    phase: "before",
    action: "split-active-pane",
    paneId: sourcePaneId,
    direction,
  });
  const pane = paneManager.splitActivePane(direction);
  hooks.runLifecycleHooks({
    phase: "after",
    action: "split-active-pane",
    sourcePaneId: sourcePaneId ?? undefined,
    createdPaneId: pane?.id ?? null,
    direction,
    ok: !!pane,
  });
  return pane;
}

export function splitPane(
  paneManager: TerminalPaneManager<TerminalManagedAppPane>,
  hooks: Pick<TerminalLifecycleEmitter, "runLifecycleHooks">,
  id: number,
  direction: TerminalPaneSplitDirection,
): TerminalManagedAppPane | null {
  hooks.runLifecycleHooks({
    phase: "before",
    action: "split-pane",
    paneId: id,
    direction,
  });
  const pane = paneManager.splitPane(id, direction);
  hooks.runLifecycleHooks({
    phase: "after",
    action: "split-pane",
    sourcePaneId: id,
    createdPaneId: pane?.id ?? null,
    direction,
    ok: !!pane,
  });
  return pane;
}

export function closePane(
  paneManager: TerminalPaneManager<TerminalManagedAppPane>,
  hooks: Pick<TerminalLifecycleEmitter, "runLifecycleHooks">,
  id: number,
): boolean {
  hooks.runLifecycleHooks({ phase: "before", action: "close-pane", paneId: id });
  const ok = paneManager.closePane(id);
  hooks.runLifecycleHooks({
    phase: "after",
    action: "close-pane",
    paneId: id,
    ok,
  });
  return ok;
}

export function setActivePane(
  paneManager: TerminalPaneManager<TerminalManagedAppPane>,
  lookup: Pick<TerminalPaneLookup, "getActivePane">,
  hooks: Pick<TerminalLifecycleEmitter, "runLifecycleHooks">,
  id: number,
  options?: { focus?: boolean },
): void {
  hooks.runLifecycleHooks({
    phase: "before",
    action: "set-active-pane",
    paneId: id,
  });
  paneManager.setActivePane(id, options);
  const activePaneId = lookup.getActivePane()?.id ?? null;
  hooks.runLifecycleHooks({
    phase: "after",
    action: "set-active-pane",
    paneId: activePaneId,
    ok: activePaneId === id,
  });
}

export function markPaneFocused(
  paneManager: TerminalPaneManager<TerminalManagedAppPane>,
  lookup: Pick<TerminalPaneLookup, "getFocusedPane">,
  hooks: Pick<TerminalLifecycleEmitter, "runLifecycleHooks">,
  id: number,
  options?: { focus?: boolean },
): void {
  hooks.runLifecycleHooks({
    phase: "before",
    action: "mark-pane-focused",
    paneId: id,
  });
  paneManager.markPaneFocused(id, options);
  const focusedPaneId = lookup.getFocusedPane()?.id ?? null;
  hooks.runLifecycleHooks({
    phase: "after",
    action: "mark-pane-focused",
    paneId: focusedPaneId,
    ok: focusedPaneId === id,
  });
}

export function connectPty(
  lookup: Pick<TerminalPaneLookup, "getActivePane" | "getPaneById">,
  hooks: Pick<TerminalLifecycleEmitter, "runLifecycleHooks">,
  url = "",
): void {
  const pane = requireActivePaneHandle(lookup);
  hooks.runLifecycleHooks({
    phase: "before",
    action: "connect-pty",
    paneId: pane.id,
  });
  pane.connectPty(url);
  hooks.runLifecycleHooks({
    phase: "after",
    action: "connect-pty",
    paneId: pane.id,
    ok: true,
  });
}

export function disconnectPty(
  lookup: Pick<TerminalPaneLookup, "getActivePane" | "getPaneById">,
  hooks: Pick<TerminalLifecycleEmitter, "runLifecycleHooks">,
): void {
  const pane = requireActivePaneHandle(lookup);
  hooks.runLifecycleHooks({
    phase: "before",
    action: "disconnect-pty",
    paneId: pane.id,
  });
  pane.disconnectPty();
  hooks.runLifecycleHooks({
    phase: "after",
    action: "disconnect-pty",
    paneId: pane.id,
    ok: true,
  });
}

export function resize(
  lookup: Pick<TerminalPaneLookup, "getActivePane" | "getPaneById">,
  hooks: TerminalLifecycleEmitter,
  cols: number,
  rows: number,
): void {
  const pane = requireActivePaneHandle(lookup);
  hooks.runLifecycleHooks({
    phase: "before",
    action: "resize",
    paneId: pane.id,
    cols,
    rows,
  });
  pane.resize(cols, rows);
  hooks.runLifecycleHooks({
    phase: "after",
    action: "resize",
    paneId: pane.id,
    cols,
    rows,
    ok: true,
  });
  hooks.emitPluginEvent("pane:resized", { paneId: pane.id, cols, rows });
}

export function focus(
  lookup: Pick<TerminalPaneLookup, "getActivePane" | "getPaneById">,
  hooks: TerminalLifecycleEmitter,
): void {
  const pane = requireActivePaneHandle(lookup);
  hooks.runLifecycleHooks({
    phase: "before",
    action: "focus",
    paneId: pane.id,
  });
  pane.focus();
  hooks.runLifecycleHooks({
    phase: "after",
    action: "focus",
    paneId: pane.id,
    ok: true,
  });
  hooks.emitPluginEvent("pane:focused", { paneId: pane.id });
}

export function blur(
  lookup: Pick<TerminalPaneLookup, "getActivePane" | "getPaneById">,
  hooks: TerminalLifecycleEmitter,
): void {
  const pane = requireActivePaneHandle(lookup);
  hooks.runLifecycleHooks({
    phase: "before",
    action: "blur",
    paneId: pane.id,
  });
  pane.blur();
  hooks.runLifecycleHooks({
    phase: "after",
    action: "blur",
    paneId: pane.id,
    ok: true,
  });
  hooks.emitPluginEvent("pane:blurred", { paneId: pane.id });
}

export function getPaneStyleOptions(
  paneManager: TerminalPaneManager<TerminalManagedAppPane>,
): Readonly<Required<TerminalManagedPaneStyleOptions>> {
  return paneManager.getStyleOptions();
}

export function setPaneStyleOptions(
  paneManager: TerminalPaneManager<TerminalManagedAppPane>,
  options: TerminalManagedPaneStyleOptions,
): void {
  paneManager.setStyleOptions(options);
}

export function getSearchUiStyleOptions(
  paneManager: Pick<TerminalAppPaneManager, "getSearchUiStyleOptions">,
): Readonly<Required<TerminalManagedPaneSearchUiStyleOptions>> {
  return paneManager.getSearchUiStyleOptions();
}

export function setSearchUiStyleOptions(
  paneManager: Pick<TerminalAppPaneManager, "setSearchUiStyleOptions">,
  options: TerminalManagedPaneSearchUiStyleOptions,
): void {
  paneManager.setSearchUiStyleOptions(options);
}
