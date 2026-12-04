# Ashkan Estate — Phase 14: Testing & Quality Engineering

Phase 14 hardens the project with a layered automated quality strategy and fixes the dependency-installation mismatch introduced by the previous infrastructure phase.

## What was added

### 1. Unit / infrastructure tests
- `tests/quality.test.mjs`
- Verifies required production infrastructure files.
- Verifies CI and Dockerfiles use `npm install` because the repository does not currently contain a committed `package-lock.json`.
- Verifies the layered test scripts are present.

### 2. API integration tests
- `tests/integration.test.mjs`
- Runs the real Node API as a child process against PostgreSQL.
- Covers:
  - `/api/health`
  - registration
  - access token issuance
  - authenticated `/api/me`
  - refresh-token rotation
  - refresh-token replay rejection
  - logout / refresh-token revocation
- The suite automatically skips when `TEST_DATABASE_URL` / `DATABASE_URL` is not available, so local unit checks do not require PostgreSQL.

### 3. CI PostgreSQL service
GitHub Actions now starts PostgreSQL 17 for the validation job and runs the integration suite against a real database before the frontend build.

### 4. Layered npm scripts
- `npm test` — unit + integration
- `npm run test:unit` — infrastructure/quality tests
- `npm run test:integration` — API integration tests
- `npm run test:all` — complete test suite
- `npm run test:coverage` — Node's built-in coverage runner

### 5. Dependency installation correction
Phase 13 configured `npm ci`, but the project archive did not contain `package-lock.json`. `npm ci` therefore could not be a reliable CI/Docker command. Phase 14 changes CI and both Docker builds to `npm install` until a lockfile can be committed from a registry-connected development environment.

## Validation performed for this archive
- `npm run security:check` — passed.
- `npm run test:unit` — passed.
- `npm run test:integration` — skipped because no PostgreSQL test database is available in this build environment.
- Full Vite production build — not claimed here because npm dependencies are not installed and registry access timed out.
- Docker image builds — not claimed here because Docker is not installed in this environment.

## CI validation
The GitHub Actions workflow is configured to perform the missing PostgreSQL-backed integration validation and the production frontend build on every push/pull request to `main` or `master`.

## Next phase recommendation
Phase 15 can focus on frontend E2E and UX quality: Playwright-based browser tests, critical user journeys, accessibility checks, visual regression, mobile breakpoints, and release-gate reporting.
