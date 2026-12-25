import {
  App,
  Editor,
  FuzzyMatch,
  FuzzySuggestModal,
  MarkdownFileInfo,
  Modal,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  SettingDefinitionItem,
  requestUrl,
} from "obsidian";
import {
  DEFAULT_API_BASE,
  DEFAULT_SNIPPETS,
  FREE_LOCAL_LIMIT,
  Snippet,
  VERSION,
  expandWithCursor,
  findAutoExpandMatch,
  findSnippet,
  isInsideCode,
  normalizeKeyword,
  normalizeLineEndings,
  normalizeSnippets,
  offsetToEditorPos,
  parseKeywordBeforeCursor,
} from "./core";

export interface SlashtypeSettings {
  autoExpand: boolean;
  skipCodeBlocks: boolean;
  apiBase: string;
  apiKey: string;
  localSnippets: Snippet[];
  cloudSnippets: Snippet[];
  lastSyncedAt: string;
}

const DEFAULT_SETTINGS: SlashtypeSettings = {
  autoExpand: true,
  skipCodeBlocks: true,
  apiBase: DEFAULT_API_BASE,
  apiKey: "",
  localSnippets: DEFAULT_SNIPPETS,
  cloudSnippets: [],
  lastSyncedAt: "",
};

function parseJsonSafe(raw: string): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function extractErrorMessage(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== "object") return null;
  const err = (parsed as Record<string, unknown>).error;
  return typeof err === "string" && err.trim() ? err.trim() : null;
}

function extractSnippetsArray(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    const list = (parsed as Record<string, unknown>).snippets;
    if (Array.isArray(list)) return list;
  }
  return [];
}

async function readClipboardIfNeeded(body: string): Promise<string> {
  if (!body.includes("{clipboard}")) return "";
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.readText === "function"
    ) {
      return await navigator.clipboard.readText();
    }
  } catch {
    // Clipboard access may be unavailable on some mobile contexts.
  }
  return "";
}

export default class SlashtypePlugin extends Plugin {
  settings: SlashtypeSettings = { ...DEFAULT_SETTINGS };
  private expanding = false;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.registerEvent(
      this.app.workspace.on("editor-change", (editor, info) => {
        void this.handleEditorChange(editor, info);
      })
    );

    this.addCommand({
      id: "expand-at-cursor",
      name: "Expand keyword at cursor",
      editorCallback: (editor, info) => {
        void this.expandAtCursor(editor, info);
      },
    });

    this.addCommand({
      id: "insert-snippet",
      name: "Insert snippet",
      editorCallback: (editor, info) => {
        new SnippetPickerModal(this.app, this, editor, info).open();
      },
    });

    this.addCommand({
      id: "save-snippet",
      name: "Save selection as snippet",
      editorCallback: (editor) => {
        const selection = editor.getSelection();
        new SaveSnippetModal(this.app, this, selection).open();
      },
    });

    this.addCommand({
      id: "sync-library",
      name: "Sync cloud library",
      callback: () => {
        void this.syncCloudLibrary(true);
      },
    });

    this.addSettingTab(new SlashtypeSettingTab(this.app, this));

    if (this.isConnected()) {
      void this.syncCloudLibrary(false);
    }
  }

  isConnected(): boolean {
    return this.settings.apiKey.trim().length > 0;
  }

  getActiveSnippets(): Snippet[] {
    return this.isConnected() ? this.settings.cloudSnippets : this.settings.localSnippets;
  }

  async loadSettings(): Promise<void> {
    const raw: unknown = await this.loadData();
    const loaded = raw && typeof raw === "object" ? (raw as Partial<SlashtypeSettings>) : null;
    const localSnippets =
      loaded && Array.isArray(loaded.localSnippets)
        ? normalizeSnippets(loaded.localSnippets)
        : normalizeSnippets(DEFAULT_SNIPPETS);
    const cloudSnippets =
      loaded && Array.isArray(loaded.cloudSnippets) ? normalizeSnippets(loaded.cloudSnippets) : [];
    this.settings = {
      autoExpand:
        typeof loaded?.autoExpand === "boolean" ? loaded.autoExpand : DEFAULT_SETTINGS.autoExpand,
      skipCodeBlocks:
        typeof loaded?.skipCodeBlocks === "boolean"
          ? loaded.skipCodeBlocks
          : DEFAULT_SETTINGS.skipCodeBlocks,
      apiBase: (typeof loaded?.apiBase === "string" && loaded.apiBase
        ? loaded.apiBase
        : DEFAULT_API_BASE
      ).replace(/\/+$/, ""),
      apiKey: typeof loaded?.apiKey === "string" ? loaded.apiKey.trim() : "",
      localSnippets,
      cloudSnippets,
      lastSyncedAt: typeof loaded?.lastSyncedAt === "string" ? loaded.lastSyncedAt : "",
    };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private getFilename(info?: MarkdownFileInfo): string {
    const file = info?.file ?? this.app.workspace.getActiveFile();
    return file?.basename ?? "";
  }

  private async handleEditorChange(editor: Editor, info: MarkdownFileInfo): Promise<void> {
    if (this.expanding || !this.settings.autoExpand) return;
    if (editor.getSelection()) return;

    const cursor = editor.getCursor("head");
    const lineText = editor.getLine(cursor.line);
    if (typeof lineText !== "string") return;
    const lineBefore = lineText.slice(0, cursor.ch);

    const snippets = this.getActiveSnippets();
    const match = findAutoExpandMatch(snippets, lineBefore);
    if (!match) return;

    if (this.settings.skipCodeBlocks) {
      const linesUpTo: string[] = [];
      for (let i = 0; i <= cursor.line; i++) {
        linesUpTo.push(editor.getLine(i));
      }
      if (isInsideCode(linesUpTo, lineBefore)) return;
    }

    const clipboard = await readClipboardIfNeeded(match.snippet.text);
    const expanded = expandWithCursor(match.snippet.text, {
      clipboard,
      filename: this.getFilename(info),
    });

    // Verify cursor/line did not move while awaiting clipboard
    const currentCursor = editor.getCursor("head");
    if (currentCursor.line !== cursor.line || currentCursor.ch !== cursor.ch) return;
    const currentLine = editor.getLine(cursor.line);
    if (currentLine.slice(0, cursor.ch) !== lineBefore) return;

    const finalText = expanded.text + match.trailing;
    const targetOffset = match.snippet.text.includes("{cursor}")
      ? expanded.cursorOffset
      : finalText.length;

    this.expanding = true;
    try {
      editor.replaceRange(
        finalText,
        { line: cursor.line, ch: match.startCh },
        { line: cursor.line, ch: match.endCh }
      );
      editor.setCursor(offsetToEditorPos(cursor.line, match.startCh, finalText, targetOffset));
    } finally {
      this.expanding = false;
    }
  }

  async expandAtCursor(editor: Editor, info?: MarkdownFileInfo): Promise<boolean> {
    const cursor = editor.getCursor("head");
    const lineText = editor.getLine(cursor.line);
    const lineBefore = lineText.slice(0, cursor.ch);
    const parsed = parseKeywordBeforeCursor(lineBefore);
    if (!parsed) {
      new Notice("No /keyword before cursor.");
      return false;
    }
    const snippet = findSnippet(this.getActiveSnippets(), parsed.keyword);
    if (!snippet) {
      new Notice(`No snippet found for ${parsed.keyword}.`);
      return false;
    }
    await this.insertSnippet(editor, snippet, info, parsed.startCh, parsed.endCh);
    return true;
  }

  async insertSnippet(
    editor: Editor,
    snippet: Snippet,
    info?: MarkdownFileInfo,
    replaceStartCh?: number,
    replaceEndCh?: number
  ): Promise<void> {
    const selection = editor.getSelection();
    const clipboard = await readClipboardIfNeeded(snippet.text);
    const expanded = expandWithCursor(snippet.text, {
      clipboard,
      selection,
      filename: this.getFilename(info),
    });

    this.expanding = true;
    try {
      if (typeof replaceStartCh === "number" && typeof replaceEndCh === "number") {
        const cursor = editor.getCursor("head");
        editor.replaceRange(
          expanded.text,
          { line: cursor.line, ch: replaceStartCh },
          { line: cursor.line, ch: replaceEndCh }
        );
        editor.setCursor(
          offsetToEditorPos(cursor.line, replaceStartCh, expanded.text, expanded.cursorOffset)
        );
      } else {
        const from = editor.getCursor("from");
        if (selection) {
          editor.replaceSelection(expanded.text);
        } else {
          editor.replaceRange(expanded.text, from);
        }
        editor.setCursor(
          offsetToEditorPos(from.line, from.ch, expanded.text, expanded.cursorOffset)
        );
      }
    } finally {
      this.expanding = false;
    }
  }

  async syncCloudLibrary(notify: boolean): Promise<{ ok: boolean; count: number; error?: string }> {
    const key = this.settings.apiKey.trim();
    if (!key) {
      if (notify) new Notice("Add a Slashtype app key in plugin settings first.");
      return { ok: false, count: 0, error: "Not connected" };
    }
    const base = (this.settings.apiBase || DEFAULT_API_BASE).replace(/\/+$/, "");
    try {
      const res = await requestUrl({
        url: `${base}/api/v1/snippets`,
        method: "GET",
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: "application/json",
          "X-Slashtype-App": "obsidian",
          "User-Agent": `slashtype-obsidian/${VERSION}`,
        },
        throw: false,
      });

      const parsed = parseJsonSafe(res.text);
      if (res.status < 200 || res.status >= 300) {
        const msg = extractErrorMessage(parsed) || `Sync failed (HTTP ${res.status}).`;
        if (notify) new Notice(`Slashtype: ${msg}`);
        return { ok: false, count: 0, error: msg };
      }

      const rawList = extractSnippetsArray(parsed);
      const snippets = normalizeSnippets(rawList);
      this.settings.cloudSnippets = snippets;
      this.settings.lastSyncedAt = new Date().toISOString();
      await this.saveSettings();
      if (notify) {
        new Notice(`Slashtype: synced ${snippets.length} snippet${snippets.length === 1 ? "" : "s"}.`);
      }
      return { ok: true, count: snippets.length };
    } catch {
      const msg = "Could not reach slashtype.co. Check your internet connection.";
      if (notify) new Notice(`Slashtype: ${msg}`);
      return { ok: false, count: 0, error: msg };
    }
  }

  async saveSnippet(
    rawKeyword: string,
    rawName: string,
    rawText: string
  ): Promise<{ ok: boolean; error?: string }> {
    const keyword = normalizeKeyword(rawKeyword);
    if (!keyword) {
      return { ok: false, error: "Keyword must start with / and use letters, numbers, ., _, or -." };
    }
    const text = normalizeLineEndings(rawText);
    if (!text.trim()) {
      return { ok: false, error: "Snippet text cannot be empty." };
    }
    const name = rawName.trim() || keyword;
    const item: Snippet = { keyword, name, text };

    if (this.isConnected()) {
      const base = (this.settings.apiBase || DEFAULT_API_BASE).replace(/\/+$/, "");
      try {
        const res = await requestUrl({
          url: `${base}/api/v1/snippets`,
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.settings.apiKey.trim()}`,
            "Content-Type": "application/json",
            Accept: "application/json",
            "X-Slashtype-App": "obsidian",
            "User-Agent": `slashtype-obsidian/${VERSION}`,
          },
          body: JSON.stringify(item),
          throw: false,
        });
        if (res.status < 200 || res.status >= 300) {
          const parsed = parseJsonSafe(res.text);
          return {
            ok: false,
            error: extractErrorMessage(parsed) || `Cloud save failed (HTTP ${res.status}).`,
          };
        }
        const next = this.settings.cloudSnippets.filter(
          (s) => s.keyword.toLowerCase() !== keyword.toLowerCase()
        );
        next.push(item);
        this.settings.cloudSnippets = next;
        await this.saveSettings();
        return { ok: true };
      } catch {
        return { ok: false, error: "Could not reach slashtype.co." };
      }
    }

    const exists = findSnippet(this.settings.localSnippets, keyword);
    if (!exists && this.settings.localSnippets.length >= FREE_LOCAL_LIMIT) {
      return {
        ok: false,
        error: `Offline library holds up to ${FREE_LOCAL_LIMIT} snippets. Connect a Slashtype library in settings for unlimited synced snippets.`,
      };
    }

    const next = exists
      ? this.settings.localSnippets.map((s) =>
          s.keyword.toLowerCase() === keyword.toLowerCase() ? item : s
        )
      : [...this.settings.localSnippets, item];
    this.settings.localSnippets = next;
    await this.saveSettings();
    return { ok: true };
  }

  async deleteLocalSnippet(keyword: string): Promise<void> {
    this.settings.localSnippets = this.settings.localSnippets.filter(
      (s) => s.keyword.toLowerCase() !== keyword.toLowerCase()
    );
    await this.saveSettings();
  }
}

class SnippetPickerModal extends FuzzySuggestModal<Snippet> {
  private plugin: SlashtypePlugin;
  private editor: Editor;
  private info: MarkdownFileInfo;

  constructor(app: App, plugin: SlashtypePlugin, editor: Editor, info: MarkdownFileInfo) {
    super(app);
    this.plugin = plugin;
    this.editor = editor;
    this.info = info;
    this.setPlaceholder("Type a /keyword or snippet name...");
  }

  getItems(): Snippet[] {
    return this.plugin.getActiveSnippets();
  }

  getItemText(item: Snippet): string {
    return `${item.keyword} ${item.name} ${item.text}`;
  }

  renderSuggestion(match: FuzzyMatch<Snippet>, el: HTMLElement): void {
    const item = match.item;
    const row = el.createDiv({ cls: "slashtype-suggest-row" });
    const top = row.createDiv({ cls: "slashtype-suggest-top" });
    top.createSpan({ cls: "slashtype-snippet-keyword", text: item.keyword });
    if (item.name && item.name !== item.keyword) {
      top.createSpan({ cls: "slashtype-snippet-name", text: item.name });
    }
    row.createDiv({ cls: "slashtype-suggest-preview", text: item.text.replace(/\n/g, " ") });
  }

  onChooseItem(item: Snippet): void {
    void this.plugin.insertSnippet(this.editor, item, this.info);
  }
}

class SaveSnippetModal extends Modal {
  private plugin: SlashtypePlugin;
  private initialText: string;

  constructor(app: App, plugin: SlashtypePlugin, initialText: string) {
    super(app);
    this.plugin = plugin;
    this.initialText = initialText;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    new Setting(contentEl).setName("Save snippet").setHeading();

    const kwWrap = contentEl.createDiv({ cls: "slashtype-modal-field" });
    kwWrap.createEl("label", { text: "Keyword (starts with /)" });
    const kwInput = kwWrap.createEl("input", { type: "text", attr: { placeholder: "/sig" } });

    const nameWrap = contentEl.createDiv({ cls: "slashtype-modal-field" });
    nameWrap.createEl("label", { text: "Name (optional)" });
    const nameInput = nameWrap.createEl("input", {
      type: "text",
      attr: { placeholder: "Email signature" },
    });

    const textWrap = contentEl.createDiv({ cls: "slashtype-modal-field" });
    textWrap.createEl("label", {
      text: "Snippet text (supports {date}, {time}, {clipboard}, {cursor})",
    });
    const textArea = textWrap.createEl("textarea");
    textArea.value = this.initialText;

    const actions = contentEl.createDiv({ cls: "slashtype-modal-actions" });
    const cancelBtn = actions.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());

    const saveBtn = actions.createEl("button", { text: "Save snippet", cls: "mod-cta" });
    saveBtn.addEventListener("click", () => {
      void (async () => {
        const res = await this.plugin.saveSnippet(kwInput.value, nameInput.value, textArea.value);
        if (!res.ok) {
          new Notice(res.error || "Could not save snippet.");
          return;
        }
        new Notice(`Saved ${normalizeKeyword(kwInput.value) || kwInput.value}.`);
        this.close();
      })();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

class SlashtypeSettingTab extends PluginSettingTab {
  private plugin: SlashtypePlugin;

  constructor(app: App, plugin: SlashtypePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  private refreshTab(): void {
    if (typeof this.update === "function") {
      this.update();
    } else {
      this.display();
    }
  }

  private openNewSnippetModal(): void {
    const modal = new SaveSnippetModal(this.app, this.plugin, "");
    const origClose = modal.onClose.bind(modal);
    modal.onClose = () => {
      origClose();
      this.refreshTab();
    };
    modal.open();
  }

  getControlValue(key: string): unknown {
    if (key === "autoExpand") return this.plugin.settings.autoExpand;
    if (key === "skipCodeBlocks") return this.plugin.settings.skipCodeBlocks;
    return undefined;
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    if (key === "autoExpand" && typeof value === "boolean") {
      this.plugin.settings.autoExpand = value;
      await this.plugin.saveSettings();
    } else if (key === "skipCodeBlocks" && typeof value === "boolean") {
      this.plugin.settings.skipCodeBlocks = value;
      await this.plugin.saveSettings();
    }
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const connected = this.plugin.isConnected();
    const snippets = this.plugin.getActiveSnippets();

    return [
      {
        type: "group",
        id: "expansion",
        heading: "Expansion",
        items: [
          {
            name: "Auto-expand /keyword as you type",
            desc: "Automatically replace /keyword snippets as you type in notes. Keywords that start a longer keyword wait for space or punctuation.",
            control: {
              type: "toggle",
              key: "autoExpand",
              defaultValue: DEFAULT_SETTINGS.autoExpand,
            },
          },
          {
            name: "Skip code blocks and inline code",
            desc: "Avoid expanding /keywords inside fenced code blocks and backtick spans.",
            control: {
              type: "toggle",
              key: "skipCodeBlocks",
              defaultValue: DEFAULT_SETTINGS.skipCodeBlocks,
            },
          },
        ],
      },
      {
        type: "group",
        id: "cloud-sync",
        heading: "Cloud sync (optional)",
        items: [
          {
            id: "api-key",
            name: "Slashtype app key",
            desc: "Optional. Create a scoped read-and-add key at slashtype.co/app/keys?app=obsidian to sync one library across desktop, browser, and mobile. Leave blank to stay 100% offline.",
            render: (setting) => {
              let draftKey = this.plugin.settings.apiKey;
              setting
                .addText((text) => {
                  text.inputEl.type = "password";
                  text
                    .setPlaceholder("sla_...")
                    .setValue(draftKey)
                    .onChange((value) => {
                      draftKey = value.trim();
                    });
                })
                .addButton((btn) =>
                  btn
                    .setButtonText(this.plugin.isConnected() ? "Sync now" : "Connect")
                    .setCta()
                    .onClick(async () => {
                      this.plugin.settings.apiKey = draftKey;
                      await this.plugin.saveSettings();
                      const res = await this.plugin.syncCloudLibrary(true);
                      if (res.ok) this.refreshTab();
                    })
                );
            },
          },
          {
            id: "connection-status",
            name: "Connection status",
            desc: `Connected (${this.plugin.settings.cloudSnippets.length} cloud snippets${
              this.plugin.settings.lastSyncedAt
                ? `, synced ${this.plugin.settings.lastSyncedAt.slice(0, 16).replace("T", " ")} UTC`
                : ""
            }).`,
            visible: () => this.plugin.isConnected(),
            render: (setting) => {
              setting.addButton((btn) =>
                btn
                  .setButtonText("Disconnect")
                  .setDestructive()
                  .onClick(async () => {
                    this.plugin.settings.apiKey = "";
                    this.plugin.settings.cloudSnippets = [];
                    this.plugin.settings.lastSyncedAt = "";
                    await this.plugin.saveSettings();
                    new Notice("Slashtype disconnected. Using local offline snippets.");
                    this.refreshTab();
                  })
              );
            },
          },
        ],
      },
      {
        type: "list",
        id: "snippets",
        heading: connected
          ? `Snippets (${snippets.length} synced)`
          : `Snippets (${snippets.length}/${FREE_LOCAL_LIMIT} offline)`,
        emptyState: "No snippets yet. Add one to expand /keywords as you type.",
        addItem: {
          name: "New snippet",
          action: () => {
            this.openNewSnippetModal();
          },
        },
        onDelete: connected
          ? undefined
          : (index) => {
              const target = this.plugin.settings.localSnippets[index];
              if (!target) return;
              void (async () => {
                await this.plugin.deleteLocalSnippet(target.keyword);
                this.refreshTab();
              })();
            },
        items: snippets.map((s) => ({
          id: `snippet-${s.keyword.toLowerCase()}`,
          name: s.name && s.name !== s.keyword ? `${s.keyword} — ${s.name}` : s.keyword,
          desc: s.text.replace(/\n/g, " "),
        })),
      },
    ];
  }

  /** Fallback renderer for Obsidian versions earlier than 1.13.0. */
  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("Expansion").setHeading();

    new Setting(containerEl)
      .setName("Auto-expand /keyword as you type")
      .setDesc(
        "Automatically replace /keyword snippets as you type in notes. Keywords that start a longer keyword wait for space or punctuation."
      )
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoExpand).onChange(async (value) => {
          this.plugin.settings.autoExpand = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Skip code blocks and inline code")
      .setDesc("Avoid expanding /keywords inside fenced code blocks and backtick spans.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.skipCodeBlocks).onChange(async (value) => {
          this.plugin.settings.skipCodeBlocks = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl).setName("Cloud sync (optional)").setHeading();

    let draftKey = this.plugin.settings.apiKey;
    new Setting(containerEl)
      .setName("Slashtype app key")
      .setDesc(
        "Optional. Create a scoped read-and-add key at slashtype.co/app/keys?app=obsidian to sync one library across desktop, browser, and mobile. Leave blank to stay 100% offline."
      )
      .addText((text) => {
        text.inputEl.type = "password";
        text
          .setPlaceholder("sla_...")
          .setValue(draftKey)
          .onChange((value) => {
            draftKey = value.trim();
          });
      })
      .addButton((btn) =>
        btn
          .setButtonText(this.plugin.isConnected() ? "Sync now" : "Connect")
          .setCta()
          .onClick(async () => {
            this.plugin.settings.apiKey = draftKey;
            await this.plugin.saveSettings();
            const res = await this.plugin.syncCloudLibrary(true);
            if (res.ok) this.display();
          })
      );

    if (this.plugin.isConnected()) {
      new Setting(containerEl)
        .setName("Connection status")
        .setDesc(
          `Connected (${this.plugin.settings.cloudSnippets.length} cloud snippets${
            this.plugin.settings.lastSyncedAt
              ? `, synced ${this.plugin.settings.lastSyncedAt.slice(0, 16).replace("T", " ")} UTC`
              : ""
          }).`
        )
        .addButton((btn) =>
          btn.setButtonText("Disconnect").onClick(async () => {
            this.plugin.settings.apiKey = "";
            this.plugin.settings.cloudSnippets = [];
            this.plugin.settings.lastSyncedAt = "";
            await this.plugin.saveSettings();
            new Notice("Slashtype disconnected. Using local offline snippets.");
            this.display();
          })
        );
    }

    new Setting(containerEl).setName("Snippets").setHeading();

    new Setting(containerEl)
      .setName("Add snippet")
      .setDesc(
        this.plugin.isConnected()
          ? "Adds a new snippet to your connected Slashtype cloud library."
          : `Offline mode holds up to ${FREE_LOCAL_LIMIT} local snippets (${this.plugin.settings.localSnippets.length}/${FREE_LOCAL_LIMIT} used).`
      )
      .addButton((btn) =>
        btn.setButtonText("New snippet").onClick(() => {
          this.openNewSnippetModal();
        })
      );

    const listEl = containerEl.createDiv({ cls: "slashtype-snippet-list" });
    const snippets = this.plugin.getActiveSnippets();
    for (const s of snippets) {
      const row = listEl.createDiv({ cls: "slashtype-snippet-row" });
      const meta = row.createDiv({ cls: "slashtype-snippet-meta" });
      meta.createSpan({ cls: "slashtype-snippet-keyword", text: s.keyword });
      if (s.name && s.name !== s.keyword) {
        meta.createSpan({ cls: "slashtype-snippet-name", text: s.name });
      }
      meta.createDiv({ cls: "slashtype-snippet-preview", text: s.text });

      if (!this.plugin.isConnected()) {
        const delBtn = row.createEl("button", { text: "Remove" });
        delBtn.addEventListener("click", () => {
          void (async () => {
            await this.plugin.deleteLocalSnippet(s.keyword);
            this.display();
          })();
        });
      }
    }
  }
}
