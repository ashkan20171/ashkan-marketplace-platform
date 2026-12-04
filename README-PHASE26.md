# Ashkan Estate — Phase 26

## Vector Database & RAG Intelligence

- PostgreSQL + pgvector
- 64-dimensional embedding storage
- HNSW cosine index
- Property embedding/re-index pipeline
- Semantic vector retrieval
- Source-grounded RAG assistant with citations
- AI audit logging for RAG operations
- Admin re-index/status controls
- Provider fallback remains available; local deterministic embeddings are explicitly a fallback, not a trained embedding model.

## Production boundary

The Docker PostgreSQL image uses `pgvector/pgvector:pg17`. A real production deployment should run database migrations rather than replaying the complete schema and should use a production-grade embedding model/provider when semantic quality matters.
