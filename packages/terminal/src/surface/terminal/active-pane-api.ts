import type { InputHandler, MouseMode } from "../../input";
import type { GhosttyTheme } from "@maal/theme";
import type { TerminalPaneHandle } from "../terminal-pane-handle";
import type {
  TerminalPaneSearchUiCloseOptions,
  TerminalPaneSearchUiOpenOptions,
} from "../pane-search-ui";
import type { TerminalManagedPaneSearchUiStyleOptions } from "../pane-app-manager";

export abstract class TerminalActivePaneApi {
  protected abstract requireActivePaneHandle(): TerminalPaneHandle;

  isPtyConnected(): boolean {
    return this.requireActivePaneHandle().isPtyConnected();
  }

  setRenderer(value: "auto" | "webgpu" | "webgl2"): void {
    this.requireActivePaneHandle().setRenderer(value);
  }

  setPaused(value: boolean): void {
    this.requireActivePaneHandle().setPaused(value);
  }

  togglePause(): void {
    this.requireActivePaneHandle().togglePause();
  }

  setFontSize(value: number): void {
    this.requireActivePaneHandle().setFontSize(value);
  }

  applyTheme(theme: GhosttyTheme, sourceLabel?: string): void {
    this.requireActivePaneHandle().applyTheme(theme, sourceLabel);
  }

  resetTheme(): void {
    this.requireActivePaneHandle().resetTheme();
  }

  sendInput(text: string, source?: string): void {
    this.requireActivePaneHandle().sendInput(text, source);
  }

  sendKeyInput(text: string, source?: string): void {
    this.requireActivePaneHandle().sendKeyInput(text, source);
  }

  clearScreen(): void {
    this.requireActivePaneHandle().clearScreen();
  }

  setMouseMode(value: MouseMode): void {
    this.requireActivePaneHandle().setMouseMode(value);
  }

  getMouseStatus(): ReturnType<InputHandler["getMouseStatus"]> {
    return this.requireActivePaneHandle().getMouseStatus();
  }

  copySelectionToClipboard(): Promise<boolean> {
    return this.requireActivePaneHandle().copySelectionToClipboard();
  }

  pasteFromClipboard(): Promise<boolean> {
    return this.requireActivePaneHandle().pasteFromClipboard();
  }

  openSearch(options?: TerminalPaneSearchUiOpenOptions): void {
    this.requireActivePaneHandle().openSearch(options);
  }

  closeSearch(options?: TerminalPaneSearchUiCloseOptions): void {
    this.requireActivePaneHandle().closeSearch(options);
  }

  toggleSearch(options?: TerminalPaneSearchUiOpenOptions & TerminalPaneSearchUiCloseOptions): void {
    this.requireActivePaneHandle().toggleSearch(options);
  }

  isSearchOpen(): boolean {
    return this.requireActivePaneHandle().isSearchOpen();
  }

  getSearchUiStyleOptions(): Readonly<Required<TerminalManagedPaneSearchUiStyleOptions>> {
    return this.requireActivePaneHandle().getSearchUiStyleOptions();
  }

  setSearchUiStyleOptions(options: TerminalManagedPaneSearchUiStyleOptions): void {
    this.requireActivePaneHandle().setSearchUiStyleOptions(options);
  }

  dumpAtlasForCodepoint(cp: number): void {
    this.requireActivePaneHandle().dumpAtlasForCodepoint(cp);
  }

  updateSize(force?: boolean): void {
    this.requireActivePaneHandle().updateSize(force);
  }

  getBackend(): string {
    return this.requireActivePaneHandle().getBackend();
  }
}
