# Design review: p32-4-4, Agent settings (ADR-099 §2–3)

**Request:** Eyad, 2026-12-13: screens for config vars and secrets per environment, with secret values write-only, and for export and import with validation and a preview.

**API (tests first):**
- `agent-secrets.test.ts`: 5 of 6 failed before the fix. It covers:
  - declarations come from the spec's `SecretRef`s;
  - values are write-only;
  - builders are refused;
  - a value whose tool was removed is still listed and can be removed;
  - the audit entry carries no value;
  - another workspace gets 404.
- `agent-portable.test.ts`: 3 of 5 failed before the fix. It covers:
  - the export is the spec, with no secret values in it;
  - an import into another workspace drops the table tool and reports it;
  - a bad file is a field error;
  - a model above the plan is refused the way a save is;
  - another workspace cannot export (404).
- Contracts: `agentSecrets` and `importableAgentSpec`, unit-tested with Arabic.

**Shots:** `tests/features-shots.spec.ts`, 36 images:
- `agent-settings`: default, empty, loading, error and rtl;
- `agent-settings-secret`: the set dialog, default and rtl;
- `agent-settings-import`: a file chosen, with its preview and the dropped items, default and rtl.

The agent pages' baselines were refreshed for the new rail row.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 11 | Layout | fail | The Export and Import cards were stacked at full width, leaving half of each card empty. They now sit side by side in the shared `WidgetGrid`. |
| 15 | RTL / copy | fail | The browser's own file input read "Choose File No file chosen" in English, in both locales. It is now a "Choose a file" button with the chosen name beside it. The input stays for keyboard and screen reader users. |

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | pass | The accent is used only on Publish, Save, Import and the active rail row. |
| 2 | Decoration | pass | None. The dialog scrim is the shared one. |
| 3 | Status colours | pass | Set (green), Not set (neutral) and No longer used (amber) are each a status. |
| 4 | Dark | pass | The card, table and badges keep their levels in dark. |
| 5 | Weights | pass | Secret names use the mono face. There are no all-caps labels: the names are the builder's own identifiers. |
| 6 | Sentence case | pass | "Set value", "Download export", "Import as a new agent". |
| 7 | Truncation | pass | Long tool lists wrap. The file name truncates. |
| 8 | Radii | pass | Only shared components are used. |
| 9 | Shadows | pass | Only the dialog floats. |
| 10 | Grid | pass | Cards use the 20 px rhythm (`gap-7`, ADR-097). The help text is inset by the card's padding. |
| 11 | Cards vs list | pass | Secrets are a table. Export and import are two actions, so two cards. |
| 12 | Icons | pass | Phosphor `Key`, `DownloadSimple`, `UploadSimple` and `SlidersHorizontal`. |
| 13 | One-second read | pass | Each environment's state is a badge, with its one action beside it. |
| 14 | Empty space | pass | The empty state says where secrets come from (a tool that names one in Build). |
| 15 | RTL | pass | `agent-settings-import/rtl-light-1440`: the cards, table and banners are mirrored. Secret names and tool names stay `dir="ltr"`. |
| 16 | Copy and errors | pass | The bad-file message says what to do: export again. Removing a value says what will fail. ProblemBanner shows server errors. |
| 17 | States | pass | Empty, loading, error, read-only (non-admins get a sentence instead of buttons), dialog and preview are all shot or covered. |
| 18 | Focus | pass | The password field shows the focus ring in `agent-settings-secret`. |
| 19 | Weakest element | pass | The rail label "Agent settings" is English, like its sibling rows (the rail is not translated yet). That is a cross-screen follow-up, not part of this page. |

## Seven gates

## Agent settings
- Scope: agent secrets per environment, export, import, and the Agent settings rail row.
- What was changed:
  - API: `config-vars.ts` declares agent keys from the spec, and `portable.ts` exports and imports agents. Its import reuses `assertSpecInPlan` and `assertWithinPlan`, exported from `agents.ts`.
  - Studio:
    - `AgentSettings.tsx`;
    - `settings-api.ts`;
    - `settings-model.ts`, with tests;
    - `i18n/messages/agent-settings.ts`.
- Dead code removed: none needed.
- Shared code/components improved:
  - the drop rule lives in `@wakeel/contracts`, so the preview and the server never disagree;
  - the plan gates are shared by create, save and import.
- Functional fixes:
  - setting a secret for an agent was impossible (`not_declared` for every key, because agents have no manifest);
  - the export wrote the leftover workflow instead of the agent.
- Security checks:
  - secret writes need `secret.write`, enforced server-side;
  - values are never returned, logged or audited;
  - the value lives only in dialog state;
  - export needs `bot.read` and import needs `bot.create`;
  - imports pass the plan's agent and model gates;
  - file size is capped at 2 MB before parsing;
  - the file is parsed with zod, never evaluated.
- Performance checks:
  - one query for the secrets;
  - export and import run on demand;
  - the route is lazy and preloaded;
  - no dependency was added.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | Write-only secrets per environment, unused keys shown for cleanup, an import preview that names what is left behind, a read-only mode for non-admins. |
| Best Practices | 9 | Tests first on both APIs. One parse and drop rule shared by client and server. Mutations invalidate the right keys. |
| Performance | 9 | The page adds no client libraries. The export download is built from the parsed JSON in memory. |
| Security | 9 | Server RBAC (`secret.write`, `bot.create`). Two-tenant tests. Canary values never appear in responses or audit. Imports go through the plan gates. |
| DRY | 9 | `agentSecrets` serves the API declarations and the "Used by" column. The plan gates are not duplicated. |
| Clean Code | 9 | Screen, hooks and model are in separate files. Comments say why (autosave flush before export, the value kept only in the dialog). |
| Shareable / Shared | 9 | Card, WidgetGrid, Table, Dialog, PasswordInput and Banner are all from `@wakeel/ui`. |

Verdict: PASS.

**Doc correction:** the ADR-099 rail row "Settings" is labelled **Agent settings**, so it does not read the same as the workspace's Settings row below it.
