import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const server = fs.readFileSync(path.join(root,'server','server.mjs'),'utf8');
const schema = fs.readFileSync(path.join(root,'server','schema.sql'),'utf8');
const jsx = fs.readFileSync(path.join(root,'src','main.jsx'),'utf8');
const css = fs.readFileSync(path.join(root,'src','styles.css'),'utf8');

test('phase 22 finance APIs exist',()=>{
  for(const p of ['/api/admin/finance/overview','/api/admin/finance/ledger','/api/admin/finance/invoices','/api/admin/finance/transactions/export','/api/admin/finance/payouts']) assert.match(server,new RegExp(p.replaceAll('/','\\/')));
});
test('phase 22 payout schema and indexes exist',()=>{
  assert.match(schema,/CREATE TABLE IF NOT EXISTS financial_payouts/);
  assert.match(schema,/idx_financial_payouts_status_created/);
  assert.match(schema,/idx_invoices_user_issued/);
  assert.match(schema,/idx_ledger_created_account/);
});
test('phase 22 frontend financial center exists',()=>{
  assert.match(jsx,/function FinanceCenter\(\)/);
  assert.match(jsx,/\/admin\/financial/);
  assert.match(jsx,/خروجی CSV/);
  assert.match(jsx,/اجرای Reconciliation/);
});
test('phase 22 UI styles exist',()=>{
  for(const c of ['.financeCenter','.financeKpis','.financeBars','.financeGrid','.payoutForm']) assert.match(css,new RegExp(c.replace('.','\\.')));
});
