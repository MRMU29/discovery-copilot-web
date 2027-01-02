<div align="center">

# Discovery Copilot (Web)

**Local-first. Your data stays yours.**

An account-free, local-first (IndexedDB), BYOK product discovery workspace that migrates across devices via `.dcopilot` files.

[![Version](https://img.shields.io/badge/version-v0.3.1-2b4ea8?style=for-the-badge)](./package.json)
[![License](https://img.shields.io/badge/license-MIT-227b70?style=for-the-badge)](LICENSE)
[![Node](https://img.shields.io/badge/Node.js-22%2B-43853d?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-12-227b70?style=for-the-badge&logo=pnpm&logoColor=white)](https://pnpm.io/)

[Live demo](https://discovery-copilot-web.pages.dev) · [Quick start](#quick-start) · [Features](#features) · [Security model](#security-model) · [Issues](https://github.com/MRMU29/discovery-copilot-web/issues)

</div>

English | [简体中文](./README.md)

Not affiliated with Microsoft Discovery or GitHub Copilot. This is a local-first product discovery workbench.

**Turn assumptions, experiments and reports into one complete discovery flow — the data never leaves your browser.**

Live: <https://discovery-copilot-web.pages.dev>

## Contents

| Getting started | Capabilities | Development & reference |
| :--- | :--- | :--- |
| [Quick start](#quick-start)<br />[Mobile](#mobile)<br />[Development](#development) | [Features](#features)<br />[Tech stack](#tech-stack)<br />[Security model](#security-model) | [Deployment](#deployment)<br />[Tests](#tests)<br />[Read-only CLI](#read-only-cli-dcopilot)<br />[Plugins](#plugins)<br />[Privacy & data retention](#privacy--data-retention)<br />[License & credits](#license--credits) |

## Quick start

Open <https://discovery-copilot-web.pages.dev> (or build it yourself per Development below). No sign-up.

1. **Skip or follow the tour** — the first-run guide explains the main areas.
2. **Load the sample project** — click "Load sample project" on the home page, or create a project from scratch.
3. **Write assumptions, see priority** — record assumptions across eight risk categories; priority is computed as Impact × Risk × (1 − Confidence). Switch the matrix to its equivalent table view when needed.
4. **Plan experiments, draw the OST** — generate experiments from an assumption, review and save them; connect opportunities, solutions and experiments in the opportunity solution tree with drag & drop, keyboard equivalents and a table view.
5. **Produce a report** — write it by hand or draft it with AI; AI-generated and user-confirmed content are clearly distinguished. Prefer HTML export for sharing.
6. **Back up** — export `.dcopilot` from Settings → Data backup. It is the only cross-device migration path; an overwrite import creates a local snapshot first.

To use AI, add a provider and enter your own API Key under Settings → AI Provider. **The Key lives in session memory only and is gone when the page closes** — re-enter it after a refresh or restart. You can also skip AI entirely and use Prompt Relay (copy & paste prompts manually). Mobile browsers work too; the layout collapses to a single column.

## Features

| What you want to do | What the workspace provides |
| --- | --- |
| Manage projects | Create / rename / archive (reversible, data kept) / delete (30-day recycle bin) / one-click sample project; the home page shows a cross-project discovery pulse (projects / active projects / open assumptions / running and stale experiments); a name/description search appears once you have more than three |
| Command palette | ⌘/Ctrl+K to jump to a project, search assumptions across projects, create an assumption, export a full backup or toggle the theme; inside a project it jumps to any of the five sections and copies a plain-text project brief in one action; also in the desktop rail and mobile drawer, and `?` opens the shortcut sheet |
| What to do next | The project overview ranks the five assumptions most worth testing from the priority score alongside recent decisions, and links straight to design / run / record result / record decision; the dashboard aggregates pending work across projects (one row per project, top five) and each project card shows its open count; `planned` / `running` experiments untouched for 14+ days are flagged |
| Work through key assumptions | Eight risk categories, Impact × Risk × (1 − Confidence) prioritization, Recharts priority matrix (with an equivalent table view; overlapping dots merge with an ×N count, and the formula is shown on the chart); search by text, filter by status / type, bulk paste one per line, experiment outcomes shown on each assumption; each assumption can carry **sources** (pasted excerpts plus an AI summary with verbatim quotes, the same channel as experiments); refuted assumptions move to a Ruled out list instead of being deleted |
| Plan experiments | Generate from assumptions → review → save; four-column board (drag or keyboard to change status) plus outcome (supported / refuted / inconclusive), metric and actual value; evidence type and strength (exported with the project package), pre-commitment fields, a post-result fork to record the next step, and per-experiment **sources** — your own pasted text plus an AI summary where every point carries a verbatim quote (no online retrieval) |
| Record decisions | Append-only decision log: what you chose, why, and which assumption or experiment it rests on; superseded decisions keep their original text; filter by status / risk category / time window, stored in the URL |
| Draw an opportunity solution tree (OST) | Drag & drop + pinch zoom + keyboard equivalents + table view + viewport culling; the view auto-fits on node changes, Tidy layout reflows the tree by layer, and new nodes avoid overlapping; opportunities take importance / satisfaction and get an **opportunity score** (1–10), sortable in the table view; opportunities can carry **sources**, which the project package and review copy cite |
| Use AI assistance | Three modes: BYOK direct calls (OpenAI-compatible / Gemini), Prompt Relay (zero-setup copy & paste), and Hybrid; identify / experiment / report tasks; review-first workflow (preview / apply / reject / regenerate / cancel); output language follows the UI language, tone and detail have three levels each (identify / report Prompt 1.2.0, experiment Prompt 1.4.0 proposes the cheapest sufficient test first, names the evidence it will yield and pre-commits to both outcomes) |
| Keep AI costs in check | Pre-request token & cost estimates, budget circuit breakers (per-request + monthly), 30-day chart and task mix, monthly budget progress, CSV export; models with unknown pricing are neither estimated nor gated |
| Produce discovery reports | AI-generated or hand-written, AI vs. user-confirmed content distinguished; regeneration shows a line diff first (use new / keep old / merge by section); optional review watermark (source footer + rule on AI sections); optional **redaction** (emails / phone numbers / URLs; HTML / Markdown / JSON; the download filename is redacted too) and an **auto table of contents** (HTML / Markdown only); HTML (faithful, recommended) / Markdown (re-editable) / JSON (programmatic) / PNG (best-effort) export |
| Back up and migrate | `.dcopilot` export (all / single project), import (six-scenario validation, conflict strategies, rollback on failure), automatic pre-overwrite snapshots (3 kept); a data self-check finds orphan rows, broken links and OST cycles and repairs them one at a time; a read-only project package exports overview / assumptions / experiments / OST / reports as one HTML file (≤2 MB), plus a **review copy** with stable A-01 / E-02 codes, row anchors and a copy-paste feedback template |
| Tune appearance & language | Light / dark / follow-system themes (no first-frame flash), launch-screen animation, 8 interface languages (zh-Hans / zh-Hant / en / ja / ko / ru / de / fr, migrating with `.dcopilot`) |
| Extend with plugins | Import declarative `.dcplugin` packages under Settings → Plugins (prompt templates / commands / report skeletons / read-only widgets / UI strings) with validation preview, enable/disable, configuration, export and uninstall; 5 built-in plugins are enabled by default (export footer, evidence coverage widget, terminology & style injection, report skeleton pack, evidence-first prompts) and can only be toggled or configured, not uninstalled; plugin code never runs and nothing leaves the browser |
| Protect privacy & observability | Data stays local, de-identified diagnostics export |

## Mobile

On narrow screens (375 / 390 / 768) the layout collapses to a single column: drawer navigation, >=44px touch targets, bottom safe area, scrollable modals; the priority matrix and OST canvas get table/card equivalents with no horizontal overflow. Screenshots below were captured at 375 / 390 px widths:

| Dashboard | Project overview |
| :---: | :---: |
| ![Mobile dashboard](./screenshots/mobile-dashboard.png) | ![Mobile project overview](./screenshots/mobile-project.png) |

| Settings | Assumptions / OST |
| :---: | :---: |
| ![Mobile settings](./screenshots/mobile-settings.png) | ![Mobile assumptions view](./screenshots/mobile-assumptions.png) |

## Tech stack

React 18 + TypeScript + Vite · Tailwind CSS 4 (single-source design tokens in `src/styles/tokens.css`) · Dexie + IndexedDB · React Router · dnd-kit · Recharts · Zod · marked + DOMPurify · html-to-image · Vitest + fake-indexeddb

## Development

```bash
pnpm install
pnpm dev              # dev server (add --host to test from a phone)
pnpm build            # type check + web output (dist/) + read-only CLI (dist-cli/dcopilot.mjs)
pnpm build:cli        # build only the CLI companion
pnpm size:check       # first-screen size gate: entry / modulepreload / CSS and CSS url() references from dist/index.html, gzip total <= 260 KB; icon / theme-init.js each <= 4 KB (run after build)
pnpm test             # full Vitest suite (166 files / 1192 tests)
pnpm test:coverage    # coverage gate (schemas/db/ai/plugins lines >= 80%, lib >= 93%, services >= 91%, app/hooks >= 70%, overall lines >= 70% and branches >= 83%)
pnpm test:stress      # 20 MB import stress probe (excluded by default: slow, load-sensitive)
pnpm test:e2e         # 14 Playwright smoke flows: project / assumption / ruled-out list / backup / rename+archive / decision / self-check / command palette / project package / review copy / review feedback / portfolio review / source extraction + plugin import & disable (local Edge)
pnpm lint && pnpm typecheck
pnpm arch:check       # layered dependency gate (9-layer matrix, any violation fails, zero exemptions)
pnpm plugin:check     # plugin contract / validation / runtime / registry / bundled plugin tests
pnpm preview          # preview the production build locally
pnpm probe:provider-cors   # provider direct-call CORS matrix (no key needed)
```

- PNG fidelity probe: `/dev/export-probe` (dev mode only)

## Deployment

The build output is fully static (`pnpm build` → `dist/`) and works on any static host. This repository deploys to **Cloudflare Pages** (connected to GitHub; every push to `main` auto-builds):

1. Cloudflare dashboard → Workers & Pages → Create → Pages → connect `MRMU29/discovery-copilot-web`
2. Build command `pnpm build`, output directory `dist`
3. Recommended env vars: `NODE_VERSION=24`, `PNPM_VERSION=12.6` (the Cloudflare build image may ship older defaults); minimum requirements live in `package.json` `engines` (Node >= 22, pnpm >= 10), CI uses Node 22 pinned to pnpm 12.6.0, Cloudflare recommends Node 24 / pnpm 12.6
4. `public/_redirects` (SPA deep-link fallback) and `public/_headers` (CSP and other security headers) take effect automatically with each build

<details>
<summary>Self-hosting (nginx example)</summary>

```nginx
location / {
  try_files $uri $uri/ /index.html;   # SPA fallback
  add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src *; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header Referrer-Policy "strict-origin-when-cross-origin" always;
  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
  add_header Cross-Origin-Opener-Policy "same-origin" always;
  add_header X-Frame-Options "DENY" always;
}
```

</details>

### A note on CSP

`script-src 'self'` is the injection defense; `connect-src *` is **intentionally open** — BYOK users configure their own AI provider base URLs (any domain), which the app cannot know in advance. The app itself loads no third-party scripts.

## Security model

- **The API Key lives in session memory only** (gone when the page closes): never written to IndexedDB or localStorage, never exported with `.dcopilot`, never placed in URLs, logs or diagnostics; there is no "remember key" feature. A Key entered while adding a Provider is also session-only. Re-enter the key after importing a backup on a new device.
- Backup files (`.dcopilot`) and diagnostics contain no secrets; diagnostics hold only de-identified metadata (versions, browser environment, storage overview, last 50 AI request metadata records, and the hostnames of your configured AI providers — domain only, no path or key) with a full preview before export.
- AI output (including report Markdown) is sanitized with DOMPurify both for in-app rendering and exported files (protocol allow-list, XSS defense).
- Plugins are declarative JSON only (no code execution, no `eval` / `new Function` / iframes); code-capable extensions ship only as bundled Tier A plugins with the app, and API keys still live in session memory only.
- The app ships a full Privacy Policy and Terms of Use (with a disclaimer) in-app under Settings → About → Product & documents.

## Privacy & data retention

- Project data lives only in your current browser (IndexedDB); clearing site data or uninstalling the browser = unrecoverable loss, so export backups first.
- When you call AI, the relevant input is sent to the AI service **you configured** and handled under its privacy policy; in Prompt Relay mode the content is handed to the external AI by you and never passes through any server of this app.
- No account, no telemetry, no server, no tracking cookies; static pages are served by the hosting platform.
- Settings → About → Reset app deletes all local data and returns the storage space.
- The API Key lives in session memory only and is gone when the page closes; it is never written to IndexedDB / localStorage, nor exported with `.dcopilot` or diagnostics. Exports use a strict allow-list; `settings` structurally rejects secret-shaped fields.
- Settings → Data backup → Clear project data also deletes local snapshots (a snapshot holds a full `.dcopilot` payload, so keeping it would allow a one-click restore); "Clear all session Keys" only clears in-memory keys and keeps provider configs.

## Pre-release security checks

Run before releasing or contributing:

```bash
pnpm security:check
```

Manual pre-release checklist:

```bash
git status --short                                        # worktree clean, no untracked sensitive files
git ls-files | grep -Ei '\.env|\.pem|\.key|\.dcopilot'   # should print nothing
pnpm security:check                                       # the four checks below + keyword scan
```

The script (`scripts/security-check.mjs`) fails on any of four checks:

1. `git status --porcelain`: untracked files must not match sensitive paths (`.env*`, `*.pem`, `*.key`, …)
2. `git ls-files`: tracked files must not contain sensitive paths
3. All text sources must not match real credential shapes (length-gated patterns for OpenAI/GitHub/AWS/Google/Anthropic keys, PEM private key headers, and assignment-style `apiKey` / `secret` / `token` keywords)
4. The release repository must not include internal workspace docs (AGENTS/HANDOFF/acceptance records, etc.)

On the GitHub side: `.github/dependabot.yml` (weekly npm / GitHub Actions checks) is configured in this repo. **Secret Scanning, Push Protection and Dependabot alerts are repository settings that the public API cannot read (admin-only); verify them under GitHub → Settings → Code security** — this README makes no claim about their state. `.env.example` documents naming conventions only — the app needs no environment variables at runtime.

## Browser support baseline

- **P0**: Windows Chrome / Edge (latest two major versions); Android Chrome (latest)
- **Best effort**: Safari 16+, iOS Safari 16+, Firefox (latest two major versions)
- **Known differences**: tighter storage quota on iOS Safari, background tabs may interrupt long transactions, higher memory peaks on large imports

## Known limitations

1. Score audit trail (score_events) does not migrate with `.dcopilot` (no key in the §7.2 format); current assumption scores migrate fully.
2. PNG report export is best-effort (html-to-image may drift on complex gradients/custom fonts) — **use HTML export for faithful sharing**.
3. Session-memory API keys mean re-entry after every refresh / browser restart. "Save for this session" in Settings only keeps the key in the current page's memory for AI dialogs; it does not survive a refresh.
4. Capacity limits (§5.4): <= 50 local projects, <= 200 assumptions / 300 OST nodes / 100 experiments / 20 reports / 200 decisions per project; imports <= 20 MB per file.
5. The `.dcopilot` format is v2 (adds the decision log); older app versions refuse v2 files, while v1 files are upgraded automatically on import. AI output follows the UI language, but the built-in few-shot examples remain Chinese (they only demonstrate format).
6. BYOK direct calls depend on each provider's CORS policy — use a compatible proxy for providers that block browsers (`pnpm probe:provider-cors` probes without a key).
7. No auto-sync: **local data is the only copy** — export `.dcopilot` backups regularly (deleted projects are restorable from the recycle bin for 30 days).
8. No Service Worker / offline manifest: the first visit needs a network connection to load static assets; offline use later depends on the browser cache and is not guaranteed.
9. Models with unknown pricing are neither cost-estimated nor budget-gated by design; the gate applies only to models with known pricing.
10. The project package is a read-only snapshot capped at 2 MB per file (excess is refused, never truncated); the review watermark only says the section heading was AI-generated, not that its text is unedited.
11. Usage is aggregated by UTC day (same basis as the monthly breaker); prompt tone/detail are recorded per request and never persisted as defaults.
12. "Next steps" and the staleness flag are read-only computations over assumption/experiment state and `updatedAt`; no data format changes, and the 14-day threshold is fixed rather than configurable.
13. Plugins are declarative: plugin-supplied JavaScript never runs, plugins make no network requests and do not read or write project data; install records, toggles, config and private KV stay in this browser only and are not exported with `.dcopilot` (re-import `.dcplugin` files on another device). Built-in plugin report skeletons and prompt templates ship Simplified Chinese and English strings only.

## Tests

Unit + integration + component tests (Vitest; currently 166 files / 1192 tests; fake-indexeddb covers IndexedDB transactions and migrations, `@testing-library/react` covers Dialog / FieldHint / command palette focus and state); dedicated tests for all six import scenarios (valid / invalid / corrupted / legacy / conflict / rollback); `tests/cli/` covers CLI argument parsing, the three commands and the exit-code contract, plus a smoke run that builds the real bundle inside the test and spawns `dcopilot` as a child process. Coverage gate: `schemas`/`db`/`ai`/`plugins` lines >= 80%, `lib` lines >= 93%, `services` lines >= 91%, `app/hooks` lines >= 70%, overall lines >= 70% and global branches >= 83%; the measured surface is the seven layers `src/schemas`, `src/lib`, `src/db`, `src/ai`, `src/services`, `src/plugins`, `src/app/hooks` and deliberately **excludes** UI layers (`components` / `pages`). Current measurement: 92.43% lines across the seven layers (statements 91.06% / branches 85.91% / functions 89.17%), with `lib` lines 94.71%, `services` lines 91.8% and `app/hooks` lines 71.22%. CI runs `pnpm test:coverage`, so a threshold breach fails the build.

Three layers:

| Layer | Command | Notes |
| --- | --- | --- |
| Static | `pnpm lint` / `pnpm ui:check` / `pnpm typecheck` / `pnpm arch:check` | ESLint (incl. react-hooks; type-aware recommended rules apply to `src/services/**` and `src/app/hooks/**`) + design-system gate (`scripts/ui-check.mjs`: token colours / type scale / z-index layers / reduced motion) + `tsc --noEmit` + layered dependency gate (`scripts/arch-check.mjs`, 9-layer matrix + hard rules, any violation fails, zero exemptions) |
| Regression | `pnpm test` / `pnpm test:coverage` / `pnpm plugin:check` | The 20 MB import stress probe is excluded from the default run (slow and load-sensitive); use `pnpm test:stress`. Plugin tests can also run alone via `pnpm plugin:check` |
| End-to-end | `pnpm test:e2e` | Playwright + local Edge, fourteen smoke flows: create project / record assumption / ruled-out list / export `.dcopilot` / rename & archive / record decision / data self-check / command palette / project package / review copy / review feedback / portfolio review / source extraction + plugin import & disable |

First-screen size gate: `pnpm size:check` (`scripts/size-check.mjs`, zero dependencies) reads the entry script, every `modulepreload`, the stylesheet and local `url(...)` references inside stylesheets / inline `<style>` blocks (including `@font-face` fonts) from `dist/index.html`, sums their `zlib.gzipSync` lengths (1 KB = 1024 bytes) and enforces a **260 KB budget (266240 bytes)**; it currently measures 257.5 KB across 22 assets and exits 1 when over budget (and tells you to run `pnpm build` when `dist/index.html` is missing). `<link rel="icon">` and classic first-paint scripts like `public/theme-init.js` each get a separate **4 KB** budget (currently `theme-init.js` 0.7 KB, `brand-icon.svg` 0.3 KB; the same file is never counted twice in the main table). Dependencies used only by lazy routes or click-triggered imports (`html-to-image`, `@dnd-kit/*`) must not enter first-screen chunks.

CI (`.github/workflows/ci.yml`) runs lint, `ui:check`, `arch:check`, typecheck, `test:coverage` (with the coverage thresholds), `plugin:check`, build, `size:check` and `security:check` on push / PR (`permissions: contents: read`); a workflow-level `concurrency` group keeps only the latest run per branch / PR (`cancel-in-progress: true`); the `e2e` job depends on `verify` and runs `pnpm test:e2e` on `windows-latest`, whose hosted runner ships Microsoft Edge (the Playwright `webServer` builds and previews the app itself), uploading `playwright-report/` and `test-results/` artifacts on failure. CI uses Node 22 with pnpm pinned to 12.6.0.

## Read-only CLI: dcopilot

The repo ships a read-only command-line companion, `dcopilot`, so `.dcopilot` backups can be consumed by scripts and CI: **it never writes to the file, never reads API keys, never uses the network and never runs in the background** — and there are no write commands such as `init` / `new` / `apply`. It shares the web app's zod schemas, migration chain and health computation (`src/services/backup/**`, `src/lib/ost-chain.ts`, `src/lib/discovery-health.ts`); validation exists once (`src/services/backup/import/validate.ts`), so the app and the CLI cannot disagree about what a valid file is.

```bash
pnpm install
pnpm build:cli                  # bundles a single-file CLI -> dist-cli/dcopilot.mjs (pnpm build does this too)
node dist-cli/dcopilot.mjs --help
# shortcut: pnpm cli inspect backup.dcopilot
# want the bare `dcopilot` command? pnpm link --global inside the repo (bin points at dist-cli/dcopilot.mjs)
```

| Command | What it does |
| --- | --- |
| `dcopilot inspect <file.dcopilot> [--json]` | Projects (with per-table row counts) / assumptions / experiments / decisions / health digest; readable text without `--json` |
| `dcopilot health <file.dcopilot> [--fail-under <metric>=<threshold> ...] [--project <id|name>] [--json]` | Discovery-health ratios; exits 1 when any `--fail-under` threshold is missed, ready for CI; `--project` scores that project only and applies the thresholds to it |
| `dcopilot diff <a.dcopilot> <b.dcopilot> [--json]` | Changes from a to b: decisions added / superseded, experiment conclusions and status, assumption and project status |
| `dcopilot --help` / `dcopilot --version` | Usage and version (version read from `package.json`) |

**Health metrics** (ratios in [0, 1]; an empty denominator is `n/a`; a threshold of 0 treats it as "no requirement" (pass), any positive threshold still fails; definitions are printed by `--help` and come from the same computation as the app's health summary):

- `assumptionsWithEvidence` — non-archived assumptions supported by at least one experiment that has a recorded outcome
- `experimentsWithThreshold` — experiments whose success criteria state a number
- `contestedOpportunities` — opportunities with two or more solutions competing under them
- `decisionsWithEvidence` — decisions linked to at least one experiment that has a recorded outcome

**`health --project <id|name>`**: computes the four health ratios for a single project and applies `--fail-under` to that project's metrics; both the text and the `--json` output contain only that project (the text gains a `Project: <id>  <name>` line, the JSON gains `project: { id, name }` and `projects` holds only that project). Matching tries the project **id** first, then an exact project **name**; no match or several projects sharing the name is a usage error (exit 2). Without `--project` the behaviour is unchanged (whole-file aggregate).

```bash
dcopilot health backup.dcopilot --project p1 --fail-under assumptionsWithEvidence=0.5
dcopilot health backup.dcopilot --project "Checkout flow" --json
```

**Exit codes**: `0` success; `1` health threshold missed; `2` usage error (unknown command or option, wrong number of files, malformed `--fail-under`, `--project` matching no project or several same-named projects); `3` file missing or unreadable, invalid JSON, not a `.dcopilot` file, failed validation (schema / duplicate ids / broken references), or a `formatVersion` newer than this build supports (refused loudly, never downgraded).

- `formatVersion` 1 and 2 are accepted: older files run through the same in-memory migration chain as the app before validation, and the file on disk is left untouched.
- Size cap matches the app (20 MB); anything larger is a validation failure (exit 3).
- CLI source lives in `cli/` (argument parsing and presentation only); `vite.cli.config.ts` reuses the existing Vite install, so no dependency was added, and the output is one self-contained `.mjs` with zod inlined.

## Plugins

Settings → Plugins (`/settings/plugins`) manages plugins: import, enable/disable, configure, export and uninstall. The complete authoring spec and field reference live in the [plugin authoring guide](./examples/plugins/AUTHORING.md).

- **What a `.dcplugin` is**: a declarative UTF-8 JSON plugin package (≤ 256 KB, manifest contract `dc-plugin/1`, `apiVersion: 1`). Declarative v1 plugins contribute five kinds of **pure data**: AI prompt templates, command-palette commands, report skeleton templates, read-only widgets and UI strings (with 8-language string references). No code execution, no network requests and no reading or writing project data; the host renders and executes them only through allow-lists (commands are limited to in-app navigation / three built-in actions / copying text; widgets are limited to 9 read-only aggregate queries and 9 presentational components).
- **Built-in plugins (Tier A, 5, enabled by default)**: shipped with the app; toggle and configure only (cannot be uninstalled or exported). `export-watermark` (export footer / watermark text), `evidence-coverage-widget` (evidence coverage widget), `writing-style-rules` (prepends terminology and style rules to AI instructions; no effect when unconfigured), `report-template-pack` (three report skeletons: decision review / experiment retro / one-pager), `evidence-first-prompts` (five prompt templates: red-team review / behavioural signal / cheapest sufficient evidence / evidence ledger / verbatim-quote summary). The Tier A runtime provides `ai:before-run` and `report:before-export` event hooks, automatic effect disposal, config-change replay and private key-value storage (≤ 8 KB per value, ≤ 256 KB per plugin).
- **Sample package**: `public/plugins/samples/ux-research-pack.dcplugin` (downloadable from the empty state on the Plugins page). Exports are canonical JSON without enable state, config or plugin KV; re-importing yields the same `integrity`.
- **Data boundary**: plugin install records, enable state / config and private KV are device-local state (three new IndexedDB tables `plugins` / `plugin_prefs` / `plugin_data`, database v6) and are **never exported or imported with `.dcopilot`**. "Clear project data" clears plugin KV only (installations and toggles stay); "Reset app" clears everything. Plugins change neither the CSP, older database versions nor the `.dcopilot` format.
- **Out of scope for v1**: no Tier C (untrusted arbitrary JS execution), no auto-update, no telemetry. Code-capable extensions ship only as bundled Tier A plugins (`src/plugins/bundled/`).
- **Note**: built-in plugin report skeletons and prompt templates currently ship Simplified Chinese and English strings only; other UI languages fall back along the fallback chain (5 plugins are enabled by default and can be disabled on the Plugins page).

## License & credits

The project's own source code, documentation and original assets are [MIT](./LICENSE) licensed (Copyright (c) 2026 MRMU29): free to use, modify and distribute, including commercially, provided the copyright and license notices are retained. The full declaration is in [NOTICE](./NOTICE).

**Third-party dependencies**: this repository vendors no third-party source code. Dependencies are installed from npm and remain under their own licenses. The static build bundles part of them into `dist`, so the build ships [`THIRD_PARTY_LICENSES.txt`](./public/THIRD_PARTY_LICENSES.txt) (served at `/THIRD_PARTY_LICENSES.txt`): the full list of 63 bundled packages, their SPDX identifiers and the applicable license texts, including the Dexie Apache-2.0 `NOTICE`, the three-part `marked` license and the BSD-3-Clause d3-ease copyright line. Every runtime dependency is permissive (MIT / ISC / Apache-2.0 / BSD-3-Clause / 0BSD / MIT AND ISC, plus DOMPurify's `MPL-2.0 OR Apache-2.0` dual license, of which this project selects the Apache-2.0 branch). **No GPL / AGPL / SSPL or non-commercial dependency is bundled.** Build-time-only MPL-2.0 (lightningcss) and CC-BY-4.0 (caniuse-lite data) never enter the build output.

**Brand asset**: `public/brand-icon.svg` is an original SVG drawn for this project with a transparent background (no AI-generated or third-party material), distributed under this repository's MIT license. Interface icons are inline SVG geometry drawn for this project, `screenshots/` contains captures of this app's own UI, and no web fonts are bundled.

**Credits**: upstream projects used via npm dependencies under their respective licenses (see `package.json`): React, Vite, Tailwind CSS, Dexie, React Router, dnd-kit, Recharts, Zod, marked, DOMPurify, html-to-image, Vitest and others.

**Design references**: the structure follows Teresa Torres' opportunity solution tree (OST) method.

---

[Report an issue](https://github.com/MRMU29/discovery-copilot-web/issues) · [Source](https://github.com/MRMU29/discovery-copilot-web) · [Live demo](https://discovery-copilot-web.pages.dev)

Discovery Copilot · Local-first. Your data stays yours.
