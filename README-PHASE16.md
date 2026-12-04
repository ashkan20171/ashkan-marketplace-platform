# Ashkan Estate — Phase 16: Accessibility, Performance & SEO Engineering

## Scope
This phase hardens the frontend for search discovery, accessibility, responsive behavior and measurable asset-size performance budgets while preserving the Phase 15 Playwright setup.

## Delivered
- Route-aware document titles and meta descriptions.
- Canonical URLs and Open Graph/Twitter metadata.
- Schema.org `RealEstateAgent` JSON-LD with a search action.
- `robots.txt` with protected application areas excluded.
- Static `sitemap.xml` for public routes.
- Web App Manifest for installability metadata.
- Hero image preload and high-priority detail image handling.
- Lazy/deferred decoding for non-critical property, gallery and article images.
- Image aspect-ratio/containment rules to reduce layout shift.
- Keyboard-visible focus states and minimum touch target sizing.
- `prefers-reduced-motion` support.
- Performance budget checker for JS/CSS output.
- CI performance gate after production build.

## Validation
- Node syntax checks for the application and performance script.
- Static JSON/manifest/XML validation.
- Performance checker is wired into CI after `npm run build`.
- Full production build/Lighthouse measurements are not claimed locally unless the npm dependencies and browser/build environment are available.

## Production notes
- Replace relative canonical/sitemap URLs with the final public domain if the site is deployed under a subpath or reverse proxy.
- Dynamic property URLs should be added to the sitemap from the production database when server-rendered or pre-rendered SEO pages are introduced.
- Real Core Web Vitals should be measured with Lighthouse/CrUX after deployment; this phase adds engineering safeguards but does not fabricate field measurements.
