# Ashkan Estate — Phase 21

## Real Payment Gateway & Financial Reconciliation

Phase 21 replaces the Phase 20-only demo payment path with a provider-aware payment architecture. The included production adapter is Stripe Checkout, while `mock` remains available for local development. Stripe Checkout Sessions are created server-side; payment fulfillment is driven by verified webhook events rather than trusting the browser redirect. Stripe documents Checkout Sessions as the recommended Checkout API for new web integrations, and its webhook guidance requires verification against the raw request body and a timestamped signature.

### Delivered
- Provider switch: `PAYMENT_PROVIDER=mock|stripe`.
- Server-side Stripe Checkout Session creation.
- Transaction idempotency using `Idempotency-Key` / `idempotencyKey`.
- Provider session/payment IDs stored on local transactions.
- Signed Stripe webhook endpoint: `POST /api/payments/stripe/webhook`.
- Webhook event deduplication via `payment_webhook_events`.
- Payment success/failure processing.
- Refund endpoint for admins: `POST /api/billing/transactions/:id/refund`.
- Stripe refund requests use provider idempotency keys.
- Immutable financial ledger entries for payments and refunds.
- Admin reconciliation run: `POST /api/admin/billing/reconcile`.
- Reconciliation history: `GET /api/admin/billing/reconciliation`.
- Billing UI redirects to a real provider Checkout URL when Stripe is enabled.
- Mock payment remains available only when Stripe is not enabled.

### Important production configuration
Set these secrets server-side only:
- `PAYMENT_PROVIDER=stripe`
- `STRIPE_SECRET_KEY=sk_...`
- `STRIPE_WEBHOOK_SECRET=whsec_...`
- `STRIPE_CURRENCY` to a Stripe-supported settlement currency appropriate for the merchant account.
- `PAYMENT_SUCCESS_URL` and `PAYMENT_CANCEL_URL` to HTTPS production URLs.

The current Phase 20 catalogue stores prices in IRR. Stripe Checkout does not mean that an IRR amount can automatically be treated as USD/EUR cents. Before enabling Stripe for real money, define a currency-specific pricing strategy or store provider price IDs/amounts. Do not copy the existing IRR integers directly into another currency.

### Security
Webhook fulfillment does not trust the browser return URL. The server verifies the Stripe signature over the raw body, applies a timestamp tolerance, and ignores duplicate event IDs. This follows Stripe's current webhook security guidance.

### Validation
- Node syntax checks passed for the server and Phase 21 test.
- Phase 21 static tests passed.
- Existing Phase 20 tests retained.
- A live Stripe transaction was not claimed because no merchant credentials are available in the authoring environment.
