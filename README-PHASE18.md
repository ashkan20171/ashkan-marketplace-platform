# Ashkan Estate — Phase 18

## Advanced Security & Compliance

Phase 18 hardens authentication and adds a foundation for privacy/security operations.

### Delivered
- CSRF protection using a readable anti-CSRF cookie plus `X-CSRF-Token` header for state-changing authentication/security actions.
- Session management backed by PostgreSQL (`auth_sessions`). Sessions capture device label, user-agent, IP, creation time, last activity and revocation state.
- Refresh tokens are linked to sessions; revoking a session revokes its active refresh tokens.
- Active-session APIs: list sessions, revoke one session, revoke all other sessions.
- Security event ledger (`security_events`) for authentication and security actions, with request ID, IP, user-agent, severity and JSON metadata.
- Admin security-events endpoint.
- Optional TOTP-based 2FA without an external runtime package. Secrets are encrypted at rest with AES-256-GCM using a key derived from `ASHKAN_JWT_SECRET`.
- 2FA setup/enable/disable/status endpoints and login OTP support.
- CORS explicitly allows the CSRF and device headers used by the browser client.
- Frontend API wrapper obtains and sends CSRF tokens automatically for mutating API calls; multipart image upload does the same.
- Existing refresh-token rotation, lockout, password reset and email verification remain in place.

### Important production notes
- Use a long random `ASHKAN_JWT_SECRET` and keep it outside source control.
- Put the API behind HTTPS in production.
- TOTP enrollment should be paired with QR rendering and recovery codes in a future account-security UI.
- IP addresses and user-agents are security telemetry and should be covered by the project's privacy/retention policy.
- The current access token remains short-lived; revoking a session immediately blocks refresh but does not invalidate an already-issued access token before its normal expiry.

### Validation
- `node --check server/server.mjs` passed.
- Phase 18 static security tests are included in `npm run test:unit`.
- A full PostgreSQL integration run and browser build were not claimed in this environment because the required external runtime services/dependencies were unavailable.
