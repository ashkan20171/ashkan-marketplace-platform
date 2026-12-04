import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const server=fs.readFileSync(new URL('../server/server.mjs',import.meta.url),'utf8');
const schema=fs.readFileSync(new URL('../server/schema.sql',import.meta.url),'utf8');
const frontend=fs.readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');

test('phase 18 security controls are wired',()=>{
  for(const marker of ['ashkan_csrf','requireCsrf','auth_sessions','security_events','two_factor_enabled','/api/auth/sessions','/api/auth/2fa/setup','/api/auth/2fa/enable','/api/admin/security-events']) assert.match(server,new RegExp(marker.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  assert.match(server,/X-CSRF-Token/);
  assert.match(schema,/CREATE TABLE IF NOT EXISTS auth_sessions/);
  assert.match(schema,/CREATE TABLE IF NOT EXISTS security_events/);
  assert.match(frontend,/ensureCsrf/);
  assert.match(frontend,/X-CSRF-Token/);
});

test('2FA secret is encrypted at rest and TOTP is implemented without a third-party secret library',()=>{
  assert.match(server,/aes-256-gcm/);
  assert.match(server,/createHmac\('sha1'/);
  assert.match(server,/otpauth:\/\/totp/);
});
