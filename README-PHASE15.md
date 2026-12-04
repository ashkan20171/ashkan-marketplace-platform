# Ashkan Estate — Phase 15: Frontend E2E & UX Quality

## Scope
This phase introduces browser-level regression testing with Playwright and repairs missing shared frontend primitives that prevented the Phase 14 archive from being a complete runnable React surface.

## Delivered
- Playwright configuration for Chromium.
- Public navigation E2E coverage.
- Advanced-search interaction coverage.
- Calculator rendering coverage.
- Registration -> protected dashboard E2E coverage.
- Protected-route redirect coverage.
- Stable `data-testid` hooks on authentication controls.
- Added missing reusable frontend primitives: `PageHero`, `Simple`, `Login`, `History`, and `Calculator`.
- Added layered `test:e2e` and `test:quality` scripts.
- CI installs Playwright Chromium and executes browser tests after API/database integration tests.
- CI keeps HTML Playwright reports and traces/screenshots on failure.

## Important validation note
The environment used to assemble this archive does not have npm registry access and does not have Playwright browsers installed. Therefore browser E2E tests were not claimed as executed locally. CI is configured to install dependencies and Chromium before running them.
