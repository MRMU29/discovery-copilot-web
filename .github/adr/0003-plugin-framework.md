# ADR 0003 — Plugin framework v1: declarative `.dcplugin` + bundled code plugins

- Status: accepted
- Date: 2026-12-22

## Context

The plugin-framework design study compared dsh, QQ-Agent and Hoshino. Running
arbitrary third-party JavaScript inside the app would break the local-first,
file-portable security model (session-only keys, strict CSP `script-src 'self'`,
no dynamic code) and would make plugin behavior impossible to audit.

## Decision

v1 ships a two-tier kernel:

- **Tier B — declarative `.dcplugin`**: a strict JSON (`dc-plugin/1`) package
  validated by `src/plugins/validate.ts` (zod strict schema + semantic lints,
  never throws). It can contribute prompt templates, palette commands, report
  skeletons, declarative panel widgets (fixed query allowlist, nine primitive
  components) and `$key` i18n entries. No JS, no HTML, no network, no DB access.
- **Tier A — bundled code plugins**: in-repo modules under `src/plugins/bundled`
  registered through a narrow host API (lifecycle hooks such as
  `ai:before-run` / `report:before-export` and config schemas). No external code
  loading in v1.

Templates, commands and report skeletons are consumed through services rather
than the plugin registry: services pass plain `PluginPromptTemplate` /
`PluginReportTemplateTemplate` values, so `ai`, `services` and `ui` never import
plugin internals. UI may import only `src/plugins/text.ts` (enforced by
`scripts/arch-check.mjs`).

## Consequences

- Plugin packages are data; installing one can never execute code.
- New contributions require a schema/version bump (`apiVersion`) instead of a
  new execution sandbox.
- Third-party Tier A code plugins would need a separate trust decision and are
  explicitly out of scope for v1.
