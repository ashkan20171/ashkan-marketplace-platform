# Ashkan Estate — Phase 28

## AI Agents & Autonomous Real Estate Copilot

Permissioned Copilot for agents/admins with explicit tool selection, plan/execute modes, audited runs, CRM analysis, property recommendations, message drafting and task creation.

### Tools
- get_lead
- recommend_properties
- summarize_crm
- analyze_deal
- create_task (mutation; confirmation required in plan mode)
- draft_message (draft only; never auto-sends)

### Security
- Agent/admin role required.
- CSRF required for mutating endpoints.
- Tool permissions are server-side.
- Customer messages are never auto-sent.
- Mutations are only considered complete after a server-created record is returned.
- Runs are audited.

### Endpoints
- GET /api/admin/ai/copilot/overview
- POST /api/ai/copilot
- POST /api/ai/copilot/task
