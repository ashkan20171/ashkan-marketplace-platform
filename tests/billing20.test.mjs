import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(new URL('..',import.meta.url).pathname);

test('Phase 20 schema contains monetization tables and starter plans',()=>{
 const s=fs.readFileSync(path.join(root,'server/schema.sql'),'utf8');
 for(const name of ['billing_plans','subscriptions','billing_transactions','featured_listings','invoices']) assert.match(s,new RegExp(`CREATE TABLE IF NOT EXISTS ${name}`));
 assert.match(s,/ON CONFLICT\(code\) DO NOTHING/);
});

test('Phase 20 API exposes billing endpoints',()=>{
 const s=fs.readFileSync(path.join(root,'server/server.mjs'),'utf8');
 for(const p of ['/api/billing/plans','/api/billing/overview']) assert.ok(s.includes(p),`missing ${p}`);
 assert.match(s,/billingCheckoutMatch/);
 assert.match(s,/provider:'mock'/);
 assert.match(s,/billing\.transaction_paid/);
});

test('Phase 20 frontend exposes billing center',()=>{
 const s=fs.readFileSync(path.join(root,'src/main.jsx'),'utf8');
 assert.match(s,/function Billing\(\)/);
 assert.match(s,/path="\/billing"/);
 assert.match(s,/billing\/checkout\/subscription/);
 assert.match(s,/billing\/checkout\/featured/);
});
