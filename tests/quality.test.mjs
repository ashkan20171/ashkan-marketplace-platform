import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFile(path.join(root, file), 'utf8');

test('production infrastructure files are present', async () => {
  for (const file of ['Dockerfile', 'Dockerfile.web', 'docker-compose.prod.yml', 'nginx.conf', '.env.production.example']) {
    await fs.access(path.join(root, file));
  }
});

test('CI and Docker no longer require a missing npm lockfile', async () => {
  const ci = await read('.github/workflows/ci.yml');
  const apiDocker = await read('Dockerfile');
  const webDocker = await read('Dockerfile.web');
  assert.doesNotMatch(ci, /npm ci/);
  assert.doesNotMatch(apiDocker, /npm ci/);
  assert.doesNotMatch(webDocker, /npm ci/);
  assert.match(ci, /npm install/);
  assert.match(apiDocker, /npm install --omit=dev/);
  assert.match(webDocker, /npm install/);
});

test('package scripts expose layered quality checks', async () => {
  const pkg = JSON.parse(await read('package.json'));
  assert.match(pkg.scripts['test:unit'], /node --test tests\/quality\.test\.mjs/);
  assert.equal(pkg.scripts['test:integration'], 'node --test tests/integration.test.mjs');
  assert.equal(pkg.scripts['test:all'], 'npm run test:unit && npm run test:integration');
  assert.equal(pkg.scripts['test:coverage'], 'node --experimental-test-coverage --test tests/*.test.mjs');
});


test('phase 15 frontend quality surfaces are present', async () => {
  const main = await read('src/main.jsx');
  for (const name of ['PageHero', 'Simple', 'Login', 'History', 'Calculator']) {
    assert.match(main, new RegExp(`function ${name}\\b`));
  }
  assert.match(main, /data-testid="auth-form"/);
  assert.match(main, /data-testid="auth-submit"/);
});

test('Playwright E2E configuration and scripts are wired', async () => {
  const pkg = JSON.parse(await read('package.json'));
  const config = await read('playwright.config.mjs');
  assert.equal(pkg.scripts['test:e2e'], 'playwright test');
  assert.match(config, /@playwright\/test/);
  for (const file of ['e2e/public.spec.mjs', 'e2e/auth.spec.mjs', 'README-PHASE15.md']) {
    await fs.access(path.join(root, file));
  }
});

test('phase 16 SEO, accessibility and performance safeguards are present', async () => {
  const main = await read('src/main.jsx');
  const index = await read('index.html');
  const css = await read('src/styles.css');
  const pkg = JSON.parse(await read('package.json'));
  assert.match(main, /function Seo\b/);
  assert.match(main, /application\/ld\+json/);
  assert.match(index, /site\.webmanifest/);
  assert.match(index, /preload/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /focus-visible/);
  assert.equal(pkg.scripts['test:performance'], 'npm run build && node scripts/performance-check.mjs');
  for (const file of ['public/robots.txt', 'public/sitemap.xml', 'public/site.webmanifest', 'scripts/performance-check.mjs', 'README-PHASE16.md']) {
    await fs.access(path.join(root, file));
  }
});
