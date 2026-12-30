# Slashtype for Obsidian

Expand `/keyword` text snippets as you type in Obsidian on desktop and mobile, and optionally sync one library across macOS, Windows, Linux, iOS, Android, browsers, VS Code, JetBrains, Sublime Text, Neovim, Emacs, Slack, Gmail, and Outlook.

![Slashtype for Obsidian preview](./preview.png)

## Features

- **Offline first:** Works immediately after install with 8 ready-made Markdown snippets (`/meeting`, `/daily`, `/callout`, `/todo`, `/summary`, `/email`, `/date`, `/shrug`) and up to 20 free local snippets with no account required.
- **Live `/keyword` expansion:** Expands at word boundaries while safely ignoring URLs (`https://example.com/date`), file paths (`src/date`), and Markdown code blocks / inline code.
- **Prefix-safe matching:** If `/addr` and `/address` both exist, `/addr` waits for space or punctuation so you can keep typing `/address`.
- **Dynamic placeholders:** `{date}`, `{time}`, `{datetime}`, `{filename}`, `{clipboard}`, `{selection}`, and `{cursor}` (places the editor cursor directly at `{cursor}` after expansion).
- **Command Palette actions:**
  - `Slashtype: Insert snippet` — fuzzy-search and insert any snippet
  - `Slashtype: Expand keyword at cursor` — manually expand `/keyword` before the cursor
  - `Slashtype: Save selection as snippet` — turn highlighted text into a reusable `/keyword`
  - `Slashtype: Sync cloud library` — pull the latest snippets from your optional cloud library
- **Desktop and mobile:** Zero Node.js dependencies; runs identically on macOS, Windows, Linux, iOS, and Android.

## Optional cloud sync & network disclosure

By default, this plugin makes **zero network requests** and stores your local snippets inside Obsidian's standard plugin `data.json`.

If you want to sync one snippet library across Obsidian and your other apps, you can optionally paste a scoped read-and-add app key created at [slashtype.co/app/keys?app=obsidian](https://slashtype.co/app/keys?app=obsidian). When a key is configured:

- The plugin sends authenticated requests only to `https://slashtype.co/api/v1/snippets` (`GET` to fetch your snippets, `POST` when you explicitly save a new snippet).
- No note contents, vault metadata, telemetry, or analytics are ever sent.
- You can disconnect at any time from Settings or revoke the key from your Slashtype account.

## Installation

### From Obsidian Community Plugins
1. Open **Settings → Community plugins → Browse**.
2. Search for **Slashtype** and select **Install**, then **Enable**.

### Manual installation
1. Download `Slashtype-Obsidian.zip` from [slashtype.co/obsidian](https://slashtype.co/obsidian) or the latest [GitHub Release](https://github.com/founden-bot/slashtype-obsidian/releases).
2. Extract `main.js`, `manifest.json`, and `styles.css` into `<your-vault>/.obsidian/plugins/slashtype/`.
3. Reload Obsidian and enable **Slashtype** in **Settings → Community plugins**.

## License

MIT — see [LICENSE](LICENSE).
- **More Slashtype plugins:** [SiYuan](https://slashtype.co/siyuan) · [Flow Launcher (Windows)](https://github.com/founden-bot/slashtype-flow-launcher) · [PopClip (Mac)](https://slashtype.co/download/Slashtype.popclipextz)

## Switching from TextExpander, Magical, or PhraseExpress?

- **1-click local import:** Convert TextExpander CSV, Raycast JSON, Alfred, Espanso YAML, or PhraseExpress exports directly in your browser at [slashtype.co/import-snippets](https://slashtype.co/import-snippets).
- **Pricing (no per-seat renewals):** 20 snippets free forever offline · **$39 once** Personal Lifetime (up to 5 Mac/Windows computers) · **$99/year flat Team Starter** (up to 10 computers, introductory rate through 31 March 2027) · **$240/year flat Team** (up to 25 computers). Compare 3-year costs at [slashtype.co/savings-calculator](https://slashtype.co/savings-calculator).

### Localized Guides (日本語 · 한국어 · Deutsch · Français · Español · Nederlands)

- **日本語:** [PhraseExpress代替](https://slashtype.co/ja/phraseexpress-alternative?utm_source=github-slashtype-obsidian) · [Text Blaze代替](https://slashtype.co/ja/text-blaze-alternative?utm_source=github-slashtype-obsidian) · [TextExpander代替](https://slashtype.co/ja/textexpander-mac?utm_source=github-slashtype-obsidian)
- **한국어:** [TextExpander 대안](https://slashtype.co/ko/textexpander-alternative-mac?utm_source=github-slashtype-obsidian) · [Windows 상용구 입력기](https://slashtype.co/ko/windows-text-expander?utm_source=github-slashtype-obsidian)
- **Europe:** [DE Text Blaze](https://slashtype.co/de/text-blaze-alternative?utm_source=github-slashtype-obsidian) · [FR PhraseExpress](https://slashtype.co/fr/alternative-phraseexpress?utm_source=github-slashtype-obsidian) · [ES PhraseExpress](https://slashtype.co/es/alternativa-phraseexpress?utm_source=github-slashtype-obsidian) · [NL PhraseExpress](https://slashtype.co/nl/phraseexpress-alternatief?utm_source=github-slashtype-obsidian)

## Direct Checkout & Offline Clipboard (January 2027)

- **Solo Pro Lifetime (New Year offer through Jan 31, 2027):** [**$19 once with code `NEWYEAR27`**](https://slashtype.co/deal/newyear?utm_source=github-obsidian&utm_medium=repo&utm_campaign=direct-workflow-pull-jan27) (regularly $39) — unlimited snippets across up to 5 Mac or Windows computers plus browser, Gmail, Outlook, iPhone, and Android companions.
- **Team Starter (flat rate through Mar 31, 2027):** [**$99/year flat**](https://slashtype.co/teams?utm_source=github-obsidian&utm_medium=repo&utm_campaign=direct-workflow-pull-jan27) for up to 10 computers & 10 people (shared team library + private snippets per teammate, zero per-seat fees).
- **Slashtype Clipboard for Mac:** [**$4.99 once**](https://slashtype.co/clipboard-manager-for-mac?utm_source=github-obsidian&utm_medium=repo&utm_campaign=direct-workflow-pull-jan27) (7-day free trial) — pure native Swift clipboard history & saved texts with zero network permission and automatic password-manager exclusion.
