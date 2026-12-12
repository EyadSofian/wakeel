-- 0030 Contextual chunk headers (ADR-087 §1, build-plan 8.18). Runs as app_migrator.
--
-- When a knowledge base opts in, a model writes one sentence per chunk saying what it is about within
-- its document. It is prepended to the embedded and lexical text and shown in the chunk inspector.
-- Null when the knowledge base does not use headers. kb_chunks keeps its RLS and policy unchanged.

alter table kb_chunks
  add column context text check (context is null or length(context) between 1 and 1000);
