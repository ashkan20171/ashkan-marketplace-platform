# Ashkan Estate — Phase 23

## Advanced Business Intelligence & Financial Analytics

Added a production-oriented BI layer on top of Phase 22:

- Profit & Loss and monthly net-profit trend
- Cash-flow visibility: AR, AP, paid-out and operating expenses
- CAC and LTV indicators derived from available platform data
- Simple three-month revenue forecast using recent monthly average
- Revenue by subscription plan
- Agent revenue, won deals, lead counts and commissions
- Property revenue / won-deal ranking
- Operating expense registry
- Agent commission registry with status lifecycle
- Admin-only BI APIs and CSRF-protected write operations
- Responsive Persian RTL BI dashboard

## Production boundary

Forecasting is intentionally a transparent baseline, not an ML forecast. CAC is only meaningful when acquisition/marketing costs are recorded. AR/AP are based on the current invoice and payout model.

## Validation

Phase 23 static tests are included in `tests/bi23.test.mjs`. Full Vite/browser/PostgreSQL execution depends on the target environment and credentials.
