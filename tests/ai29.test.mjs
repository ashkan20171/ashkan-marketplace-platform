import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=new URL('..',import.meta.url).pathname;
test('phase 29 schema contains workflow tables',()=>{const s=fs.readFileSync(root+'/server/schema.sql','utf8');assert.match(s,/ai_workflows/);assert.match(s,/ai_workflow_runs/);});
test('phase 29 API routes exist',()=>{const s=fs.readFileSync(root+'/server/server.mjs','utf8');assert.match(s,/api\/admin\/ai\/workflows/);assert.match(s,/workflow_run/);});
test('finance JSX regression fix is present',()=>{const s=fs.readFileSync(root+'/src/main.jsx','utf8');assert.ok(s.includes('<textarea rows="3"'));assert.ok(s.includes('</textarea>'));assert.ok(s.includes('className="financeBar"'));});
