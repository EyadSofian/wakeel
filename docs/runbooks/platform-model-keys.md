# Runbook — platform model keys (ADR-088)

Customers never enter a model API key. Wakeelk's own keys live in the **api** and **worker** services' environment. Both services read them at boot.

## Variables (set on both `api` and `worker`)

| Variable | Needed for | Without it |
|---|---|---|
| `PLATFORM_OPENAI_API_KEY` | GPT models, and `text-embedding-3-large` (every knowledge base) | GPT models show "Not available right now", and websites and files cannot be read |
| `PLATFORM_ANTHROPIC_API_KEY` | Claude models | Claude models show "Not available right now" |
| `PLATFORM_GOOGLE_API_KEY` | Gemini models, when the registry lists them | nothing today |
| `PLATFORM_COHERE_API_KEY` | A Cohere reranker, when the registry lists one | nothing today |
| `PLATFORM_TEI_BASE_URL` | The platform reranker (`bge-reranker-v2-m3`) | searches use the fused hybrid order without reranking |
| `PLATFORM_TEI_API_KEY` | Bearer token for that reranker, if it needs one | — |

Each key is marked secret in `packages/config`: config errors and dumps never print it, and no route, trace or usage event contains it. A `<NAME>_FILE` variable pointing at a mounted secret file also works.

## Deploy order

1. Apply migrations through `0030_plan_model_tiers.sql` (0029 is the knowledge layer's), which gives the three catalogue plans their model tier.
2. Set the variables above on **api** and **worker**, then deploy both.
3. Check: Settings → Models lists the models with "Included" for the workspace's plan. Creating an agent no longer asks for a key.

## Rotating a key

Replace the variable and redeploy api and worker. Calls in flight finish on the old key. Nothing is stored in the database.

## Cost

Every model call writes a `usage_events` row with `cost_micro_usd` and `detail.keySource = "platform"`. The monthly provider cost per workspace is:

```sql
select workspace_id, date_trunc('month', at) as month, sum(cost_micro_usd) / 1e6 as usd
from usage_events
where detail->>'keySource' = 'platform'
group by 1, 2 order by 2 desc, 3 desc;
```
