import type { InputHandler, MouseMode } from "../input";
import type { GhosttyTheme } from "@maal/theme";
import type {
  TerminalManagedAppPane,
  TerminalManagedPaneSearchUiStyleOptions,
} from "./pane-app-manager";
import type { TerminalSearchState, TerminalShaderStage } from "../runtime/types";
import type {
  TerminalPaneSearchUiCloseOptions,
  TerminalPaneSearchUiOpenOptions,
} from "./pane-search-ui";

type PaneSearchUiHandleOps = {
  open: (paneId: number, options?: TerminalPaneSearchUiOpenOptions) => void;
  close: (paneId: number, options?: TerminalPaneSearchUiCloseOptions) => void;
  toggle: (
    paneId: number,
    options?: TerminalPaneSearchUiOpenOptions & TerminalPaneSearchUiCloseOptions,
  ) => void;
  isOpen: (paneId: number) => boolean;
  getStyleOptions: () => Readonly<Required<TerminalManagedPaneSearchUiStyleOptions>>;
  setStyleOptions: (options: TerminalManagedPaneSearchUiStyleOptions) => void;
};

/**
 * Public API surface exposed by each pane handle.
 */
export type TerminalPaneApi = {
  id: number;
  setRenderer: (value: "auto" | "webgpu" | "webgl2") => void;
  setPaused: (value: boolean) => void;
  togglePause: () => void;
  setFontSize: (value: number) => void;
  applyTheme: (theme: GhosttyTheme, sourceLabel?: string) => void;
  resetTheme: () => void;
  sendInput: (text: string, source?: string) => void;
  sendKeyInput: (text: string, source?: string) => void;
  clearScreen: () => void;
  connectPty: (url?: string) => void;
  disconnectPty: () => void;
  isPtyConnected: () => boolean;
  setMouseMode: (value: MouseMode) => void;
  getMouseStatus: () => ReturnType<InputHandler["getMouseStatus"]>;
  copySelectionToClipboard: () => Promise<boolean>;
  pasteFromClipboard: () => Promise<boolean>;
  selectWordAtClientPoint: (clientX: number, clientY: number) => boolean;
  setSearchQuery: (query: string) => void;
  clearSearch: () => void;
  searchNext: () => void;
  searchPrevious: () => void;
  getSearchState: () => TerminalSearchState;
  openSearch: (options?: TerminalPaneSearchUiOpenOptions) => void;
  closeSearch: (options?: TerminalPaneSearchUiCloseOptions) => void;
  toggleSearch: (options?: TerminalPaneSearchUiOpenOptions & TerminalPaneSearchUiCloseOptions) => void;
  isSearchOpen: () => boolean;
  dumpAtlasForCodepoint: (cp: number) => void;
  resize: (cols: number, rows: number) => void;
  focus: () => void;
  blur: () => void;
  updateSize: (force?: boolean) => void;
  getBackend: () => string;
  getSearchUiStyleOptions: () => Readonly<Required<TerminalManagedPaneSearchUiStyleOptions>>;
  setSearchUiStyleOptions: (options: TerminalManagedPaneSearchUiStyleOptions) => void;
  setShaderStages: (stages: TerminalShaderStage[]) => void;
  getShaderStages: () => TerminalShaderStage[];
  getRawPane: () => TerminalManagedAppPane;
};

/**
 * Thin wrapper around a managed pane that delegates calls to the
 * underlying app. Resolves the pane lazily so it stays valid across
 * layout changes.
 */
export class TerminalPaneHandle implements TerminalPaneApi {
  private readonly resolvePane: () => TerminalManagedAppPane;
  private readonly searchUiOps: PaneSearchUiHandleOps;

  constructor(resolvePane: () => TerminalManagedAppPane, searchUiOps: PaneSearchUiHandleOps) {
    this.resolvePane = resolvePane;
    this.searchUiOps = searchUiOps;
  }

  get id(): number {
    return this.resolvePane().id;
  }

  setRenderer(value: "auto" | "webgpu" | "webgl2"): void {
    this.resolvePane().app.setRenderer(value);
  }

  setPaused(value: boolean): void {
    this.resolvePane().app.setPaused(value);
  }

  togglePause(): void {
    this.resolvePane().app.togglePause();
  }

  setFontSize(value: number): void {
    this.resolvePane().app.setFontSize(value);
  }

  applyTheme(theme: GhosttyTheme, sourceLabel?: string): void {
    this.resolvePane().app.applyTheme(theme, sourceLabel);
  }

  resetTheme(): void {
    this.resolvePane().app.resetTheme();
  }

  sendInput(text: string, source?: string): void {
    this.resolvePane().app.sendInput(text, source);
  }

  sendKeyInput(text: string, source?: string): void {
    this.resolvePane().app.sendKeyInput(text, source);
  }

  clearScreen(): void {
    this.resolvePane().app.clearScreen();
  }

  connectPty(url = ""): void {
    this.resolvePane().app.connectPty(url);
  }

  disconnectPty(): void {
    this.resolvePane().app.disconnectPty();
  }

  isPtyConnected(): boolean {
    return this.resolvePane().app.isPtyConnected();
  }

  setMouseMode(value: MouseMode): void {
    this.resolvePane().app.setMouseMode(value);
  }

  getMouseStatus(): ReturnType<InputHandler["getMouseStatus"]> {
    return this.resolvePane().app.getMouseStatus();
  }

  copySelectionToClipboard(): Promise<boolean> {
    return this.resolvePane().app.copySelectionToClipboard();
  }

  pasteFromClipboard(): Promise<boolean> {
    return this.resolvePane().app.pasteFromClipboard();
  }

  selectWordAtClientPoint(clientX: number, clientY: number): boolean {
    return this.resolvePane().app.selectWordAtClientPoint(clientX, clientY);
  }

  setSearchQuery(query: string): void {
    this.resolvePane().app.setSearchQuery(query);
  }

  clearSearch(): void {
    this.resolvePane().app.clearSearch();
  }

  searchNext(): void {
    this.resolvePane().app.searchNext();
  }

  searchPrevious(): void {
    this.resolvePane().app.searchPrevious();
  }

  getSearchState(): TerminalSearchState {
    return this.resolvePane().app.getSearchState();
  }

  openSearch(options?: TerminalPaneSearchUiOpenOptions): void {
    this.searchUiOps.open(this.id, options);
  }

  closeSearch(options?: TerminalPaneSearchUiCloseOptions): void {
    this.searchUiOps.close(this.id, options);
  }

  toggleSearch(options?: TerminalPaneSearchUiOpenOptions & TerminalPaneSearchUiCloseOptions): void {
    this.searchUiOps.toggle(this.id, options);
  }

  isSearchOpen(): boolean {
    return this.searchUiOps.isOpen(this.id);
  }

  dumpAtlasForCodepoint(cp: number): void {
    this.resolvePane().app.dumpAtlasForCodepoint(cp);
  }

  resize(cols: number, rows: number): void {
    this.resolvePane().app.resize(cols, rows);
  }

  focus(): void {
    this.resolvePane().app.focus();
  }

  blur(): void {
    this.resolvePane().app.blur();
  }

  updateSize(force?: boolean): void {
    this.resolvePane().app.updateSize(force);
  }

  getBackend(): string {
    return this.resolvePane().app.getBackend();
  }

  getSearchUiStyleOptions(): Readonly<Required<TerminalManagedPaneSearchUiStyleOptions>> {
    return this.searchUiOps.getStyleOptions();
  }

  setSearchUiStyleOptions(options: TerminalManagedPaneSearchUiStyleOptions): void {
    this.searchUiOps.setStyleOptions(options);
  }

  setShaderStages(stages: TerminalShaderStage[]): void {
    this.resolvePane().app.setShaderStages(stages);
  }

  getShaderStages(): TerminalShaderStage[] {
    return this.resolvePane().app.getShaderStages();
  }

  getRawPane(): TerminalManagedAppPane {
    return this.resolvePane();
  }
}
