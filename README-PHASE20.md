# Ashkan Estate — Phase 20: Payments, Subscriptions & Monetization

## Scope
Added the monetization foundation for agent/user accounts while preserving Phases 1–19.

## Delivered
- PostgreSQL billing schema for plans, subscriptions, transactions, featured listings, and invoices.
- Starter / Professional / Business subscription plans.
- Authenticated billing overview API.
- Subscription checkout flow.
- Featured-listing checkout flow.
- Demo payment settlement endpoint for development/testing only.
- Invoice number generation and transaction audit/security event.
- Automatic subscription status transition when a new subscription is paid.
- Featured listing activation after successful demo settlement.
- `/billing` protected frontend route.
- Persian RTL billing dashboard with plan cards, active featured listings, transaction history, and property promotion controls.
- Reused the existing CSRF/auth/session infrastructure.
- Added Phase 20 static quality tests.

## Production boundary
The checkout provider is deliberately `mock` in this phase. No real money is processed. A real provider must be integrated server-side with signed webhooks, idempotency keys, payment verification, refund handling, reconciliation, and provider-specific security before production use.

## Validation
- `node --check server/server.mjs` passed.
- Phase 18/19/20 static tests: 15/15 passed.
- Full Vite production build was not executed because `node_modules` is not present in the authoring environment.
- PostgreSQL integration and real payment-provider tests were not claimed.
