# Ashkan Estate — Phase 19

## Privacy, GDPR & Account Security Center

Phase 19 builds a user-facing security and privacy workspace on top of Phase 18.

### Delivered
- `/security` protected Security & Privacy Center.
- Active session list with device, user-agent, IP, last-seen timestamp and current-session marker.
- Revoke individual sessions and revoke all other sessions.
- Privacy consent controls for product updates, analytics and marketing.
- JSON data export endpoint with core account, listings, favorites, saved searches, activity, sessions, consent and notification data.
- Export audit record in `data_export_requests` and security event logging.
- Account deletion workflow protected by CSRF, authentication and current password confirmation.
- Cascading deletion follows the existing PostgreSQL foreign-key policies; audit/security records linked with `SET NULL` remain where the schema supports retention.
- Responsive Security Center UI and dashboard navigation.

### APIs
- `GET /api/auth/privacy`
- `PUT /api/auth/privacy/consents`
- `GET /api/auth/privacy/export`
- `DELETE /api/auth/account`

### Data model
- `privacy_consents`
- `data_export_requests`

### Security notes
- Privacy mutations require the existing CSRF token and authenticated session.
- Data export is authenticated and is emitted as a downloadable JSON document.
- Account deletion requires the current password and invalidates the refresh cookie after deletion.
- This phase establishes GDPR-oriented technical foundations; legal compliance still requires jurisdiction-specific policy, retention schedules, lawful-basis documentation, processor agreements, and operational procedures.

### Validation
- Phase 19 static tests: 4/4 expected to pass in a Node environment.
- Server syntax check passes with Node.js.
- Full browser build/E2E and PostgreSQL integration require the project's normal dependency/database environment and are not claimed here unless executed.
