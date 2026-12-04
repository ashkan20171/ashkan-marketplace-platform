from pathlib import Path
root=Path('/tmp/estate23')
server=root/'server/server.mjs'
s=server.read_text()
s=s.replace("version: '22.0.0'", "version: '24.0.0'")
marker="      if (req.method === 'GET' && url.pathname === '/api/recommendations') {"
insert=r'''      // Phase 24 — AI-Powered Real Estate Intelligence (explainable, provider-agnostic)
      if(req.method==='GET'&&url.pathname==='/api/admin/ai/overview'){
        const auth=requireRole(req,res,['admin']);if(!auth)return;
        const [leads,props,users,deals]=await Promise.all([
          pool.query(`SELECT l.id,l.name,l.status,l.created_at,l.updated_at,l.property_id,l.agent_id,p.title AS property_title,p.city,p.area,p.type,p.deal,p.price,p.meters,
            (SELECT COUNT(*) FROM lead_activities la WHERE la.lead_id=l.id)::int AS activities,
            (SELECT COUNT(*) FROM viewings v WHERE v.lead_id=l.id AND v.status IN ('scheduled','confirmed'))::int AS upcoming_viewings
            FROM leads l LEFT JOIN properties p ON p.id=l.property_id ORDER BY l.created_at DESC LIMIT 200`),
          pool.query(`SELECT p.id,p.title,p.city,p.area,p.type,p.deal,p.price,p.meters,p.status,p.created_at,
            COUNT(DISTINCT v.id)::int AS views,COUNT(DISTINCT f.user_id)::int AS favorites,
            COALESCE(AVG(NULLIF(p.price,0)/NULLIF(p.meters,0)) OVER(PARTITION BY p.city,p.type),0)::numeric AS city_avg_ppm
            FROM properties p LEFT JOIN property_visits v ON v.property_id=p.id LEFT JOIN favorites f ON f.property_id=p.id
            GROUP BY p.id ORDER BY p.created_at DESC LIMIT 300`),
          pool.query(`SELECT u.id,u.name,u.email,u.created_at,
            MAX(GREATEST(COALESCE(v.visited_at,u.created_at),COALESCE(l.updated_at,u.created_at),COALESCE(s.created_at,u.created_at))) AS last_activity
            FROM users u LEFT JOIN property_visits v ON v.user_id=u.id LEFT JOIN leads l ON l.user_id=u.id LEFT JOIN subscriptions s ON s.user_id=u.id
            WHERE u.role='user' GROUP BY u.id ORDER BY last_activity NULLS FIRST LIMIT 300`),
          pool.query(`SELECT d.id,d.stage,d.amount,d.created_at,d.updated_at,d.agent_id,d.property_id,l.name AS lead_name,p.title AS property_title
            FROM deals d LEFT JOIN leads l ON l.id=d.lead_id LEFT JOIN properties p ON p.id=d.property_id ORDER BY d.updated_at DESC LIMIT 200`)
        ]);
        const leadScore=l=>{
          let score=25;
          if(l.status==='contacted')score+=15;if(l.status==='qualified')score+=35;if(l.status==='closed')score+=25;
          score+=Math.min(15,Number(l.activities||0)*3);score+=Math.min(10,Number(l.upcoming_viewings||0)*5);
          const age=(Date.now()-new Date(l.updated_at||l.created_at).getTime())/86400000;
          if(age<=2)score+=10;else if(age>14)score-=15;
          return Math.max(0,Math.min(100,Math.round(score)));
        };
        const leadScores=leads.rows.map(l=>({...l,score:leadScore(l),explanation:leadScore(l)>=70?'تعامل بالا یا وضعیت واجد شرایط':leadScore(l)>=45?'نیازمند پیگیری فعال':'ریسک سرد شدن Lead'})).sort((a,b)=>b.score-a.score);
        const propertyValuation=props.rows.map(p=>{const ppm=Number(p.meters)>0?Number(p.price)/Number(p.meters):0;const avg=Number(p.city_avg_ppm||0);const ratio=avg>0?ppm/avg:1;const estimated=avg>0?Math.round(avg*Number(p.meters)):Number(p.price||0);const confidence=Math.max(45,Math.min(95,Math.round(75-Math.abs(ratio-1)*60)));return {...p,current_ppm:Math.round(ppm),estimated_value:estimated,valuation_confidence:confidence,valuation_reason:avg?`مقایسه با میانگین ${p.city} برای ${p.type}`:'داده مقایسه‌ای کافی نیست'};}).sort((a,b)=>b.valuation_confidence-a.valuation_confidence).slice(0,50);
        const anomalies=props.rows.map(p=>{const ppm=Number(p.meters)>0?Number(p.price)/Number(p.meters):0;const avg=Number(p.city_avg_ppm||0);const deviation=avg?Math.abs(ppm-avg)/avg:0;return {...p,price_per_meter:Math.round(ppm),deviation_percent:Math.round(deviation*100),severity:deviation>=.5?'high':deviation>=.3?'medium':'low',reason:deviation>=.5?'قیمت هر متر به‌طور غیرعادی با میانگین محلی فاصله دارد':'نیازمند بررسی بیشتر'}).filter(x=>x.severity!=='low').sort((a,b)=>b.deviation_percent-a.deviation_percent).slice(0,20);
        const churn=users.rows.map(u=>{const days=Math.max(0,(Date.now()-new Date(u.last_activity||u.created_at).getTime())/86400000);const risk=days>=45?'high':days>=21?'medium':'low';return {...u,inactive_days:Math.round(days),churn_risk:risk,churn_score:Math.min(100,Math.round(days/60*100)),reason:risk==='high'?'عدم فعالیت طولانی':'تعامل اخیر هنوز وجود دارد'};}).filter(x=>x.churn_risk!=='low').sort((a,b)=>b.churn_score-a.churn_score).slice(0,30);
        const won=deals.rows.filter(x=>x.stage==='won');
        const avgDeal=won.length?won.reduce((a,x)=>a+Number(x.amount||0),0)/won.length:0;
        return json(res,200,{engine:'ashkan-explainable-ai-v1',provider:'local-rules',lead_scores:leadScores.slice(0,30),property_valuations:propertyValuation,anomalies,churn_risks:churn,summary:{leads_scored:leadScores.length,hot_leads:leadScores.filter(x=>x.score>=70).length,valuation_candidates:propertyValuation.length,anomalies:anomalies.length,churn_risks:churn.length,won_deals:won.length,avg_won_deal:Math.round(avgDeal)},disclaimer:'امتیازها و ارزش‌گذاری‌ها تصمیم‌یار و قابل توضیح هستند و جایگزین ارزیابی رسمی، کارشناس یا مدل اعتبارسنجی‌شده نیستند.'});
      }

      if(req.method==='GET'&&url.pathname==='/api/ai/property-valuation'){
        const id=String(url.searchParams.get('propertyId')||'');if(!id)return json(res,400,{message:'شناسه ملک الزامی است.'});
        const base=await pool.query(`SELECT id,title,city,area,type,deal,price,meters FROM properties WHERE id=$1`,[id]);if(!base.rowCount)return json(res,404,{message:'ملک پیدا نشد.'});const p=base.rows[0];
        const comps=await pool.query(`SELECT id,title,city,area,type,deal,price,meters FROM properties WHERE status='published' AND city=$1 AND type=$2 AND meters BETWEEN $3 AND $4 AND id<>$5 ORDER BY ABS(meters-$6) ASC LIMIT 8`,[p.city,p.type,Math.max(1,Number(p.meters)*.75),Number(p.meters)*1.25,p.id,p.meters]);
        const values=comps.rows.map(x=>Number(x.meters)>0?Number(x.price)/Number(x.meters):0).filter(Boolean);const ppm=values.length?values.reduce((a,b)=>a+b,0)/values.length:(Number(p.meters)>0?Number(p.price)/Number(p.meters):0);const estimated=Math.round(ppm*Number(p.meters||0));const confidence=Math.max(35,Math.min(92,45+values.length*6));
        return json(res,200,{property:p,estimatedValue:estimated,currentPrice:Number(p.price||0),confidence,comparables:comps.rows,method:'comparable-properties',reason:values.length?`بر پایه ${values.length} ملک مشابه در ${p.city}`:'داده مشابه کافی نیست',disclaimer:'ارزش‌گذاری تخمینی است و برای تصمیم مالی یا حقوقی نیاز به ارزیابی حرفه‌ای دارد.'});
      }

      if(req.method==='GET'&&url.pathname==='/api/ai/assistant'){
        const auth=authUser(req);const question=String(url.searchParams.get('q')||'').trim().slice(0,500);if(!question)return json(res,400,{message:'سؤال را وارد کنید.'});
        const q=question.toLowerCase();let answer='';let data={};
        if(/مشاور|agent|فروشنده/.test(q)){
          const r=await pool.query(`SELECT u.name,COUNT(DISTINCT l.id)::int leads,COUNT(DISTINCT d.id) FILTER(WHERE d.stage='won')::int won,COALESCE(SUM(d.amount) FILTER(WHERE d.stage='won'),0)::bigint revenue FROM users u LEFT JOIN leads l ON l.agent_id=u.id LEFT JOIN deals d ON d.agent_id=u.id WHERE u.role='agent' GROUP BY u.id ORDER BY revenue DESC LIMIT 5`);answer='برترین مشاوران بر اساس ارزش معاملات موفق:';data.items=r.rows;
        }else if(/درآمد|revenue|سود/.test(q)){const r=await pool.query(`SELECT COALESCE(SUM(amount-refunded_amount),0)::bigint net FROM billing_transactions WHERE status IN ('paid','refunded')`);answer=`خالص درآمد ثبت‌شده پرداخت‌ها ${Number(r.rows[0]?.net||0).toLocaleString('fa-IR')} واحد پولی است.`;data.netRevenue=Number(r.rows[0]?.net||0);
        }else if(/ملک|آگهی|property/.test(q)){const r=await pool.query(`SELECT p.id,p.title,p.city,p.area,p.price,p.meters,COUNT(v.id)::int views FROM properties p LEFT JOIN property_visits v ON v.property_id=p.id WHERE p.status='published' GROUP BY p.id ORDER BY views DESC,p.created_at DESC LIMIT 5`);answer='پربازدیدترین آگهی‌های منتشرشده:';data.items=r.rows;
        }else{answer='می‌توانم درباره درآمد، عملکرد مشاوران، آگهی‌های پربازدید و شاخص‌های تصمیم‌گیری Ashkan Estate پاسخ بدهم.';}
        return json(res,200,{engine:'ashkan-explainable-ai-v1',provider:'local-rules',question,answer,data,personalized:Boolean(auth),disclaimer:'پاسخ‌ها بر اساس داده‌های فعلی سیستم و قوانین قابل توضیح تولید می‌شوند؛ برای تحلیل آزاد LLM می‌توان یک Provider خارجی را جداگانه متصل کرد.'});
      }

'''
if marker not in s: raise SystemExit('server marker missing')
s=s.replace(marker,insert+marker,1)
server.write_text(s)

schema=root/'server/schema.sql'
ss=schema.read_text()
ss += r'''

-- Phase 24 — AI-Powered Real Estate Intelligence
CREATE TABLE IF NOT EXISTS ai_property_valuations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  estimated_value BIGINT NOT NULL CHECK (estimated_value >= 0),
  confidence INTEGER NOT NULL CHECK (confidence BETWEEN 0 AND 100),
  method VARCHAR(60) NOT NULL DEFAULT 'comparable-properties',
  explanation TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_property_valuations_property_created ON ai_property_valuations(property_id,created_at DESC);
'''
schema.write_text(ss)

# frontend insert component before NotificationCenter
jsx=root/'src/main.jsx'; j=jsx.read_text()
component=r'''
function AIIntelligence(){
 const [data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [q,setQ]=useState(''),[answer,setAnswer]=useState(null),[busy,setBusy]=useState(false);
 const load=()=>{setLoading(true);api('/admin/ai/overview').then(setData).catch(e=>setError(e.message)).finally(()=>setLoading(false))};
 useEffect(()=>{load()},[]);
 const ask=async e=>{e.preventDefault();if(!q.trim())return;setBusy(true);try{setAnswer(await api(`/ai/assistant?q=${encodeURIComponent(q)}`))}catch(e){setAnswer({answer:e.message})}finally{setBusy(false)}};
 if(loading)return <Simple title="هوش مصنوعی املاک" text="در حال تحلیل داده‌های سیستم..."><div className="empty">در حال محاسبه Lead Score، ارزش‌گذاری و ناهنجاری‌ها...</div></Simple>;
 return <><PageHero title="مرکز هوش مصنوعی املاک" text="تصمیم‌یار قابل توضیح برای Lead، ارزش‌گذاری، ریسک و تحلیل مدیریتی."/><section className="section soft"><div className="container aiCenter">
  <div className="aiHero panel"><div><span className="eyebrow">EXPLAINABLE AI · v1</span><h2>از داده به تصمیم</h2><p>{data?.disclaimer}</p></div><button className="button lightBtn" onClick={load}>↻ تحلیل مجدد</button></div>
  <div className="statsGrid aiStats">{[['hot_leads','Lead داغ'],['valuation_candidates','ارزش‌گذاری'],['anomalies','ناهنجاری'],['churn_risks','ریسک ریزش'],['won_deals','معاملات موفق'],['avg_won_deal','میانگین معامله']].map(([k,t])=><div key={k}><b>{fa(data?.summary?.[k]||0)}{k==='avg_won_deal'?' تومان':''}</b><span>{t}</span></div>)}</div>
  <div className="aiGrid">
   <div className="panel"><div className="sectionHead"><div><h2>Lead Scoring</h2><p>اولویت‌بندی Leadها با دلیل قابل مشاهده.</p></div></div><div className="aiRows">{(data?.lead_scores||[]).slice(0,8).map(x=><div key={x.id}><span><b>{x.name}</b><small>{x.property_title||'بدون ملک'} · {x.explanation}</small></span><strong className={x.score>=70?'aiHot':''}>{fa(x.score)}%</strong></div>)}{!data?.lead_scores?.length&&<div className="empty">Lead کافی برای امتیازدهی وجود ندارد.</div>}</div></div>
   <div className="panel"><div className="sectionHead"><div><h2>AI Assistant</h2><p>سؤال‌های مدیریتی را با داده فعلی سیستم بپرسید.</p></div></div><form className="aiAsk" onSubmit={ask}><input value={q} onChange={e=>setQ(e.target.value)} placeholder="مثلاً کدام مشاور بیشترین درآمد را دارد؟"/><button className="button primary" disabled={busy}>{busy?'تحلیل...':'بپرس'}</button></form>{answer&&<div className="aiAnswer"><b>{answer.answer}</b>{answer.data?.items?.length&&<div className="aiMiniList">{answer.data.items.map((x,i)=><div key={x.id||i}><span>{x.name||x.title}</span><small>{x.revenue!=null?`${fa(x.revenue)} تومان`:x.views!=null?`${fa(x.views)} بازدید`:''}</small></div>)}</div>}</div>}</div>
  </div>
  <div className="aiGrid"><div className="panel"><div className="sectionHead"><div><h2>Property Valuation</h2><p>تخمین ارزش بر اساس املاک مشابه، نه قیمت‌گذاری قطعی.</p></div></div><div className="aiRows">{(data?.property_valuations||[]).slice(0,7).map(x=><div key={x.id}><span><b>{x.title}</b><small>{x.city} · {x.type} · {x.valuation_reason}</small></span><strong>{fa(x.estimated_value)}<small> تومان · {fa(x.valuation_confidence)}٪ اطمینان</small></strong></div>)}{!data?.property_valuations?.length&&<div className="empty">داده کافی برای ارزش‌گذاری وجود ندارد.</div>}</div></div>
   <div className="panel"><div className="sectionHead"><div><h2>Risk & Anomaly Detection</h2><p>مواردی که نیاز به بررسی انسانی دارند.</p></div></div><div className="aiRows">{(data?.anomalies||[]).slice(0,6).map(x=><div key={x.id}><span><b>{x.title}</b><small>{x.reason} · انحراف {fa(x.deviation_percent)}٪</small></span><em className={`aiRisk ${x.severity}`}>{x.severity==='high'?'بالا':'متوسط'}</em></div>)}{(data?.churn_risks||[]).slice(0,4).map(x=><div key={`c-${x.id}`}><span><b>{x.name}</b><small>ریسک ریزش · {fa(x.inactive_days)} روز بدون فعالیت</small></span><em className="aiRisk high">ریسک</em></div>)}{!data?.anomalies?.length&&!data?.churn_risks?.length&&<div className="empty">مورد پرریسکی شناسایی نشد.</div>}</div></div></div>
  <div className="panel aiNotice"><span>✦</span><div><b>مرز هوش مصنوعی</b><p>این نسخه از الگوریتم‌های قابل توضیح و داده‌های داخلی استفاده می‌کند. ارزش‌گذاری رسمی، تصمیم اعتباری و تشخیص تقلب قطعی همچنان به بررسی انسان و داده‌های معتبر نیاز دارد.</p></div></div>
 </div></section></>
}

'''
if 'function AIIntelligence()' not in j:
    j=j.replace('\nfunction NotificationCenter(){', '\n'+component+'function NotificationCenter(){',1)
# add nav link for admin
j=j.replace("...(getAuthUser()?[['مالی و اشتراک','/billing']]:[])", "...(getAuthUser()?[['مالی و اشتراک','/billing']]:[]),...(getAuthUser()?.role==='admin'?[['هوش مصنوعی','/admin/ai']]:[])")
# add route, fix malformed extra >
j=j.replace("<Route path=\"/admin/bi\" element={<ProtectedRoute><RoleGate roles={['admin']}><BusinessIntelligence/></RoleGate></ProtectedRoute>}/>", "<Route path=\"/admin/bi\" element={<ProtectedRoute><RoleGate roles={['admin']}><BusinessIntelligence/></RoleGate></ProtectedRoute>}/>")
# exact malformed pattern
j=j.replace("</ProtectedRoute>}/><Route path=\"/agent\"", "</ProtectedRoute>}/><Route path=\"/admin/ai\" element={<ProtectedRoute><RoleGate roles={['admin']}><AIIntelligence/></RoleGate></ProtectedRoute>}/><Route path=\"/agent\"")
jsx.write_text(j)

css=root/'src/styles.css'; c=css.read_text()
c += r'''

/* Phase 24 — AI Intelligence */
.aiCenter{display:grid;gap:22px}.aiHero{display:flex;justify-content:space-between;align-items:center;gap:24px;padding:28px;border-radius:26px;background:linear-gradient(135deg,#26114f,#5b2a86 55%,#176b87);color:#fff;box-shadow:0 24px 60px rgba(38,17,79,.2)}.aiHero h2{margin:8px 0}.aiHero p{margin:0;color:rgba(255,255,255,.82);line-height:1.9;max-width:780px}.aiStats{grid-template-columns:repeat(6,1fr)}.aiGrid{display:grid;grid-template-columns:1fr 1fr;gap:22px}.aiRows{display:grid;gap:9px;margin-top:8px}.aiRows>div{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:13px;border:1px solid var(--border);border-radius:14px}.aiRows span{display:grid;gap:4px;min-width:0}.aiRows small{color:var(--muted);font-size:11px;line-height:1.7}.aiRows strong{font-size:17px;color:var(--accent);white-space:nowrap}.aiRows strong small{display:block;font-weight:600}.aiHot{color:#2b8065!important}.aiRisk{font-style:normal;padding:7px 10px;border-radius:999px;background:rgba(217,164,65,.14);color:#9a6c08;font-size:11px}.aiRisk.high{background:rgba(190,55,55,.12);color:#a73535}.aiAsk{display:grid;grid-template-columns:1fr auto;gap:10px}.aiAsk input{min-width:0;padding:13px;border:1px solid var(--border);border-radius:12px;background:var(--surface);font:inherit}.aiAnswer{margin-top:14px;padding:15px;border-radius:15px;background:var(--soft);line-height:1.9}.aiMiniList{display:grid;gap:7px;margin-top:12px}.aiMiniList div{display:flex;justify-content:space-between;gap:10px;padding-top:8px;border-top:1px solid var(--border);font-size:12px}.aiMiniList small{color:var(--muted)}.aiNotice{display:flex;gap:14px;align-items:flex-start;background:linear-gradient(135deg,rgba(91,42,134,.08),rgba(43,128,101,.08))}.aiNotice>span{font-size:25px}.aiNotice p{margin:5px 0 0;color:var(--muted);line-height:1.9;font-size:12px}@media(max-width:1050px){.aiStats{grid-template-columns:repeat(3,1fr)}.aiGrid{grid-template-columns:1fr}}@media(max-width:650px){.aiHero{align-items:flex-start;flex-direction:column}.aiStats{grid-template-columns:1fr 1fr}.aiAsk{grid-template-columns:1fr}.aiRows>div{align-items:flex-start}.aiRows strong{font-size:14px}}
'''
css.write_text(c)

# test
(root/'tests/ai24.test.mjs').write_text(r'''import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const schema=fs.readFileSync(new URL('../server/schema.sql',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../server/server.mjs',import.meta.url),'utf8');
const jsx=fs.readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../src/styles.css',import.meta.url),'utf8');
test('phase 24 schema has AI valuation storage',()=>{assert.match(schema,/CREATE TABLE IF NOT EXISTS ai_property_valuations/);assert.match(schema,/confidence INTEGER/);});
test('phase 24 exposes explainable AI APIs',()=>{assert.match(server,/\/api\/admin\/ai\/overview/);assert.match(server,/\/api\/ai\/property-valuation/);assert.match(server,/\/api\/ai\/assistant/);});
test('phase 24 contains lead scoring, valuation, anomaly and churn logic',()=>{assert.match(server,/leadScore/);assert.match(server,/estimated_value/);assert.match(server,/deviation_percent/);assert.match(server,/churn_risk/);});
test('phase 24 frontend has AI center and protected route',()=>{assert.match(jsx,/function AIIntelligence/);assert.match(jsx,/\/admin\/ai/);assert.match(jsx,/Lead Scoring/);assert.match(jsx,/AI Assistant/);});
test('phase 24 styling is responsive',()=>{assert.match(css,/\.aiCenter/);assert.match(css,/\.aiHero/);assert.match(css,/@media\(max-width:650px\)/);});
''')
p=root/'package.json'; import json
pkg=json.loads(p.read_text());pkg['version']='24.0.0';pkg['scripts']['test:unit']=pkg['scripts']['test:unit'].replace('tests/bi23.test.mjs','tests/bi23.test.mjs tests/ai24.test.mjs');pkg['scripts']['test:ai']='node --test tests/ai24.test.mjs';p.write_text(json.dumps(pkg,ensure_ascii=False,indent=2)+'\n')
(root/'README-PHASE24.md').write_text('''# Ashkan Estate — Phase 24\n\n## AI-Powered Real Estate Intelligence\n\nAdded an explainable, provider-agnostic decision-support layer for:\n- Lead scoring\n- Comparable-property valuation\n- Price anomaly detection\n- Customer churn risk\n- Admin natural-language analytics assistant\n\nThe current implementation uses deterministic local rules and PostgreSQL data. It does not claim to be a certified valuation model, fraud detector, credit model, or autonomous AI decision-maker.\n\n### APIs\n- GET `/api/admin/ai/overview`\n- GET `/api/ai/property-valuation?propertyId=...`\n- GET `/api/ai/assistant?q=...`\n\n### Production boundary\nAn external LLM provider can be added later behind a provider abstraction. No provider secret is bundled in this release.\n''')
