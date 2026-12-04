# Ashkan Estate — Phase 22.0.0

## Financial Admin & Accounting Center

Phase 22 extends the Phase 21 payment/reconciliation layer with an admin-facing financial control center.

### Delivered

- Financial overview API with gross revenue, refunds, net revenue and transaction KPIs.
- Monthly revenue trend and subscription-plan revenue breakdown.
- Financial ledger explorer with account, direction, reference and transaction context.
- Admin invoice management/search.
- CSV export for billing transactions.
- Settlement/Payout tracking with lifecycle states:
  - pending
  - processing
  - paid
  - failed
  - cancelled
- Payout creation and status management protected by admin role + CSRF.
- Security events for payout creation/status changes.
- `/admin/financial` admin UI with Persian RTL presentation.
- Reconciliation action surfaced directly in the financial center.
- Responsive premium finance dashboard styling.

### Currency

Database billing amounts remain stored in their transaction currency. For the Persian UI, IRR values are displayed as Toman by dividing the stored IRR amount by 10. This presentation convention should remain centralized before introducing additional currencies/providers.

### Production boundary

Payout records are an internal financial workflow in this phase; they do not initiate an actual bank transfer. Real provider settlement/payout APIs require provider-specific credentials, permissions, webhook/event handling and operational controls.

The Stripe integration from Phase 21 remains the source for real payment confirmation when configured. The reconciliation endpoint continues to compare local transactions against Stripe Checkout Sessions.

### Validation

- Node server syntax check: passed.
- Phase 22 static tests: expected to run with `npm run test:finance`.
- Full Vite build/browser E2E is not claimed unless dependencies and browser binaries are available in the execution environment.
- PostgreSQL integration and real Stripe credentials are not assumed in the authoring environment.
