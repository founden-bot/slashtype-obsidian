#!/usr/bin/env node
/**
 * End-to-end verification suite for Slashtype for Obsidian:
 * 1. Obsidian Community Plugin static & manifest compliance audit
 * 2. Pure expansion engine tests (boundaries, prefix-wait, code blocks, {cursor}, CRLF)
 * 3. Built CommonJS `main.js` live integration test with mock Obsidian API + loopback `/api/v1/snippets` server
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(here, "manifest.json"), "utf8"));
const versions = JSON.parse(fs.readFileSync(path.join(here, "versions.json"), "utf8"));
const mainJs = fs.readFileSync(path.join(here, "main.js"), "utf8");
const stylesCss = fs.readFileSync(path.join(here, "styles.css"), "utf8");

// 1. Obsidian Community Plugin compliance checks
assert.equal(manifest.id, "slashtype");
assert(!/obsidian/i.test(manifest.id), "manifest id must not contain obsidian");
assert(!/obsidian/i.test(manifest.name), "manifest name must not contain obsidian");
assert(!/obsidian/i.test(manifest.description), "manifest description must not contain obsidian");
assert(manifest.description.length <= 250 && manifest.description.endsWith("."), "description <= 250 chars ending with period");
assert.equal(manifest.isDesktopOnly, false, "must support desktop + mobile");
assert.equal(versions[manifest.version], manifest.minAppVersion, "versions.json must match manifest.json");
assert(!/innerHTML|outerHTML|insertAdjacentHTML|console\.log\s*\(/.test(mainJs), "no banned DOM/console patterns");
assert(stylesCss.includes(".slashtype-snippet-row"), "styles.css present");
console.log("PASS Obsidian Community Plugin manifest & static compliance");

// 2. Start loopback /api/v1/snippets server matching live Next.js route contract
const cloudStore = [
  { keyword: "/addr", name: "Short address", text: "123 Main St" },
  { keyword: "/address", name: "Full address", text: "123 Main St\nSuite 400\n{cursor}Amsterdam" },
  { keyword: "/note", name: "Note header", text: "File: {filename} ({date})\n- {cursor}" },
];
const VALID_KEY = "sla_" + "a".repeat(43);

const server = http.createServer(async (req, res) => {
  const auth = req.headers.authorization || "";
  if (auth !== `Bearer ${VALID_KEY}`) {
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Invalid key" }));
    return;
  }
  if (req.method === "GET" && req.url === "/api/v1/snippets") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ version: 1, snippets: cloudStore }));
    return;
  }
  if (req.method === "POST" && req.url === "/api/v1/snippets") {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    assert(typeof body.keyword === "string" && typeof body.name === "string" && typeof body.text === "string", "POST must send {keyword, name, text}");
    if (cloudStore.some((s) => s.keyword.toLowerCase() === body.keyword.toLowerCase())) {
      res.writeHead(409, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Already exists" }));
      return;
    }
    cloudStore.push(body);
    res.writeHead(201, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ added: body }));
    return;
  }
  res.writeHead(404);
  res.end();
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const apiBase = `http://127.0.0.1:${port}`;

try {
  // 3. Load real compiled main.js with mock 'obsidian' module
  const notices = [];
  const events = new Map();
  const commands = new Map();
  let settingTab = null;
  let savedData = null;

  const mockObsidian = {
    Notice: class Notice {
      constructor(msg) {
        notices.push(msg);
      }
    },
    Plugin: class Plugin {
      constructor(app) {
        this.app = app;
      }
      async loadData() {
        return savedData;
      }
      async saveData(d) {
        savedData = JSON.parse(JSON.stringify(d));
      }
      registerEvent(ref) {
        return ref;
      }
      addCommand(cmd) {
        commands.set(cmd.id, cmd);
      }
      addSettingTab(tab) {
        settingTab = tab;
      }
    },
    Modal: class Modal {},
    FuzzySuggestModal: class FuzzySuggestModal {},
    PluginSettingTab: class PluginSettingTab {},
    Setting: class Setting {},
    requestUrl: async (opts) => {
      const r = await fetch(opts.url, {
        method: opts.method || "GET",
        headers: opts.headers,
        body: opts.body,
      });
      const text = await r.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {}
      return { status: r.status, text, json };
    },
  };

  const origResolve = Module._resolveFilename;
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "obsidian") return mockObsidian;
    return origLoad.apply(this, arguments);
  };

  const require = Module.createRequire(import.meta.url);
  const loaded = require(path.join(here, "main.js"));
  Module._load = origLoad;
  Module._resolveFilename = origResolve;

  const PluginClass = loaded.default || loaded;
  const app = {
    workspace: {
      on(name, cb) {
        events.set(name, cb);
        return { name, cb };
      },
      getActiveFile() {
        return { basename: "Q4-Plan", name: "Q4-Plan.md" };
      },
    },
  };

  const plugin = new PluginClass(app, manifest);
  await plugin.onload();
  assert(commands.has("expand-at-cursor") && commands.has("insert-snippet") && commands.has("save-snippet") && commands.has("sync-library"));
  assert(settingTab && typeof settingTab.getSettingDefinitions === "function", "PluginSettingTab must implement getSettingDefinitions()");
  const defs = settingTab.getSettingDefinitions();
  assert.equal(defs.length, 3, "three declarative setting groups/lists");
  assert.equal(settingTab.getControlValue("autoExpand"), true);
  await settingTab.setControlValue("autoExpand", false);
  assert.equal(plugin.settings.autoExpand, false);
  await settingTab.setControlValue("autoExpand", true);
  assert.equal(plugin.settings.autoExpand, true);

  // Helper mock Editor
  function makeEditor(lines, cursor) {
    const state = { lines: [...lines], cursor: { ...cursor }, selection: "" };
    return {
      state,
      getCursor: () => ({ ...state.cursor }),
      setCursor: (p) => {
        state.cursor = { ...p };
      },
      getLine: (i) => state.lines[i] ?? "",
      getSelection: () => state.selection,
      replaceRange(replacement, from, to = from) {
        const prefix = state.lines[from.line].slice(0, from.ch);
        const suffix = state.lines[to.line].slice(to.ch);
        const combined = prefix + replacement + suffix;
        const newLines = combined.split("\n");
        state.lines.splice(from.line, to.line - from.line + 1, ...newLines);
      },
      replaceSelection(replacement) {
        this.replaceRange(replacement, state.cursor, state.cursor);
      },
    };
  }

  const onEditorChange = events.get("editor-change");

  // Test offline immediate auto-expand + {cursor} positioning
  const ed1 = makeEditor(["/callout"], { line: 0, ch: 8 });
  await onEditorChange(ed1, { file: { basename: "Q4-Plan", name: "Q4-Plan.md" } });
  assert.deepEqual(ed1.state.lines, ["> [!note]", "> "]);
  assert.deepEqual(ed1.state.cursor, { line: 1, ch: 2 });

  // Test URL and fenced code block safety (must NOT expand)
  const edUrl = makeEditor(["See https://slashtype.co/date"], { line: 0, ch: 29 });
  await onEditorChange(edUrl, {});
  assert.deepEqual(edUrl.state.lines, ["See https://slashtype.co/date"]);

  const edCode = makeEditor(["```md", "/callout", "```"], { line: 1, ch: 8 });
  await onEditorChange(edCode, {});
  assert.deepEqual(edCode.state.lines, ["```md", "/callout", "```"]);

  const edInline = makeEditor(["Run `/date"], { line: 0, ch: 10 });
  await onEditorChange(edInline, {});
  assert.deepEqual(edInline.state.lines, ["Run `/date"]);

  console.log("PASS offline live expansion, {cursor} positioning, URL & code-block safety");

  // Test cloud sync + prefix-wait (/addr waits for space when /address exists!)
  plugin.settings.apiBase = apiBase;
  plugin.settings.apiKey = "sla_bad";
  const badSync = await plugin.syncCloudLibrary(false);
  assert.equal(badSync.ok, false);

  plugin.settings.apiKey = VALID_KEY;
  const goodSync = await plugin.syncCloudLibrary(false);
  assert.equal(goodSync.ok, true);
  assert.equal(goodSync.count, 3);

  // /addr alone must NOT fire immediately because /address starts with /addr
  const edWait = makeEditor(["Ship to /addr"], { line: 0, ch: 13 });
  await onEditorChange(edWait, {});
  assert.deepEqual(edWait.state.lines, ["Ship to /addr"]);

  // /addr followed by space fires and keeps the trailing space!
  const edWaitSpace = makeEditor(["Ship to /addr "], { line: 0, ch: 14 });
  await onEditorChange(edWaitSpace, {});
  assert.deepEqual(edWaitSpace.state.lines, ["Ship to 123 Main St "]);
  assert.deepEqual(edWaitSpace.state.cursor, { line: 0, ch: 20 });

  // /address fires immediately and lands cursor right before Amsterdam
  const edLong = makeEditor(["/address"], { line: 0, ch: 8 });
  await onEditorChange(edLong, {});
  assert.deepEqual(edLong.state.lines, ["123 Main St", "Suite 400", "Amsterdam"]);
  assert.deepEqual(edLong.state.cursor, { line: 2, ch: 0 });

  // Cloud save sends {keyword, name, text} to POST /api/v1/snippets
  const saved = await plugin.saveSnippet("/sig", "Signature", "Best,\r\nAlex");
  assert.equal(saved.ok, true);
  assert(cloudStore.some((s) => s.keyword === "/sig" && s.text === "Best,\nAlex"));

  const dup = await plugin.saveSnippet("/sig", "Dup", "Dup");
  assert.equal(dup.ok, false);

  console.log("PASS cloud /api/v1/snippets GET/POST, prefix-wait, and multi-line {cursor}");
  console.log("ALL OBSIDIAN PLUGIN TESTS PASSED");
} finally {
  server.close();
}
