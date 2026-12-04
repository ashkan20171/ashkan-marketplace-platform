from pathlib import Path
p=Path('/tmp/estate21/src/main.jsx')
s=p.read_text()
needle='function AdminPanel(){'
comp=r'''function FinanceCenter(){
 const [data,setData]=useState(null),[ledger,setLedger]=useState([]),[invoices,setInvoices]=useState([]),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[invoiceQ,setInvoiceQ]=useState('');
 const [payout,setPayout]=useState({amount:'',provider:'internal',periodStart:'',periodEnd:'',notes:''});
 const load=async()=>{try{const [o,l,i]=await Promise.all([api('/admin/finance/overview'),api('/admin/finance/ledger?limit=80'),api('/admin/finance/invoices?limit=80')]);setData(o);setLedger(l.items||[]);setInvoices(i.items||[])}catch(e){setNotice(e.message)}};
 useEffect(()=>{load()},[]);
 const money=v=>`${fa(Math.round(Number(v||0)/10))} تومان`;
 const runRecon=async()=>{setBusy(true);try{const r=await api('/admin/billing/reconcile',{method:'POST'});setNotice(`تطبیق انجام شد: ${fa(r.matched)} مورد منطبق و ${fa(r.mismatch)} مورد مغایر.`);await load()}catch(e){setNotice(e.message)}finally{setBusy(false)}};
 const createPayout=async e=>{e.preventDefault();setBusy(true);try{await api('/admin/finance/payouts',{method:'POST',body:JSON.stringify(payout)});setPayout({amount:'',provider:'internal',periodStart:'',periodEnd:'',notes:''});setNotice('درخواست تسویه ثبت شد.');await load()}catch(e){setNotice(e.message)}finally{setBusy(false)}};
 const payoutStatus=async(id,status)=>{setBusy(true);try{await api(`/admin/finance/payouts/${id}`,{method:'PUT',body:JSON.stringify({status})});await load()}catch(e){setNotice(e.message)}finally{setBusy(false)}};
 const exportCsv=async()=>{try{const token=localStorage.getItem('ashkanEstateToken');const r=await fetch(`${API_BASE}/admin/finance/transactions/export`,{headers:{Authorization:`Bearer ${token}`},credentials:'include'});if(!r.ok)throw new Error('خروجی مالی آماده نشد.');const blob=await r.blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='ashkan-estate-financial-transactions.csv';a.click();URL.revokeObjectURL(url)}catch(e){setNotice(e.message)}};
 const filteredInvoices=invoices.filter(x=>!invoiceQ||`${x.invoice_number} ${x.email} ${x.description}`.toLowerCase().includes(invoiceQ.toLowerCase()));
 if(!data)return <Simple title="مرکز مالی" text="در حال دریافت داده‌های حسابداری و مالی..."><div className="empty">{notice||'در حال بارگذاری...'}</div></Simple>;
 const t=data.totals||{};
 return <><PageHero title="مرکز مالی و حسابداری" text="داشبورد درآمد، دفترکل، فاکتورها، تسویه‌ها و تطبیق تراکنش‌های Ashkan Estate."/><section className="section soft"><div className="container financeCenter">
  {notice&&<div className="noticeBox">{notice}</div>}
  <div className="financeToolbar"><div><span className="eyebrow">FINANCE CONTROL CENTER</span><h2>تصویر مالی کسب‌وکار</h2><p>ارقام داخلی بر مبنای IRR نگهداری می‌شوند و در رابط فارسی به تومان نمایش داده می‌شوند.</p></div><div className="formActions"><button className="button lightBtn" onClick={exportCsv}>خروجی CSV</button><button className="button primary" disabled={busy} onClick={runRecon}>↻ اجرای Reconciliation</button></div></div>
  <div className="financeKpis">{[['درآمد ناخالص',t.revenue],['Refund',t.refunds],['درآمد خالص',t.net_revenue],['پرداخت موفق',t.paid_transactions],['در انتظار',t.pending_transactions],['ناموفق',t.failed_transactions]].map(([label,val])=><article className="financeKpi" key={label}><span>{label}</span><strong>{['درآمد ناخالص','Refund','درآمد خالص'].includes(label)?money(val):fa(val||0)}</strong></article>)}</div>
  <div className="financeGrid"><div className="panel"><div className="sectionHead"><div><h2>روند درآمد</h2><p>۶ ماه اخیر</p></div></div><div className="financeBars">{(data.monthly||[]).map(x=><div className="financeBar" key={x.month}><div className="barTrack"><i style={{height:`${Math.max(8,Math.min(100,(Number(x.net_revenue||0)/Math.max(1,...(data.monthly||[]).map(m=>Number(m.net_revenue||0))))*100))}%`}}/></div><b>{fa(Math.round(Number(x.net_revenue||0)/10/1000000))} م</b><small>{x.month}</small></div>)}</div></div>
  <div className="panel"><div className="sectionHead"><div><h2>پلن‌ها</h2><p>درآمد به تفکیک اشتراک</p></div></div><div className="financeRows">{(data.plans||[]).map(x=><div key={x.code}><div><b>{x.name}</b><small>{fa(x.subscriptions)} اشتراک</small></div><strong>{money(x.revenue)}</strong></div>)}</div></div></div>
  <div className="financeGrid"><div className="panel"><div className="sectionHead"><div><h2>دفترکل مالی</h2><p>آخرین ثبت‌های حسابداری</p></div></div><div className="tableScroll"><table className="dashTable"><thead><tr><th>حساب</th><th>نوع</th><th>جهت</th><th>مبلغ</th><th>مرجع</th><th>تاریخ</th></tr></thead><tbody>{ledger.map(x=><tr key={x.id}><td>{x.account_code}</td><td>{x.entry_type}</td><td><span className={`status ${x.direction==='credit'?'success':''}`}>{x.direction}</span></td><td>{money(x.amount)}</td><td>{x.reference||'—'}</td><td>{new Date(x.created_at).toLocaleDateString('fa-IR')}</td></tr>)}</tbody></table></div></div>
  <div className="panel"><div className="sectionHead"><div><h2>فاکتورها</h2><p>جست‌وجو و کنترل فاکتورهای صادرشده</p></div></div><input className="financeSearch" placeholder="شماره فاکتور، ایمیل یا شرح..." value={invoiceQ} onChange={e=>setInvoiceQ(e.target.value)}/><div className="financeRows">{filteredInvoices.map(x=><div key={x.id}><div><b>{x.invoice_number}</b><small>{x.email} · {new Date(x.issued_at).toLocaleDateString('fa-IR')}</small></div><strong>{money(x.amount)}</strong></div>)}{!filteredInvoices.length&&<div className="empty">فاکتوری پیدا نشد.</div>}</div></div></div>
  <div className="financeGrid"><div className="panel"><div className="sectionHead"><div><h2>تسویه‌ها</h2><p>کنترل Settlement/Payout</p></div></div><div className="financeRows">{(data.payouts||[]).map(x=><div key={x.id}><div><b>{x.reference}</b><small>{x.provider} · {x.period_start||'—'} تا {x.period_end||'—'}</small></div><div className="payoutActions"><strong>{money(x.amount)}</strong><select value={x.status} disabled={busy} onChange={e=>payoutStatus(x.id,e.target.value)}><option value="pending">pending</option><option value="processing">processing</option><option value="paid">paid</option><option value="failed">failed</option><option value="cancelled">cancelled</option></select></div></div>)}{!(data.payouts||[]).length&&<div className="empty">هنوز تسویه‌ای ثبت نشده است.</div>}</div></div>
  <form className="panel payoutForm" onSubmit={createPayout}><div className="sectionHead"><div><h2>ثبت تسویه جدید</h2><p>درخواست تسویه داخلی برای تیم مالی.</p></div></div><label>مبلغ (ریال)<input type="number" min="1" required value={payout.amount} onChange={e=>setPayout({...payout,amount:e.target.value})}/></label><div className="formGrid"><label>Provider<input value={payout.provider} onChange={e=>setPayout({...payout,provider:e.target.value})}/></label><label>شروع دوره<input type="date" value={payout.periodStart} onChange={e=>setPayout({...payout,periodStart:e.target.value})}/></label><label>پایان دوره<input type="date" value={payout.periodEnd} onChange={e=>setPayout({...payout,periodEnd:e.target.value})}/></label><label className="full">یادداشت<textarea rows="3" value={payout.notes} onChange={e=>setPayout({...payout,notes:e.target.value})}/></label></div><button className="button primary" disabled={busy}>ثبت درخواست تسویه</button></form></div></section></>;
}

'''
if needle not in s: raise SystemExit('needle')
s=s.replace(needle,comp+needle)
# add link to admin control quick
old='<button className="button lightBtn" onClick={()=>setTab(\'users\')}>مدیریت کاربران</button>'
new='<button className="button lightBtn" onClick={()=>setTab(\'users\')}>مدیریت کاربران</button><Link className="button lightBtn" to="/admin/financial">مرکز مالی</Link>'
s=s.replace(old,new)
# route
route='<Route path="/admin" element={<ProtectedRoute><RoleGate roles={[\'admin\']}><AdminPanel/></RoleGate></ProtectedRoute>}/>'
newroute=route+'<Route path="/admin/financial" element={<ProtectedRoute><RoleGate roles={[\'admin\']}><FinanceCenter/></RoleGate></ProtectedRoute>/>'
s=s.replace(route,newroute)
p.write_text(s)
