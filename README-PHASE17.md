# Ashkan Estate — Phase 17: Production Observability & Reliability

## Scope
This phase adds operational visibility and reliability primitives on top of Phase 16 without introducing a mandatory third-party monitoring provider.

## Delivered
- Structured JSON request/error logging with request IDs.
- `X-Request-ID` response header for tracing a request across proxy/API logs.
- In-memory API metrics: request count, error count, status distribution, average latency, slow requests, client-error count and process memory.
- `/api/health` now reports service version, uptime and database health and returns HTTP 503 when the database is unavailable.
- `/api/health/live` for process liveness.
- `/api/health/ready` for readiness/database checks.
- Admin-protected `/api/metrics` endpoint.
- Frontend React Error Boundary with a recovery screen.
- Browser-side error reporting to `/api/client-errors` with rate limiting.
- Production Docker and Compose health checks use readiness instead of a shallow process check.

## Operational model
The application intentionally keeps metrics in process memory for this phase. They reset when the API restarts. For multi-instance production deployments, export these metrics/logs to a centralized system such as OpenTelemetry/Prometheus/Grafana, Sentry, Datadog or the organization's existing observability stack.

## Validation
- Node syntax validation for server and frontend entrypoint.
- Static checks for health/readiness/metrics routes and Error Boundary wiring.
- ZIP integrity verified after packaging.
- Full Docker runtime and browser build are not claimed unless the required local services/dependencies are available.
