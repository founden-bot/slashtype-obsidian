export interface Snippet {
  keyword: string;
  name: string;
  text: string;
}

export interface ExpandVars {
  date?: string;
  time?: string;
  datetime?: string;
  clipboard?: string;
  selection?: string;
  filename?: string;
}

export interface AutoExpandMatch {
  snippet: Snippet;
  /** 0-based start column on the current line where /keyword begins. */
  startCh: number;
  /** 0-based end column on the current line (includes trailing delimiter if waiting on prefix). */
  endCh: number;
  /** Trailing delimiter character to keep after expanded text (empty for immediate matches). */
  trailing: string;
}

export const VERSION = "1.0.0";
export const FREE_LOCAL_LIMIT = 20;
export const DEFAULT_API_BASE = "https://slashtype.co";

export const DEFAULT_SNIPPETS: Snippet[] = [
  {
    keyword: "/meeting",
    name: "Meeting notes",
    text: "## Meeting — {date}\n- **Attendees:** {cursor}\n- **Agenda:**\n  - \n- **Decisions:**\n  - \n- **Next steps:**\n  - [ ] ",
  },
  {
    keyword: "/daily",
    name: "Daily note header",
    text: "## {date}\n\n### Top 3 priorities\n1. {cursor}\n2. \n3. \n\n### Notes\n- ",
  },
  {
    keyword: "/callout",
    name: "Note callout block",
    text: "> [!note]\n> {cursor}",
  },
  {
    keyword: "/todo",
    name: "Dated task item",
    text: "- [ ] {cursor} (added {date})",
  },
  {
    keyword: "/summary",
    name: "Executive summary",
    text: "**Context:** {cursor}\n**Key takeaway:** \n**Action required:** ",
  },
  {
    keyword: "/email",
    name: "Follow-up draft",
    text: "Hi {cursor},\n\nThanks for taking the time today. Here are the key takeaways and next steps:\n- \n\nBest,",
  },
  {
    keyword: "/date",
    name: "ISO date",
    text: "{date}",
  },
  {
    keyword: "/shrug",
    name: "Shrug",
    text: "¯\\_(ツ)_/¯",
  },
];

export function normalizeLineEndings(text: unknown): string {
  if (typeof text !== "string") return "";
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export function normalizeKeyword(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let trimmed = raw.trim();
  if (!trimmed || trimmed === "/") return null;
  if (!trimmed.startsWith("/")) trimmed = "/" + trimmed;
  if (!/^\/[A-Za-z0-9._-]+$/.test(trimmed)) return null;
  return trimmed;
}

export function normalizeSnippets(raw: unknown): Snippet[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Snippet[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const kw = normalizeKeyword(rec.keyword ?? rec.trigger ?? rec.shortcut);
    const text = normalizeLineEndings(rec.text ?? rec.body ?? rec.content ?? "");
    if (!kw || !text) continue;
    const key = kw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const rawName = rec.name ?? rec.title;
    const name = typeof rawName === "string" && rawName.trim() ? rawName.trim() : kw;
    out.push({ keyword: kw, name, text });
  }
  return out;
}

const BOUNDARY_CHARS = new Set([
  " ", "\t", "\n", "(", "[", "{", "<", '"', "'", "`", ".", ",", ";", ":", "!", "?", "-", ">",
]);

const PREFIX_TRIGGERS = new Set([
  " ", "\t", ".", ",", ";", ":", "!", "?", ")", "]", "}",
]);

export function isBoundaryChar(ch: string | undefined): boolean {
  return ch === undefined || ch === "" || BOUNDARY_CHARS.has(ch);
}

/**
 * Parse a /keyword ending right at the cursor on a single line.
 * Rejects URLs (`https://slashtype.co/pr`) and file paths (`src/utils/pr`).
 */
export function parseKeywordBeforeCursor(
  lineBefore: string
): { keyword: string; startCh: number; endCh: number } | null {
  if (!lineBefore) return null;
  const m = /(\/[A-Za-z0-9._-]+)$/.exec(lineBefore);
  if (!m) return null;
  const keyword = m[1];
  const startCh = m.index;
  const prev = startCh > 0 ? lineBefore[startCh - 1] : undefined;
  if (!isBoundaryChar(prev)) return null;
  return { keyword, startCh, endCh: lineBefore.length };
}

export function findSnippet(snippets: Snippet[], keyword: string): Snippet | null {
  if (!keyword) return null;
  const lower = keyword.toLowerCase();
  let fallback: Snippet | null = null;
  for (const s of snippets) {
    if (s.keyword === keyword) return s;
    if (!fallback && s.keyword.toLowerCase() === lower) fallback = s;
  }
  return fallback;
}

export function hasLongerPrefix(snippets: Snippet[], keyword: string): boolean {
  const lower = keyword.toLowerCase();
  for (const s of snippets) {
    const k = s.keyword.toLowerCase();
    if (k.length > lower.length && k.startsWith(lower)) return true;
  }
  return false;
}

/**
 * Determine whether `lineBefore` (text from line start up to cursor) should auto-expand.
 * - Immediate match: `/keyword` at end of line when no longer keyword shares that prefix.
 * - Prefix-wait match: `/keyword` followed by a single space/punctuation delimiter when a
 *   longer keyword shares that prefix (preserves the trailing delimiter).
 */
export function findAutoExpandMatch(
  snippets: Snippet[],
  lineBefore: string
): AutoExpandMatch | null {
  if (!lineBefore || snippets.length === 0) return null;

  // 1. Check immediate match at end of line
  const direct = parseKeywordBeforeCursor(lineBefore);
  if (direct) {
    const snippet = findSnippet(snippets, direct.keyword);
    if (snippet && !hasLongerPrefix(snippets, snippet.keyword)) {
      return {
        snippet,
        startCh: direct.startCh,
        endCh: direct.endCh,
        trailing: "",
      };
    }
    return null;
  }

  // 2. Check prefix-wait match (keyword followed by a single delimiter character)
  const lastChar = lineBefore[lineBefore.length - 1];
  if (!PREFIX_TRIGGERS.has(lastChar)) return null;
  const withoutTrailing = lineBefore.slice(0, -1);
  const delayed = parseKeywordBeforeCursor(withoutTrailing);
  if (!delayed) return null;
  const snippet = findSnippet(snippets, delayed.keyword);
  if (!snippet) return null;
  return {
    snippet,
    startCh: delayed.startCh,
    endCh: lineBefore.length,
    trailing: lastChar,
  };
}

/**
 * Return true if `cursorLine`/`cursorCh` lies inside a Markdown fenced code block
 * (``` or ~~~) or inline backtick span on the current line.
 */
export function isInsideCode(linesUpToCursor: string[], lineBeforeCursor: string): boolean {
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;
  for (let i = 0; i < linesUpToCursor.length - 1; i++) {
    const trimmed = linesUpToCursor[i].trimStart();
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed.slice(marker.length).trim() === "") {
        inFence = false;
      }
    }
  }
  if (inFence) return true;

  // Check inline backticks on current line before cursor
  let tickCount = 0;
  for (let i = 0; i < lineBeforeCursor.length; i++) {
    if (lineBeforeCursor[i] === "`") tickCount += 1;
  }
  return tickCount % 2 === 1;
}

function pad2(n: number): string {
  return n < 10 ? "0" + n : String(n);
}

export function expandWithCursor(
  body: string,
  vars: ExpandVars = {},
  now: Date = new Date()
): { text: string; cursorOffset: number } {
  const dateStr =
    vars.date ?? `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const timeStr = vars.time ?? `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const datetimeStr = vars.datetime ?? `${dateStr} ${timeStr}`;
  const clipStr = normalizeLineEndings(vars.clipboard ?? "");
  const selStr = normalizeLineEndings(vars.selection ?? "");
  const fileStr = vars.filename ?? "";

  let text = normalizeLineEndings(body);
  text = text.split("{date}").join(dateStr);
  text = text.split("{time}").join(timeStr);
  text = text.split("{datetime}").join(datetimeStr);
  text = text.split("{clipboard}").join(clipStr);
  text = text.split("{selection}").join(selStr);
  text = text.split("{filename}").join(fileStr);

  const marker = "{cursor}";
  const idx = text.indexOf(marker);
  if (idx !== -1) {
    const clean = text.slice(0, idx) + text.slice(idx + marker.length).split(marker).join("");
    return { text: clean, cursorOffset: idx };
  }
  return { text, cursorOffset: text.length };
}

/**
 * Convert a 0-based character offset inside `insertedText` (starting at `startLine`, `startCh`)
 * into an Obsidian `{ line, ch }` editor position.
 */
export function offsetToEditorPos(
  startLine: number,
  startCh: number,
  insertedText: string,
  offset: number
): { line: number; ch: number } {
  const clamped = Math.max(0, Math.min(offset, insertedText.length));
  const before = insertedText.slice(0, clamped);
  const parts = before.split("\n");
  if (parts.length === 1) {
    return { line: startLine, ch: startCh + parts[0].length };
  }
  return {
    line: startLine + parts.length - 1,
    ch: parts[parts.length - 1].length,
  };
}
