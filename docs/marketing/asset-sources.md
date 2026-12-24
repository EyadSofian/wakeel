# Asset sources

Every file under `apps/marketing/public/` is listed here with its source and licence. A unit test (`apps/marketing/src/content/registry.test.ts`) fails if a file is not listed.

| File | Source | Licence / permission | Notes |
|---|---|---|---|
| `brand/wakeelk-logo.png` | Copy of `apps/studio/public/brand/wakeelk-logo.png` (approved artwork, ADR-054) | Owner's brand | Unchanged bytes |
| `brand/wakeelk-mark.png` | Copy of `apps/studio/public/brand/wakeelk-mark.png` | Owner's brand | Cropped display copy from ADR-054; unchanged |
| `brand/wakeelk-favicon.png` | Copy of `apps/studio/public/brand/wakeelk-favicon.png` | Owner's brand | Unchanged |
| `product/*.jpg` | Screenshots of the real Studio from its own screenshot harness and mock API, with the workspace and people renamed to synthetic ones | Own work | See "Product screenshots" below |
| `logos/*.svg` | Brand marks, one per integration; source, URL and licence per file in `apps/marketing/src/content/logos.json` | See "Third-party logos" | Sanitised: no scripts, event handlers or external references (unit-tested) |
| `photos/concept-*.webp` | Concept still lifes generated with OpenAI `gpt-image-2` from `apps/marketing/scripts/image-prompts.json` | Generated for Wakeelk; see "Photography" | Reviewed by eye; no people, no text |

## Fonts

The brand fonts from `packages/ui` (ADR-065 on `main`: Plus Jakarta Sans for Latin, IBM Plex Sans Arabic, IBM Plex Mono), through `@fontsource` (SIL OFL 1.1). The hero phrases also load the 700 weight of Plus Jakarta Sans (Latin) and IBM Plex Sans Arabic (Arabic). No other fonts.

## Third-party logos

Added on the owner's instruction (2026-12-01) to show each platform's original logo. 66 marks, retrieved 2026-12-01:

| Source | Licence of the collection | Used for |
|---|---|---|
| Simple Icons 16.39.0 (npm `simple-icons`) | CC0-1.0 for the SVG data | Most channels, CRMs, stores and productivity tools, coloured with each brand's official hex from Simple Icons' data |
| LobeHub Icons 1.107.0 (npm `@lobehub/icons-static-svg`) | MIT | Model providers (OpenAI, Anthropic, Gemini, Mistral, DeepSeek, xAI, Meta, Cohere, Groq, OpenRouter, Perplexity, Azure, Together, Hugging Face, Ollama) and Microsoft Dynamics |
| svgl (github.com/pheralb/svgl) | MIT | Slack, Microsoft Teams, Salesforce, Excel, SharePoint, Attio, Front, Twilio |
| respond.io official asset (assets.respond.io) | Official site asset | respond.io |

The collection licences cover the files, not the trademarks. Each mark belongs to its owner and is used only to identify the product in the integrations listing, at its own colours and proportions; the footer and directory say that listing implies no partnership. Before public launch, check the brand guidelines of the vendors with strict rules (Meta/WhatsApp, Google, OpenAI, Anthropic, Microsoft, Salesforce) and record the guideline URL here. Entries without a verified mark (for example Freshdesk, Gorgias, Zid, Pipedrive) show a monogram.

## Reference material not used as assets

- `WhatsApp Video 2026-12-01 at 02.32.14.mp4` (credit visible: Smartduke Studio). Used only to understand the interaction. No frames, code, words or palette were copied; the hero is original code (replaced on 2026-12-24 by `apps/marketing/src/components/home/hero`).
- KurawaPricing excerpt (`Pasted text(8).txt` / pasted resource). The TSX was truncated and the CSS, helper and typings were missing. Only the described behaviour was reimplemented in original code (`apps/marketing/src/components/pricing`). Its `cdn.veloxthemes.com` images, class names, colours and copy were not used.
- Botpress pages: structure only (`reference-inventory-2026-12-01.md`).

## Photography (OpenAI image generation)

The owner supplied an API key on 2026-12-01 and asked for generated images. `scripts/generate-images.ts` ran with `OPENAI_IMAGE_MODEL=gpt-image-2`, `quality: high`, 1536×1024, WebP, cap eight per run, existing files skipped. First run: six people photos, replaced after the owner found them too "AI-looking". Second run (two capped calls): seven concept still lifes (`concept-*`: clay and paper objects in the brand palette, no text, no UI) and six documentary-style people photos. Nineteen images were generated in total; thirteen ship. The key was kept in a private file outside the repository and passed only through the environment; it is not in any committed file, log or build output. The key was pasted into a chat, so the owner should rotate it.

Each image was checked at full size and at its card crop: no readable text or logos, plausible hands and faces, settings that fit the use case. People shown are generated, not customers or staff. No product UI was generated. Third owner review (2026-12-01): the six people photos were removed; seven concept still lifes ship, and use cases are drawn as original vectors in code (`SolutionArt.tsx`) from the brand palette, Lucide icons and the integration marks already listed below.

## Product screenshots

Every product image is a crop of one of the Studio's own screenshot baselines (`apps/studio/tests/__baselines__/`), rendered by its screenshot harness against the mock API. The fixtures use a fictional online store (Oasis Store, `oasis.example`, `shop.example`, `helpdesk.example.com`) with generic order, shipping and returns questions; no customer, training-company or course content, and no real person (owner, 2026-12-11). Crops remove the sidebar, so the workspace switcher and the signed-in person are not shown. Saved as JPEG at quality 86.

| File | Baseline | Crop (x, y, w, h at 1440 × 900) |
|---|---|---|
| `build-graph.jpg` | `agent-build-default-light-1440.png` (PR #242, ADR-086 Build) | 248, 0, 1192, 900 |
| `tool-approval.jpg` | `agent-build-tool-default-light-1440.png` (PR #242) | 248, 0, 1192, 900 |
| `deliveries.jpg` | `connection-deliveries-default-light-1440.png` (PR #242) | 248, 0, 1192, 660 |

The home page's own screens (2026-12-24) are not cut from baselines, because those mix Arabic and English sample data. `apps/studio/tests/marketing-shots.spec.ts` renders the same screens with the same mock API and puts the sample data into one language, so each edition of the site shows only its own. They are WebP, 1660 px wide.

| File (`-en`, `-ar`) | Screen | Crop (x, y, w, h at 1440 × 900; mirrored for Arabic) |
|---|---|---|
| `inbox-*.webp` | Inbox, one conversation open | 232, 0, 1208, 812 |
| `deals-*.webp` | Deals board | 232, 0, 1208, 812 |
| `webchat-*.webp` | Web chat, identity and preview | 242, 56, 1190, 800 |
| `create-*.webp` | New agent | 334, 72, 1000, 700 |
| `learn-*.webp` | Agent being built | 242, 8, 1190, 700 |
| `test-*.webp` | Test chat with its run | 78, 64, 1362, 800 |

No asset, text or code from ClickUp is used. Its landing page was a reference for the order of sections and the kind of motion only (owner, 2026-12-24).

Not used: the Runs baseline (its fixture includes a training-course question), the Add component dialog (its backdrop is blurred, which the site does not show), the RTL Build baseline (the agent screens are not translated yet), and every `canvas-*` baseline, which shows the card canvas removed by ADR-079. The canvas-era files (`canvas.jpg`, `agent.jpg`, `trace.jpg`, `models.jpg`, `rtl.jpg`, `versions.jpg`) were deleted on 2026-12-12; `models.jpg` also showed workspace model keys, which customers no longer add.

## Home page film, rope and feature wall (2026-12-24)

The owner's own screen recording of clickup.com's landing was used to understand the interaction and the camera. No frames, code, words, icons or illustrations were taken from it. The film (`home/film`), the rope (`home/tangle`) and the wall (`home/everything`) are original code, drawn from page elements, a canvas, Lucide icons and the channel logos already listed here. The knots' paths were generated by our own search script.
