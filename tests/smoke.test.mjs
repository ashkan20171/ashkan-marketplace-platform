import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const files = ['server/server.mjs','scripts/create-admin.mjs','scripts/init-db.mjs','vite.config.js'];

test('production infrastructure files exist', () => {
  for (const file of ['Dockerfile','Dockerfile.web','docker-compose.prod.yml','nginx.conf','.env.production.example']) {
    assert.equal(fs.existsSync(file), true, `${file} should exist`);
  }
});

test('critical Node files pass syntax validation', () => {
  for (const file of files) execFileSync(process.execPath, ['--check', file], {stdio:'pipe'});
});
