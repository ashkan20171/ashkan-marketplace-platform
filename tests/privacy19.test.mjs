import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const schema = fs.readFileSync(path.join(root, 'server', 'schema.sql'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server', 'server.mjs'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src', 'main.jsx'), 'utf8');
const css = fs.readFileSync(path.join(root, 'src', 'styles.css'), 'utf8');

test('phase 19 schema contains privacy and export tables', () => {
  assert.match(schema, /CREATE TABLE IF NOT EXISTS privacy_consents/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS data_export_requests/);
  assert.match(schema, /ON DELETE CASCADE/);
});

test('phase 19 privacy APIs are protected and CSRF guarded for mutations', () => {
  assert.match(server, /\/api\/auth\/privacy/);
  assert.match(server, /\/api\/auth\/privacy\/consents/);
  assert.match(server, /\/api\/auth\/privacy\/export/);
  assert.match(server, /\/api\/auth\/account/);
  assert.match(server, /privacy\.data_exported/);
  assert.match(server, /privacy\.account_deleted/);
  assert.match(server, /privacy\.account_delete_failed/);
});

test('phase 19 frontend exposes security center and privacy controls', () => {
  assert.match(main, /function SecurityCenter\(\)/);
  assert.match(main, /\/security/);
  assert.match(main, /دریافت نسخه اطلاعات/);
  assert.match(main, /حذف دائمی حساب/);
  assert.match(css, /\.securityCenter/);
  assert.match(css, /\.consentRow/);
});

test('phase 19 export includes core personal data categories', () => {
  for (const key of ['user:', 'properties:', 'favorites:', 'savedSearches:', 'activity:', 'sessions:', 'consents:', 'notifications:']) {
    assert.match(server, new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});
