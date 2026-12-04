import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

const databaseUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || '';
const enabled = Boolean(databaseUrl);
const port = Number(process.env.TEST_PORT || 4100);
const baseUrl = `http://127.0.0.1:${port}`;

function waitForServer(child, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(async () => {
      if (Date.now() - started > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Timed out waiting for the API test server.'));
        return;
      }
      try {
        const response = await fetch(`${baseUrl}/api/health`);
        if (response.ok) {
          clearInterval(timer);
          resolve();
        }
      } catch {}
      if (child.exitCode !== null) {
        clearInterval(timer);
        reject(new Error(`API test server exited with code ${child.exitCode}.`));
      }
    }, 150);
  });
}

function cookieFrom(response) {
  const value = response.headers.get('set-cookie') || '';
  return value.split(';', 1)[0];
}

async function jsonRequest(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
  const payload = await response.json();
  return { response, payload };
}

test('API integration: health, auth, refresh and logout', { skip: !enabled }, async () => {
  const secret = process.env.ASHKAN_JWT_SECRET || 'phase14-test-secret-012345678901234567890';
  const child = spawn(process.execPath, ['server/server.mjs'], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(port),
      DATABASE_URL: databaseUrl,
      ASHKAN_JWT_SECRET: secret,
      CORS_ORIGIN: 'http://127.0.0.1:5173'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk.toString(); });

  try {
    await waitForServer(child);

    const health = await jsonRequest('/api/health');
    assert.equal(health.response.status, 200);
    assert.equal(health.payload.ok, true);

    const email = `phase14-${crypto.randomUUID()}@example.test`;
    const registered = await jsonRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name: 'Phase 14 Test', email, password: 'TestPass123!' })
    });
    assert.equal(registered.response.status, 201);
    assert.ok(registered.payload.token);
    assert.equal(registered.payload.user.email, email);
    const firstCookie = cookieFrom(registered.response);
    assert.match(firstCookie, /^ashkan_refresh=/);

    const me = await jsonRequest('/api/me', {
      headers: { authorization: `Bearer ${registered.payload.token}` }
    });
    assert.equal(me.response.status, 200);
    assert.equal(me.payload.user.id, registered.payload.user.id);

    const refresh = await jsonRequest('/api/auth/refresh', {
      method: 'POST',
      headers: { cookie: firstCookie }
    });
    assert.equal(refresh.response.status, 200);
    assert.ok(refresh.payload.token);
    const rotatedCookie = cookieFrom(refresh.response);
    assert.match(rotatedCookie, /^ashkan_refresh=/);
    assert.notEqual(rotatedCookie, firstCookie);

    const replay = await jsonRequest('/api/auth/refresh', {
      method: 'POST',
      headers: { cookie: firstCookie }
    });
    assert.equal(replay.response.status, 401);

    const logout = await jsonRequest('/api/auth/logout', {
      method: 'POST',
      headers: { cookie: rotatedCookie }
    });
    assert.equal(logout.response.status, 200);
    assert.equal(logout.payload.ok, true);

    const afterLogout = await jsonRequest('/api/auth/refresh', {
      method: 'POST',
      headers: { cookie: rotatedCookie }
    });
    assert.equal(afterLogout.response.status, 401);
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve => child.once('exit', resolve));
    if (stderr && process.env.CI) process.stderr.write(stderr);
  }
});
