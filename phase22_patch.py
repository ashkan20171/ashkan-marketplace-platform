from pathlib import Path
p=Path('/tmp/estate21/server/schema.sql')
s=p.read_text()
s += '''\n\n-- Phase 22 — Financial Admin & Accounting Center\nCREATE TABLE IF NOT EXISTS financial_payouts (\n  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),\n  provider VARCHAR(40) NOT NULL DEFAULT 'internal',\n  reference VARCHAR(180) NOT NULL UNIQUE,\n  amount BIGINT NOT NULL CHECK (amount > 0),\n  currency VARCHAR(10) NOT NULL DEFAULT 'IRR',\n  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','paid','failed','cancelled')),\n  period_start DATE,\n  period_end DATE,\n  notes TEXT NOT NULL DEFAULT '',\n  created_by UUID REFERENCES users(id) ON DELETE SET NULL,\n  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),\n  paid_at TIMESTAMPTZ\n);\nCREATE INDEX IF NOT EXISTS idx_financial_payouts_status_created ON financial_payouts(status,created_at DESC);\nCREATE INDEX IF NOT EXISTS idx_invoices_user_issued ON invoices(user_id,issued_at DESC);\nCREATE INDEX IF NOT EXISTS idx_ledger_created_account ON financial_ledger_entries(created_at DESC,account_code);\n'''
p.write_text(s)

p=Path('/tmp/estate21/server/server.mjs')
s=p.read_text()
s=s.replace("version: '19.0.0'", "version: '22.0.0'")
needle="      if(req.method==='GET'&&url.pathname==='/api/admin/security-events')"
insert=r'''      // Phase 22 — Financial Admin & Accounting Center
      if(req.method==='GET'&&url.pathname==='/api/admin/finance/overview'){
        const auth=requireRole(req,res,['admin']);if(!auth)return;
        const months=Math.min(Math.max(Number(url.searchParams.get('months')||6),1),24);
        const [totals,monthly,plans,ledger,payouts]=await Promise.all([
          pool.query(`SELECT
            COALESCE(SUM(amount) FILTER (WHERE status='paid'),0)::bigint AS revenue,
            COALESCE(SUM(refunded_amount),0)::bigint AS refunds,
            COALESCE(SUM(amount-refunded_amount) FILTER (WHERE status IN ('paid','refunded')),0)::bigint AS net_revenue,
            COUNT(*) FILTER (WHERE status='paid')::int AS paid_transactions,
            COUNT(*) FILTER (WHERE status='pending')::int AS pending_transactions,
            COUNT(*) FILTER (WHERE status='failed')::int AS failed_transactions,
            COUNT(*) FILTER (WHERE status='refunded')::int AS refunded_transactions
            FROM billing_transactions`),
          pool.query(`SELECT to_char(date_trunc('month',created_at),'YYYY-MM') AS month,
            COALESCE(SUM(amount) FILTER (WHERE status='paid'),0)::bigint AS revenue,
            COALESCE(SUM(refunded_amount),0)::bigint AS refunds,
            COALESCE(SUM(amount-refunded_amount) FILTER (WHERE status IN ('paid','refunded')),0)::bigint AS net_revenue,
            COUNT(*)::int AS transactions
            FROM billing_transactions WHERE created_at>=date_trunc('month',CURRENT_DATE)-($1::int-1)*INTERVAL '1 month'
            GROUP BY 1 ORDER BY 1`,[months]),
          pool.query(`SELECT p.code,p.name,COUNT(s.id)::int AS subscriptions,COALESCE(SUM(t.amount) FILTER (WHERE t.status='paid'),0)::bigint AS revenue
            FROM billing_plans p LEFT JOIN subscriptions s ON s.plan_id=p.id LEFT JOIN billing_transactions t ON t.subscription_id=s.id
            GROUP BY p.id,p.code,p.name ORDER BY revenue DESC`),
          pool.query(`SELECT account_code,direction,COALESCE(SUM(amount),0)::bigint AS total,COUNT(*)::int AS entries
            FROM financial_ledger_entries GROUP BY account_code,direction ORDER BY total DESC`),
          pool.query(`SELECT id,provider,reference,amount,currency,status,period_start,period_end,notes,created_at,paid_at FROM financial_payouts ORDER BY created_at DESC LIMIT 50`)
        ]);
        return json(res,200,{totals:totals.rows[0],monthly:monthly.rows,plans:plans.rows,ledger:ledger.rows,payouts:payouts.rows});
      }

      if(req.method==='GET'&&url.pathname==='/api/admin/finance/ledger'){
        const auth=requireRole(req,res,['admin']);if(!auth)return;
        const limit=Math.min(Math.max(Number(url.searchParams.get('limit')||100),1),300);
        const account=String(url.searchParams.get('account')||'').trim();
        const values=[];let where='';
        if(account){values.push(account);where='WHERE l.account_code=$1';}
        values.push(limit);
        const rows=await pool.query(`SELECT l.id,l.transaction_id,l.entry_type,l.account_code,l.direction,l.amount,l.currency,l.reference,l.created_at,t.description,t.status,t.provider,u.email
          FROM financial_ledger_entries l LEFT JOIN billing_transactions t ON t.id=l.transaction_id LEFT JOIN users u ON u.id=t.user_id ${where} ORDER BY l.created_at DESC LIMIT $${values.length}`,values);
        return json(res,200,{items:rows.rows});
      }

      if(req.method==='GET'&&url.pathname==='/api/admin/finance/invoices'){
        const auth=requireRole(req,res,['admin']);if(!auth)return;
        const limit=Math.min(Math.max(Number(url.searchParams.get('limit')||100),1),300);
        const q=String(url.searchParams.get('q')||'').trim();const values=[];let where='';
        if(q){values.push(`%${q}%`);where='WHERE i.invoice_number ILIKE $1 OR u.email ILIKE $1 OR t.description ILIKE $1';}
        values.push(limit);
        const rows=await pool.query(`SELECT i.id,i.transaction_id,i.invoice_number,i.amount,i.currency,i.issued_at,t.type,t.status,t.description,u.name,u.email
          FROM invoices i JOIN billing_transactions t ON t.id=i.transaction_id JOIN users u ON u.id=i.user_id ${where} ORDER BY i.issued_at DESC LIMIT $${values.length}`,values);
        return json(res,200,{items:rows.rows});
      }

      if(req.method==='GET'&&url.pathname==='/api/admin/finance/transactions/export'){
        const auth=requireRole(req,res,['admin']);if(!auth)return;
        const rows=await pool.query(`SELECT t.id,t.created_at,t.paid_at,t.type,t.provider,t.provider_reference,t.provider_payment_id,t.amount,t.refunded_amount,t.currency,t.status,t.description,u.email
          FROM billing_transactions t JOIN users u ON u.id=t.user_id ORDER BY t.created_at DESC`);
        const esc=v=>`"${String(v??'').replace(/"/g,'""')}"`;
        const csv=[['id','created_at','paid_at','type','provider','provider_reference','provider_payment_id','amount','refunded_amount','currency','status','description','user_email'],...rows.rows.map(r=>[r.id,r.created_at?.toISOString?.()||r.created_at,r.paid_at?.toISOString?.()||r.paid_at,r.type,r.provider,r.provider_reference,r.provider_payment_id,r.amount,r.refunded_amount,r.currency,r.status,r.description,r.email])].map(r=>r.map(esc).join(',')).join('\n');
        setHeaders(res,'text/csv; charset=utf-8');res.setHeader('Content-Disposition',`attachment; filename="ashkan-estate-financial-transactions.csv"`);res.writeHead(200);return res.end('\ufeff'+csv);
      }

      if(req.method==='POST'&&url.pathname==='/api/admin/finance/payouts'){
        if(!requireCsrf(req,res))return;const auth=requireRole(req,res,['admin']);if(!auth)return;
        const body=await readBody(req);const amount=Math.floor(Number(body.amount));
        if(!Number.isFinite(amount)||amount<=0)return json(res,400,{message:'مبلغ تسویه نامعتبر است.'});
        const reference=`PAYOUT-${new Date().getFullYear()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
        const r=await pool.query(`INSERT INTO financial_payouts(provider,reference,amount,currency,status,period_start,period_end,notes,created_by) VALUES($1,$2,$3,$4,'pending',$5,$6,$7,$8) RETURNING *`,[String(body.provider||'internal').slice(0,40),reference,amount,String(body.currency||'IRR').slice(0,10),body.periodStart||null,body.periodEnd||null,String(body.notes||'').slice(0,2000),auth.id]);
        await securityEvent(req,'billing.payout_created','warning',auth.id,{payoutId:r.rows[0].id,amount});
        return json(res,201,{item:r.rows[0]});
      }

      if(req.method==='PUT'&&url.pathname.match(/^\/api\/admin\/finance\/payouts\/[0-9a-f-]+$/i)){
        if(!requireCsrf(req,res))return;const auth=requireRole(req,res,['admin']);if(!auth)return;
        const id=url.pathname.split('/')[5];const body=await readBody(req);const allowed=['pending','processing','paid','failed','cancelled'];
        if(!allowed.includes(body.status))return json(res,400,{message:'وضعیت تسویه نامعتبر است.'});
        const r=await pool.query(`UPDATE financial_payouts SET status=$1,paid_at=CASE WHEN $1='paid' THEN COALESCE(paid_at,NOW()) ELSE paid_at END WHERE id=$2 RETURNING *`,[body.status,id]);
        if(!r.rowCount)return json(res,404,{message:'تسویه پیدا نشد.'});
        await securityEvent(req,'billing.payout_status_changed','warning',auth.id,{payoutId:id,status:body.status});return json(res,200,{item:r.rows[0]});
      }

'''
if needle not in s: raise SystemExit('needle not found')
s=s.replace(needle,insert+needle)
p.write_text(s)
