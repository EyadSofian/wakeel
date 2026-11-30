# TEI and the model are pinned separately; the model id is deployment configuration from the registry.
# MAX_CONCURRENT_REQUESTS is TEI's default (512). At 64, a rerank of 30 passages held 30 permits, so a
# third search at the same moment was refused ("no permits available") instead of queued, and the
# search failed or waited on retries (30 Nov, production logs). Queued work still runs on the same CPU.
FROM ghcr.io/huggingface/text-embeddings-inference@sha256:8419f533857b503ebf6ec292a95d4f1cf9c0464ac8b8abeef39518cf110e5726
ENV PORT=8080 HOSTNAME=0.0.0.0 DTYPE=float32 MAX_CLIENT_BATCH_SIZE=30 MAX_CONCURRENT_REQUESTS=512 MAX_BATCH_TOKENS=8192 TOKENIZATION_WORKERS=2 DISABLE_SPANS=true
# Upstream logs its Args structure at info, including API_KEY; never enable info/debug on this image.
ENV LOG_LEVEL=error
