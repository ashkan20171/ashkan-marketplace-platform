# Ashkan Estate — Phase 27

## Real AI Embeddings & Semantic Intelligence

- Embedding provider abstraction with local fallback and OpenAI-compatible HTTP provider.
- Batch embedding jobs with asynchronous in-process worker and persistent job status.
- Embedding versioning and source hashes for incremental re-indexing.
- Hybrid semantic search combining pgvector cosine similarity with PostgreSQL full-text ranking.
- Personalized semantic search using the user's favorite-property context.
- Provider/model/version metadata and AI audit logging.
- Production-safe boundary: external provider credentials remain environment variables; local fallback remains deterministic.

## Production boundary

The included background worker is intentionally lightweight and process-local. For multi-instance production deployments, move jobs to a durable queue/worker system and use database migrations. A real embedding provider should be selected with a model whose output dimension matches `AI_EMBEDDING_DIMENSIONS`.
