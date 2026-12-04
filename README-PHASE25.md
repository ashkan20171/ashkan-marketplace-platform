# Ashkan Estate — Phase 25

## AI/ML Production Platform

Phase 25 upgrades the Phase 24 explainable AI layer into a provider-agnostic AI platform foundation.

### Delivered
- AI provider abstraction with local mode and generic HTTP provider adapter
- Model Registry
- Versioned Prompt Registry
- AI Audit Logs with input hashes instead of raw prompt storage
- Semantic property search using deterministic local vectorization + cosine similarity
- AI evaluation endpoint for controlled test cases
- Admin AI Platform dashboard
- Environment configuration for external AI provider

### Production boundary
The generic HTTP provider is intentionally provider-neutral. No real API key is bundled. Set `AI_PROVIDER`, `AI_PROVIDER_URL`, `AI_PROVIDER_KEY`, and `AI_MODEL` only in deployment secrets.

Semantic search in this phase is a deterministic local vector baseline; it is not presented as a trained embedding model. A pgvector/managed vector store can be introduced later without changing the frontend contract.

### Validation
- Node syntax check
- Phase 18–24 regression tests
- Phase 25 platform tests
- ZIP integrity

Full Vite build, real PostgreSQL integration, external AI provider calls, and browser E2E are not claimed unless executed in the target environment.
