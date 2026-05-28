import type { InputHandler, MouseMode } from "../input";
import type { GhosttyTheme } from "@maal/theme";
import type {
  TerminalApp,
  TerminalFontHintTarget,
  TerminalFontSource,
  TerminalSearchState,
  TerminalShaderStage,
} from "../runtime/types";
import type {
  TerminalPaneSearchUiCloseOptions,
  TerminalPaneSearchUiOpenOptions,
  TerminalPaneSearchUiStyleOptions,
} from "./pane-search-ui";

export type TerminalSurface = {
  id: number;
  container: HTMLElement;
  focusTarget?: HTMLElement | null;
  app: TerminalApp;
  canvas: HTMLCanvasElement;
  imeInput: HTMLTextAreaElement;
  termDebugEl: HTMLPreElement;
};

export type TerminalPaneApi = {
  id: number;
  init: () => Promise<void>;
  setRenderer: (value: "auto" | "webgpu" | "webgl2") => void;
  setPaused: (value: boolean) => void;
  togglePause: () => void;
  setFontSize: (value: number) => void;
  setLigatures: (value: boolean) => void;
  setFontHinting: (value: boolean) => void;
  setFontHintTarget: (value: TerminalFontHintTarget) => void;
  setFontSources: (sources: TerminalFontSource[]) => Promise<void>;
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
  getSearchUiStyleOptions: () => Readonly<Required<TerminalPaneSearchUiStyleOptions>>;
  setSearchUiStyleOptions: (options: TerminalPaneSearchUiStyleOptions) => void;
  setShaderStages: (stages: TerminalShaderStage[]) => void;
  getShaderStages: () => TerminalShaderStage[];
  getRawPane: () => TerminalSurface;
};

type SearchUiHandleOps = {
  open: (id: number, options?: TerminalPaneSearchUiOpenOptions) => void;
  close: (id: number, options?: TerminalPaneSearchUiCloseOptions) => void;
  toggle: (
    id: number,
    options?: TerminalPaneSearchUiOpenOptions & TerminalPaneSearchUiCloseOptions,
  ) => void;
  isOpen: (id: number) => boolean;
  getStyleOptions: () => Readonly<Required<TerminalPaneSearchUiStyleOptions>>;
  setStyleOptions: (options: TerminalPaneSearchUiStyleOptions) => void;
};

/**
 * Compatibility handle for APIs/plugins that still address the single
 * mounted terminal as pane id 1.
 */
export class TerminalPaneHandle implements TerminalPaneApi {
  private readonly resolveSurface: () => TerminalSurface;
  private readonly searchUiOps: SearchUiHandleOps;

  constructor(resolveSurface: () => TerminalSurface, searchUiOps: SearchUiHandleOps) {
    this.resolveSurface = resolveSurface;
    this.searchUiOps = searchUiOps;
  }

  get id(): number {
    return this.resolveSurface().id;
  }

  init(): Promise<void> {
    return this.resolveSurface().app.init();
  }

  setRenderer(value: "auto" | "webgpu" | "webgl2"): void {
    this.resolveSurface().app.setRenderer(value);
  }

  setPaused(value: boolean): void {
    this.resolveSurface().app.setPaused(value);
  }

  togglePause(): void {
    this.resolveSurface().app.togglePause();
  }

  setFontSize(value: number): void {
    this.resolveSurface().app.setFontSize(value);
  }

  setLigatures(value: boolean): void {
    this.resolveSurface().app.setLigatures(value);
  }

  setFontHinting(value: boolean): void {
    this.resolveSurface().app.setFontHinting(value);
  }

  setFontHintTarget(value: TerminalFontHintTarget): void {
    this.resolveSurface().app.setFontHintTarget(value);
  }

  setFontSources(sources: TerminalFontSource[]): Promise<void> {
    return this.resolveSurface().app.setFontSources(sources);
  }

  applyTheme(theme: GhosttyTheme, sourceLabel?: string): void {
    this.resolveSurface().app.applyTheme(theme, sourceLabel);
  }

  resetTheme(): void {
    this.resolveSurface().app.resetTheme();
  }

  sendInput(text: string, source?: string): void {
    this.resolveSurface().app.sendInput(text, source);
  }

  sendKeyInput(text: string, source?: string): void {
    this.resolveSurface().app.sendKeyInput(text, source);
  }

  clearScreen(): void {
    this.resolveSurface().app.clearScreen();
  }

  connectPty(url = ""): void {
    this.resolveSurface().app.connectPty(url);
  }

  disconnectPty(): void {
    this.resolveSurface().app.disconnectPty();
  }

  isPtyConnected(): boolean {
    return this.resolveSurface().app.isPtyConnected();
  }

  setMouseMode(value: MouseMode): void {
    this.resolveSurface().app.setMouseMode(value);
  }

  getMouseStatus(): ReturnType<InputHandler["getMouseStatus"]> {
    return this.resolveSurface().app.getMouseStatus();
  }

  copySelectionToClipboard(): Promise<boolean> {
    return this.resolveSurface().app.copySelectionToClipboard();
  }

  pasteFromClipboard(): Promise<boolean> {
    return this.resolveSurface().app.pasteFromClipboard();
  }

  selectWordAtClientPoint(clientX: number, clientY: number): boolean {
    return this.resolveSurface().app.selectWordAtClientPoint(clientX, clientY);
  }

  setSearchQuery(query: string): void {
    this.resolveSurface().app.setSearchQuery(query);
  }

  clearSearch(): void {
    this.resolveSurface().app.clearSearch();
  }

  searchNext(): void {
    this.resolveSurface().app.searchNext();
  }

  searchPrevious(): void {
    this.resolveSurface().app.searchPrevious();
  }

  getSearchState(): TerminalSearchState {
    return this.resolveSurface().app.getSearchState();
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
    this.resolveSurface().app.dumpAtlasForCodepoint(cp);
  }

  resize(cols: number, rows: number): void {
    this.resolveSurface().app.resize(cols, rows);
  }

  focus(): void {
    this.resolveSurface().app.focus();
  }

  blur(): void {
    this.resolveSurface().app.blur();
  }

  updateSize(force?: boolean): void {
    this.resolveSurface().app.updateSize(force);
  }

  getBackend(): string {
    return this.resolveSurface().app.getBackend();
  }

  getSearchUiStyleOptions(): Readonly<Required<TerminalPaneSearchUiStyleOptions>> {
    return this.searchUiOps.getStyleOptions();
  }

  setSearchUiStyleOptions(options: TerminalPaneSearchUiStyleOptions): void {
    this.searchUiOps.setStyleOptions(options);
  }

  setShaderStages(stages: TerminalShaderStage[]): void {
    this.resolveSurface().app.setShaderStages(stages);
  }

  getShaderStages(): TerminalShaderStage[] {
    return this.resolveSurface().app.getShaderStages();
  }

  getRawPane(): TerminalSurface {
    return this.resolveSurface();
  }
}
