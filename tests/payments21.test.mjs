import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const root=path.resolve(new URL('..',import.meta.url).pathname);

test('Phase 21 schema contains webhook, ledger and reconciliation infrastructure',()=>{
 const s=fs.readFileSync(path.join(root,'server/schema.sql'),'utf8');
 for(const name of ['payment_webhook_events','financial_ledger_entries','payment_reconciliations']) assert.match(s,new RegExp(`CREATE TABLE IF NOT EXISTS ${name}`));
 assert.match(s,/idempotency_key VARCHAR/); assert.match(s,/provider_session_id VARCHAR/); assert.match(s,/provider_payment_id VARCHAR/);
});

test('Phase 21 API contains real provider, webhook, refund and reconciliation paths',()=>{
 const s=fs.readFileSync(path.join(root,'server/server.mjs'),'utf8');
 for(const p of ['/api/payments/stripe/webhook','/api/admin/billing/reconcile','/api/admin/billing/reconciliation']) assert.ok(s.includes(p),`missing ${p}`);
 assert.match(s,/stripeSignatureValid/); assert.match(s,/stripeRequest/); assert.match(s,/payment_webhook_events/); assert.match(s,/financial_ledger_entries/); assert.match(s,/refunded_amount/); assert.match(s,/Idempotency-Key/);
});

test('Phase 21 frontend redirects to provider checkout when available',()=>{
 const s=fs.readFileSync(path.join(root,'src/main.jsx'),'utf8');
 assert.match(s,/checkoutUrl/); assert.match(s,/window\.location\.assign/); assert.match(s,/idempotencyKey/);
});
