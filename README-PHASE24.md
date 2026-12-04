# Ashkan Estate — Phase 24

## AI-Powered Real Estate Intelligence

Added an explainable, provider-agnostic decision-support layer for:
- Lead scoring
- Comparable-property valuation
- Price anomaly detection
- Customer churn risk
- Admin natural-language analytics assistant

The current implementation uses deterministic local rules and PostgreSQL data. It does not claim to be a certified valuation model, fraud detector, credit model, or autonomous AI decision-maker.

### APIs
- GET `/api/admin/ai/overview`
- GET `/api/ai/property-valuation?propertyId=...`
- GET `/api/ai/assistant?q=...`

### Production boundary
An external LLM provider can be added later behind a provider abstraction. No provider secret is bundled in this release.
