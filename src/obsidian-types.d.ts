declare module "obsidian" {
  export interface EditorPosition {
    line: number;
    ch: number;
  }

  export interface Editor {
    getCursor(which?: "from" | "to" | "head" | "anchor"): EditorPosition;
    setCursor(pos: EditorPosition): void;
    getLine(line: number): string;
    getSelection(): string;
    replaceRange(replacement: string, from: EditorPosition, to?: EditorPosition): void;
    replaceSelection(replacement: string): void;
  }

  export interface MarkdownFileInfo {
    file?: { basename: string; name: string } | null;
  }

  export interface EventRef {}

  export interface Workspace {
    on(name: "editor-change", callback: (editor: Editor, info: MarkdownFileInfo) => void): EventRef;
    getActiveFile(): { basename: string; name: string } | null;
  }

  export interface App {
    workspace: Workspace;
  }

  export interface RequestUrlParam {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    throw?: boolean;
  }

  export interface RequestUrlResponse {
    status: number;
    text: string;
    json: unknown;
  }

  export function requestUrl(request: RequestUrlParam): Promise<RequestUrlResponse>;

  export class Notice {
    constructor(message: string, timeout?: number);
  }

  export class Plugin {
    app: App;
    constructor(app: App, manifest: unknown);
    loadData(): Promise<unknown>;
    saveData(data: unknown): Promise<void>;
    registerEvent(eventRef: EventRef): void;
    addCommand(command: {
      id: string;
      name: string;
      callback?: () => void;
      editorCallback?: (editor: Editor, ctx: MarkdownFileInfo) => void;
    }): void;
    addSettingTab(tab: PluginSettingTab): void;
  }

  export class Modal {
    app: App;
    contentEl: HTMLElement & ObsidianEl;
    constructor(app: App);
    open(): void;
    close(): void;
    onOpen(): void;
    onClose(): void;
  }

  export abstract class FuzzySuggestModal<T> {
    app: App;
    constructor(app: App);
    open(): void;
    close(): void;
    setPlaceholder(placeholder: string): void;
    abstract getItems(): T[];
    abstract getItemText(item: T): string;
    abstract onChooseItem(item: T, evt: MouseEvent | KeyboardEvent): void;
    renderSuggestion?(match: { item: T }, el: HTMLElement & ObsidianEl): void;
  }

  export class PluginSettingTab {
    app: App;
    containerEl: HTMLElement & ObsidianEl;
    constructor(app: App, plugin: Plugin);
    display(): void;
  }

  export interface ToggleComponent {
    setValue(value: boolean): ToggleComponent;
    onChange(cb: (value: boolean) => unknown): ToggleComponent;
  }

  export interface TextComponent {
    inputEl: HTMLInputElement;
    setPlaceholder(placeholder: string): TextComponent;
    setValue(value: string): TextComponent;
    onChange(cb: (value: string) => unknown): TextComponent;
  }

  export interface ButtonComponent {
    setButtonText(name: string): ButtonComponent;
    setCta(): ButtonComponent;
    setWarning(): ButtonComponent;
    onClick(cb: () => unknown): ButtonComponent;
  }

  export class Setting {
    constructor(containerEl: HTMLElement);
    setName(name: string): Setting;
    setDesc(desc: string): Setting;
    setHeading(): Setting;
    addToggle(cb: (toggle: ToggleComponent) => unknown): Setting;
    addText(cb: (text: TextComponent) => unknown): Setting;
    addButton(cb: (button: ButtonComponent) => unknown): Setting;
  }

  export interface ObsidianEl {
    empty(): void;
    setText(val: string): void;
    createEl<K extends keyof HTMLElementTagNameMap>(
      tag: K,
      o?: { text?: string; cls?: string; attr?: Record<string, string>; type?: string; value?: string }
    ): HTMLElementTagNameMap[K] & ObsidianEl;
    createDiv(o?: { text?: string; cls?: string }): HTMLDivElement & ObsidianEl;
    createSpan(o?: { text?: string; cls?: string }): HTMLSpanElement & ObsidianEl;
  }
}
