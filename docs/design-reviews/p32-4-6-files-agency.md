# Design review: p32-4-6, file download and agency client access (ADR-099 §7)

**Request:** Eyad, 2026-12-13, the "small gaps" of the coverage table: download files where they are listed, show agency detail, and revoke a member's access.

**Scope, against the coverage table:**
- **Files: download.** A knowledge base's file source now names its file (`fileId` on `KnowledgeSourceSummary`). Its card has a Download action that asks `GET /files/:id/download` for a presigned link, with the original name as the attachment.
- **Revoke a member's client access.** Agency → Team shows each client a person can open as a chip, with their role and a remove button (`clients.manage` only). A confirm dialog says what stays.
- **Agency detail** (`GET /agencies/:id`) returns the same summary as the list the screen already loads. There is nothing new to show, so no second request was added.
- **Emulator replay and run-from** stay hidden (ADR-099 §4).

**API (tests first):** `knowledge.test.ts` asserts that a file source lists its `fileId`, that its download answers a presigned GET, and that a crawl source lists `fileId: null`. Both tests failed before the change; 18/18 pass with `files.test.ts`. Revoking was already covered by `agencies.test.ts` (grant → open, revoke → refused).

**Shots:** 20:
- `knowledge-file-download`: default and rtl;
- `agency-team-access`: default and rtl;
- `agency-revoke-access`.

**Mock fix found on the way:** the shared mock answered every path ending in `/members` with the workspace's members, so the agency's Team tab had never rendered in a shot (it showed "Something went wrong"). The mock now matches the workspace path exactly.

## Pass 1

| # | Check | Result | Evidence |
|---|---|---|---|
| 17 | States | fail | The Team tab showed an error in shots: the mock bug above. It is fixed, and the tab now renders its table. |
| 13 | Clarity | fail | A person's clients were one comma-joined line, with no way to act on one client. Each client is now a chip with its role and its own remove button. |

## Pass 2

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent | pass | Nothing new uses the accent. |
| 2 | Decoration | pass | None. |
| 3 | Status colours | pass | "Remove access" is the danger button, and only in the dialog. |
| 4 | Dark | pass | The chips use `bg-subtle` and a hairline border in both themes. |
| 5 | Weights | pass | Regular weight. The role is tertiary text inside the chip. |
| 6 | Sentence case | pass | "Remove access to a client", "Download {file}". |
| 7 | Truncation | pass | The chips wrap in the cell. |
| 8 | Radii | pass | Chips are fully rounded, like the existing segment pills. |
| 9 | Shadows | pass | None. |
| 10 | Grid | pass | Chip padding comes from spacing tokens (`py-1 ps-3 pe-2`). |
| 11 | Cards vs list | pass | The Team stays a table, and the chips are a list inside a cell. |
| 12 | Icons | pass | Phosphor `DownloadSimple` and `X`, the same size as the card's other icon actions. |
| 13 | One-second read | pass | Download appears only on file sources, next to Sync and Remove. |
| 14 | Empty space | pass | No new layout. |
| 15 | RTL | pass | `knowledge-file-download/rtl`: the actions are mirrored, and the Arabic file name is isolated (`bdi`). |
| 16 | Copy | pass | The dialog says what stays: they remain on the team, and access can be given again. |
| 17 | States | pass | Download errors show in the Sources ProblemBanner. Revoke errors show in the dialog. |
| 18 | Focus | pass | Every new control is a native button with an accessible name. |
| 19 | Weakest element | pass | The Knowledge cards' own copy is English in the Arabic interface ("of 1 document ready 1"). That predates this task and is a translation follow-up for the Knowledge screen. |

## Seven gates

## File download and agency client access
- Scope: the Knowledge source card, and the Agency Team tab.
- What was changed:
  - `KnowledgeSourceSummary.fileId`, filled by the API for file sources;
  - `downloadFile` in `api/knowledge.ts`;
  - SourceCard's `onDownload`;
  - client chips and `RevokeAccess` in `AgencyScreen.tsx`.
- Dead code removed: none needed.
- Shared code/components improved: the shared `mock-api.ts` route matching (exact workspace path).
- Functional fixes: the Team tab can now be reviewed in shots.
- Security checks:
  - the download needs `bot.read`, is scoped by `withWorkspace`, and returns a short-lived presigned link (no bytes pass through the API);
  - revoking needs `clients.manage`, enforced server-side, and the button is hidden without it.
- Performance checks: no new queries on load; the download link is fetched on click.

| Metric | Score /10 | Evidence |
|---|---:|---|
| Enterprise Quality | 9 | A per-client revoke with a confirm, and a download where the file is listed. |
| Best Practices | 9 | Tests first for the API field. The download is a presigned link, not a proxy. |
| Performance | 9 | On demand only. |
| Security | 9 | Server-side permissions are unchanged and enforced. A presigned GET with the original name. |
| DRY | 9 | Reuses IconAction, Dialog, Button and the agency query keys. |
| Clean Code | 9 | Small, local changes, with comments that say why. |
| Shareable / Shared | 9 | The `onDownload` slot on SourceCard can serve other file kinds later. |

Verdict: PASS.
