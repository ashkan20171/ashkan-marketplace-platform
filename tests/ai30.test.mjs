import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const src = fs.readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
const server = fs.readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
const schema = fs.readFileSync(new URL('../server/schema.sql', import.meta.url), 'utf8');

test('phase 30 fixes FinanceCenter JSX container closure', () => {
  assert.match(src, /ثبت درخواست تسویه<\/button><\/form><\/div><\/div><\/section>/);
  assert.match(src, /function BusinessIntelligence\(\)/);
});

test('phase 30 event automation and approval APIs exist', () => {
  assert.match(server, /\/api\/admin\/ai\/events/);
  assert.match(server, /\/api\/admin\/ai\/approvals/);
  assert.match(server, /pg_try_advisory_lock\(5830029\)/);
  assert.match(server, /cronMatchesNow/);
});

test('phase 30 workflow persistence supports schedule and approval state', () => {
  assert.match(schema, /ai_workflow_events/);
  assert.match(schema, /ai_workflow_approvals/);
  assert.match(schema, /schedule VARCHAR\(80\)/);
  assert.match(schema, /approval_status VARCHAR\(20\)/);
  assert.match(schema, /input JSONB NOT NULL DEFAULT '\{\}'::jsonb/);
});
