import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('phase 17 observability primitives are wired', () => {
  const server = read('server/server.mjs');
  assert.match(server, /X-Request-ID/);
  assert.match(server, /\/api\/health\/live/);
  assert.match(server, /\/api\/health\/ready/);
  assert.match(server, /\/api\/metrics/);
  assert.match(server, /\/api\/client-errors/);
  assert.match(server, /requestLog\(/);
  assert.match(server, /metrics\.averageLatencyMs|averageLatencyMs/);
});

test('production containers use readiness checks', () => {
  assert.match(read('Dockerfile'), /health\/ready/);
  assert.match(read('docker-compose.prod.yml'), /health\/ready/);
});

test('frontend has a recovery boundary and client error reporting', () => {
  const app = read('src/main.jsx');
  assert.match(app, /class ErrorBoundary/);
  assert.match(app, /reportClientError/);
  assert.match(app, /ErrorBoundary><BrowserRouter>/);
});
