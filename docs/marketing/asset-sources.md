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

- `WhatsApp Video 2026-12-01 at 02.32.14.mp4` (credit visible: Smartduke Studio). Used only to understand the interaction. No frames, code, words or palette were copied; the hero is original code (`apps/marketing/src/components/hero`).
- KurawaPricing excerpt (`Pasted text(8).txt` / pasted resource). The TSX was truncated and the CSS, helper and typings were missing. Only the described behaviour was reimplemented in original code (`apps/marketing/src/components/pricing`). Its `cdn.veloxthemes.com` images, class names, colours and copy were not used.
- Botpress pages: structure only (`reference-inventory-2026-12-01.md`).

## Photography (OpenAI image generation)

The owner supplied an API key on 2026-12-01 and asked for generated images. `scripts/generate-images.ts` ran with `OPENAI_IMAGE_MODEL=gpt-image-2`, `quality: high`, 1536×1024, WebP, cap eight per run, existing files skipped. First run: six people photos, replaced after the owner found them too "AI-looking". Second run (two capped calls): seven concept still lifes (`concept-*`: clay and paper objects in the brand palette, no text, no UI) and six documentary-style people photos. Nineteen images were generated in total; thirteen ship. The key was kept in a private file outside the repository and passed only through the environment; it is not in any committed file, log or build output. The key was pasted into a chat, so the owner should rotate it.

Each image was checked at full size and at its card crop: no readable text or logos, plausible hands and faces, settings that fit the use case. People shown are generated, not customers or staff. No product UI was generated. Third owner review (2026-12-01): the six people photos were removed; seven concept still lifes ship, and use cases are drawn as original vectors in code (`SolutionArt.tsx`) from the brand palette, Lucide icons and the integration marks already listed below.

## Product screenshots

The Studio's committed baselines show the pilot customer's name and a real person's name, so they are not reused. The shots project has an opt-in switch, `MARKETING_SAMPLE_NAMES=1`, that renames those in the rendered page just before the shot (off by default, so baselines are unaffected). Captured on 2026-12-01:

```bash
cd apps/studio
MARKETING_SAMPLE_NAMES=1 pnpm exec playwright test --project=shots -g "(canvas default|canvas agent|emulator trace|emulator rtl|connection-deliveries default|settings-models default|versions default)-light-1440$"
```

Then `sips -Z 1920 -s format jpeg -s formatOptions 82` into `apps/marketing/public/product/`. The evaluations screen's fixture is nearly empty, so it is not shown.

### Studio v2 screens (2026-12-11)

`vibe-create.jpg`, `knowledge-stages.jpg`, `test-run.jpg` and `build-graph.jpg` are the Studio's own screenshot baselines (`apps/studio/tests/__baselines__/agent-create-default-light-1440.png`, `knowledge-sources-light.png`, `agent-test-default-light-1440.png`, `agent-build-default-light-1440.png`), cropped to the screen's content so no workspace or person name shows, and saved as JPEG at quality 86. The fixtures use a fictional online store (`oasis.example`, `shop.example`) with generic order, shipping and returns questions; no training-company or course content (owner, 2026-12-11). No customer names, logos or numbers appear (owner, 2026-12-11).
