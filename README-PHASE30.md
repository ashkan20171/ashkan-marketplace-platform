# Ashkan Estate — Phase 30

## Event-Driven AI Automation, Scheduler & Human Approval

Phase 30 extends the Phase 29 workflow engine with event triggers, scheduled workflows, approval gates, and a development event simulator.

### Delivered

- Event-triggered workflows:
  - `lead_created`
  - `lead_updated`
  - `deal_updated`
- Scheduled workflows using a small UTC cron-compatible subset:
  - `*`
  - exact values
  - `*/N`
- PostgreSQL advisory lock to avoid duplicate scheduler execution across API instances.
- Human approval records for mutating workflow steps.
- Approval decision API.
- Workflow event ledger.
- Workflow run approval status.
- Workflow UI with trigger and schedule configuration.
- Event simulator for development/testing.
- FinanceCenter JSX nesting regression fix from v28/v29.

### New APIs

- `POST /api/admin/ai/events`
- `GET /api/admin/ai/approvals`
- `POST /api/admin/ai/approvals/:id/decision`
- Existing workflow APIs now support `schedule` and event payloads.

### Database

New tables:

- `ai_workflow_events`
- `ai_workflow_approvals`

Existing workflow tables gain:

- `ai_workflows.schedule`
- `ai_workflow_runs.approval_status`

### Important production boundary

The scheduler uses a deliberately small cron subset and runs every minute. It is not a replacement for a dedicated distributed job queue. For larger deployments, Phase 31 can move execution into a durable queue/worker architecture with retry, dead-letter handling, leases, and stronger distributed scheduling.

### Validation

- `node --check server/server.mjs` passed.
- Phase 30 tests: 3/3 passed.
- Full regression suite: 60/60 tests passed.
- ZIP integrity verified.
- Full Vite build was not executed in the authoring environment because dependencies/browser tooling were not installed and an attempted package installation timed out.
