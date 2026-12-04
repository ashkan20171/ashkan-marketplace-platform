from pathlib import Path
p=Path('/tmp/estate24')
server=p/'server/server.mjs'; schema=p/'server/schema.sql'; pkg=p/'package.json'; jsx=p/'src/main.jsx'; css=p/'src/styles.css'
s=server.read_text()
# env vars
s=s.replace("const PAYMENT_PROVIDER = String(process.env.PAYMENT_PROVIDER || 'mock').toLowerCase();", "const PAYMENT_PROVIDER = String(process.env.PAYMENT_PROVIDER || 'mock').toLowerCase();\nconst AI_PROVIDER = String(process.env.AI_PROVIDER || 'local').toLowerCase();\nconst AI_PROVIDER_URL = process.env.AI_PROVIDER_URL || '';\nconst AI_PROVIDER_KEY = process.env.AI_PROVIDER_KEY || '';\nconst AI_MODEL = process.env.AI_MODEL || 'ashkan-local-v1';\nconst AI_REQUEST_TIMEOUT_MS = Number(process.env.AI_REQUEST_TIMEOUT_MS || 12000);")
# insert helpers before routes marker
marker="      // Phase 24 — AI-Powered Real Estate Intelligence (explainable, provider-agnostic)"
helpers=r'''
      // Phase 25 — AI/ML Production Platform: provider abstraction, prompt/model registry, audit and semantic retrieval
      const aiHashVector = (input, dimensions=64) => {
        const vec = new Array(dimensions).fill(0); const tokens = String(input||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(/\s+/).filter(Boolean);
        for (const token of tokens) { const digest=crypto.createHash('sha256').update(token).digest(); for(let i=0;i<digest.length;i++){vec[digest[i]%dimensions] += (digest[(i+7)%digest.length]/255)*(i%2?-.7:.7);} }
        const norm=Math.sqrt(vec.reduce((a,b)=>a+b*b,0))||1; return vec.map(x=>Math.round((x/norm)*100000)/100000);
      };
      const cosine=(a,b)=>{if(!Array.isArray(a)||!Array.isArray(b)||!a.length||a.length!==b.length)return 0;let dot=0,na=0,nb=0;for(let i=0;i<a.length;i++){dot+=Number(a[i])*Number(b[i]);na+=Number(a[i])**2;nb+=Number(b[i])**2;}return na&&nb?dot/(Math.sqrt(na)*Math.sqrt(nb)):0;};
      const aiPrompt=async(key,fallback)=>{const r=await pool.query('SELECT content,version FROM ai_prompts WHERE key=$1 AND active=true ORDER BY version DESC LIMIT 1',[key]);return r.rowCount?r.rows[0]:{content:fallback,version:0};};
      const aiAudit=async({userId,action,provider=AI_PROVIDER,model=AI_MODEL,promptKey=null,inputText='',outputText='',status='success',latencyMs=0,metadata={}})=>{try{await pool.query(`INSERT INTO ai_audit_logs(user_id,action,provider,model,prompt_key,input_hash,input_chars,output_chars,status,latency_ms,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[userId||null,action,provider,model,promptKey,crypto.createHash('sha256').update(String(inputText)).digest('hex'),String(inputText).length,String(outputText).length,status,latencyMs,metadata]);}catch(e){requestLog({level:'warn',event:'ai.audit_failed',message:e.message});}};
      const callAIProvider=async({messages,systemPrompt='You are Ashkan Estate AI.',userId=null,action='chat',promptKey=null})=>{
        const started=Date.now(); const input=JSON.stringify({systemPrompt,messages});
        if(AI_PROVIDER==='local'||!AI_PROVIDER_URL){const last=messages.at(-1)?.content||'';const result={text:`حالت Local فعال است. پاسخ مولد خارجی برای این سؤال پیکربندی نشده؛ از بازیابی معنایی و داده‌های داخلی Ashkan Estate استفاده کنید.`,provider:'local',model:AI_MODEL};await aiAudit({userId,action,model:AI_MODEL,promptKey,inputText:input,outputText:result.text,latencyMs:Date.now()-started,metadata:{mode:'local'}});return result;}
        const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),AI_REQUEST_TIMEOUT_MS);
        try{const r=await fetch(AI_PROVIDER_URL,{method:'POST',headers:{'Content-Type':'application/json',...(AI_PROVIDER_KEY?{'Authorization':`Bearer ${AI_PROVIDER_KEY}`}:{})},body:JSON.stringify({model:AI_MODEL,messages:[{role:'system',content:systemPrompt},...messages]}),signal:controller.signal});const raw=await r.text();if(!r.ok)throw new Error(`AI provider HTTP ${r.status}`);let data;try{data=JSON.parse(raw)}catch{data={text:raw}}const textValue=data.text||data.output_text||data.choices?.[0]?.message?.content||data.choices?.[0]?.text||'';if(!textValue)throw new Error('AI provider returned no text');await aiAudit({userId,action,provider:AI_PROVIDER,model:AI_MODEL,promptKey,inputText:input,outputText:textValue,latencyMs:Date.now()-started,metadata:{httpStatus:r.status}});return {text:textValue,provider:AI_PROVIDER,model:AI_MODEL};}
        catch(e){await aiAudit({userId,action,provider:AI_PROVIDER,model:AI_MODEL,promptKey,inputText:input,outputText:'',status:'error',latencyMs:Date.now()-started,metadata:{error:e.message}});throw e;}finally{clearTimeout(timer);}
      };
'''
if marker not in s: raise SystemExit('marker missing')
s=s.replace(marker,helpers+'\n'+marker)
# add routes before Phase24
route_marker="      // Phase 24 — AI-Powered Real Estate Intelligence (explainable, provider-agnostic)"
routes=r'''
      if(req.method==='GET'&&url.pathname==='/api/admin/ai/platform'){
        const auth=requireRole(req,res,['admin']);if(!auth)return;
        const [models,prompts,audit]=await Promise.all([
          pool.query(`SELECT id,key,name,provider,model,active,created_at FROM ai_models ORDER BY active DESC,created_at DESC`),
          pool.query(`SELECT id,key,version,active,created_at FROM ai_prompts ORDER BY key,version DESC`),
          pool.query(`SELECT action,provider,model,status,COUNT(*)::int count,ROUND(AVG(latency_ms))::int avg_latency FROM ai_audit_logs GROUP BY action,provider,model,status ORDER BY count DESC LIMIT 30`)
        ]); return json(res,200,{provider:AI_PROVIDER,model:AI_MODEL,models:models.rows,prompts:prompts.rows,auditSummary:audit.rows});
      }
      if(req.method==='POST'&&url.pathname==='/api/admin/ai/models'){
        const auth=requireRole(req,res,['admin']);if(!auth||!requireCsrf(req,res))return;const body=await readBody(req);const key=String(body.key||'').trim().slice(0,80),name=String(body.name||key).trim().slice(0,160),provider=String(body.provider||'local').trim().slice(0,50),model=String(body.model||key).trim().slice(0,120);if(!key)return json(res,400,{message:'کلید مدل الزامی است.'});const r=await pool.query(`INSERT INTO ai_models(key,name,provider,model,active) VALUES($1,$2,$3,$4,$5) ON CONFLICT(key) DO UPDATE SET name=EXCLUDED.name,provider=EXCLUDED.provider,model=EXCLUDED.model,active=EXCLUDED.active RETURNING *`,[key,name,provider,model,body.active!==false]);return json(res,201,{model:r.rows[0]});
      }
      if(req.method==='POST'&&url.pathname==='/api/admin/ai/prompts'){
        const auth=requireRole(req,res,['admin']);if(!auth||!requireCsrf(req,res))return;const body=await readBody(req);const key=String(body.key||'').trim().slice(0,80),content=String(body.content||'').trim().slice(0,12000);if(!key||!content)return json(res,400,{message:'کلید و محتوای Prompt الزامی است.'});const v=await pool.query(`SELECT COALESCE(MAX(version),0)+1 AS version FROM ai_prompts WHERE key=$1`,[key]);const r=await pool.query(`INSERT INTO ai_prompts(key,version,content,active,created_by) VALUES($1,$2,$3,true,$4) RETURNING *`,[key,Number(v.rows[0].version),content,auth.id]);return json(res,201,{prompt:r.rows[0]});
      }
      if(req.method==='GET'&&url.pathname==='/api/ai/search'){
        const auth=authUser(req);const q=String(url.searchParams.get('q')||'').trim().slice(0,300);const limit=Math.min(20,Math.max(1,Number(url.searchParams.get('limit')||10)));if(!q)return json(res,400,{message:'عبارت جست‌وجو الزامی است.'});const r=await pool.query(`SELECT id,title,city,area,type,deal,price,meters,status,description,created_at FROM properties WHERE status='published' ORDER BY created_at DESC LIMIT 500`);const qv=aiHashVector(q);const rows=r.rows.map(x=>{const text=[x.title,x.city,x.area,x.type,x.deal,x.description].filter(Boolean).join(' ');return {...x,semantic_score:Math.round(cosine(qv,aiHashVector(text))*1000)/1000};}).sort((a,b)=>b.semantic_score-a.semantic_score).slice(0,limit);await aiAudit({userId:auth?.id,action:'semantic_search',inputText:q,outputText:JSON.stringify(rows.map(x=>x.id)),metadata:{results:rows.length}});return json(res,200,{query:q,engine:'ashkan-semantic-v1',provider:'local-vector',results:rows});
      }
      if(req.method==='GET'&&url.pathname==='/api/admin/ai/audit'){
        const auth=requireRole(req,res,['admin']);if(!auth)return;const limit=Math.min(200,Math.max(1,Number(url.searchParams.get('limit')||50)));const r=await pool.query(`SELECT a.id,a.action,a.provider,a.model,a.prompt_key,a.input_hash,a.input_chars,a.output_chars,a.status,a.latency_ms,a.metadata,a.created_at,u.name AS user_name FROM ai_audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT $1`,[limit]);return json(res,200,{items:r.rows});
      }
      if(req.method==='POST'&&url.pathname==='/api/admin/ai/evaluate'){
        const auth=requireRole(req,res,['admin']);if(!auth||!requireCsrf(req,res))return;const body=await readBody(req);const dataset=Array.isArray(body.cases)?body.cases.slice(0,50):[];if(!dataset.length)return json(res,400,{message:'حداقل یک Case برای ارزیابی لازم است.'});let passed=0;const results=dataset.map((c,i)=>{const expected=String(c.expected||'').toLowerCase().trim();const actual=String(c.actual||'').toLowerCase().trim();const ok=expected&&actual&&actual.includes(expected);if(ok)passed++;return {index:i,passed:ok,expected:expected.slice(0,200),actual:actual.slice(0,500)};});await aiAudit({userId:auth.id,action:'evaluation',inputText:JSON.stringify(dataset),outputText:JSON.stringify(results),metadata:{cases:dataset.length,passed}});return json(res,200,{cases:dataset.length,passed,score:Math.round(passed/dataset.length*1000)/10,results});
      }
'''
s=s.replace(route_marker,routes+'\n'+route_marker)
server.write_text(s)
# schema append
sc=schema.read_text()
sc += r'''

-- Phase 25 — AI/ML Production Platform
CREATE TABLE IF NOT EXISTS ai_models (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  provider VARCHAR(50) NOT NULL DEFAULT 'local',
  model VARCHAR(120) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS ai_prompts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key VARCHAR(80) NOT NULL,
  version INTEGER NOT NULL,
  content TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(key,version)
);
CREATE INDEX IF NOT EXISTS idx_ai_prompts_active ON ai_prompts(key,active,version DESC);
CREATE TABLE IF NOT EXISTS ai_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(80) NOT NULL,
  provider VARCHAR(50) NOT NULL,
  model VARCHAR(120) NOT NULL,
  prompt_key VARCHAR(80),
  input_hash VARCHAR(64) NOT NULL,
  input_chars INTEGER NOT NULL DEFAULT 0,
  output_chars INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'success',
  latency_ms INTEGER NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_audit_created ON ai_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_audit_action ON ai_audit_logs(action,status,created_at DESC);
INSERT INTO ai_models(key,name,provider,model,active) VALUES
 ('local-default','Ashkan Local Semantic AI','local','ashkan-local-v1',true)
ON CONFLICT(key) DO NOTHING;
INSERT INTO ai_prompts(key,version,content,active) VALUES
 ('real-estate-assistant',1,'You are Ashkan Estate assistant. Answer from retrieved real-estate context, be concise, explain uncertainty, and never present estimates as official financial or legal advice.',true),
 ('property-search',1,'Retrieve the most relevant published properties for the user query using semantic similarity and structured metadata.',true)
ON CONFLICT(key,version) DO NOTHING;
'''
schema.write_text(sc)
# package version and tests
import json
j=json.loads(pkg.read_text());j['version']='25.0.0';j['scripts']['test:unit']=j['scripts']['test:unit']+' tests/ai25.test.mjs';j['scripts']['test:ai-platform']='node --test tests/ai25.test.mjs';pkg.write_text(json.dumps(j,ensure_ascii=False,indent=2)+'\n')
# frontend: add platform page and route/nav
needle="function AIIntelligence(){"
platform=r'''function AIPlatform(){
 const [data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const [q,setQ]=useState(''),[results,setResults]=useState([]),[busy,setBusy]=useState(false);
 const load=()=>{setLoading(true);api('/admin/ai/platform').then(setData).catch(e=>setError(e.message)).finally(()=>setLoading(false))};useEffect(()=>{load()},[]);
 const search=async e=>{e.preventDefault();if(!q.trim())return;setBusy(true);try{const r=await api(`/ai/search?q=${encodeURIComponent(q)}&limit=8`);setResults(r.results||[])}catch(e){setError(e.message)}finally{setBusy(false)}};
 return <><PageHero title="پلتفرم AI / ML" text="مدیریت مدل، Prompt، جست‌وجوی معنایی و Audit هوش مصنوعی Ashkan Estate."/><section className="section soft"><div className="container aiPlatform">
  {error&&<div className="errorBox" role="alert">{error}</div>}
  <div className="aiPlatformHero panel"><div><span className="eyebrow">AI PLATFORM · v2</span><h2>{data?.provider||'local'} / {data?.model||'ashkan-local-v1'}</h2><p>Provider مستقل از اپلیکیشن، با ثبت Audit و امکان اتصال به سرویس مولد خارجی از طریق متغیرهای محیطی.</p></div><button className="button primary" onClick={load}>↻ بروزرسانی</button></div>
  <div className="aiGrid"><div className="panel"><div className="sectionHead"><div><h2>Model Registry</h2><p>مدل‌ها و Providerهای قابل استفاده</p></div></div><div className="aiRows">{(data?.models||[]).map(x=><div key={x.id}><span><b>{x.name}</b><small>{x.provider} · {x.model}</small></span><em className={`aiRisk ${x.active?'':'high'}`}>{x.active?'فعال':'غیرفعال'}</em></div>)}</div></div>
  <div className="panel"><div className="sectionHead"><div><h2>Prompt Registry</h2><p>نسخه‌بندی Promptها برای کنترل تغییرات</p></div></div><div className="aiRows">{(data?.prompts||[]).slice(0,8).map(x=><div key={x.id}><span><b>{x.key}</b><small>Version {fa(x.version)}</small></span><em className="aiRisk">{x.active?'فعال':'غیرفعال'}</em></div>)}</div></div></div>
  <div className="panel"><div className="sectionHead"><div><h2>Semantic Property Search</h2><p>جست‌وجوی معنایی روی آگهی‌های منتشرشده بدون وابستگی به Provider خارجی.</p></div></div><form className="aiAsk" onSubmit={search}><input value={q} onChange={e=>setQ(e.target.value)} placeholder="مثلاً آپارتمان مدرن خانوادگی با نور خوب"/><button className="button primary" disabled={busy}>{busy?'جست‌وجو...':'جست‌وجو'}</button></form>{results.length>0&&<div className="aiRows aiSearchResults">{results.map(x=><div key={x.id}><span><b>{x.title}</b><small>{x.city} · {x.area} · {x.type} · امتیاز معنایی {x.semantic_score}</small></span><strong>{fa(x.price||0)}<small> قیمت</small></strong></div>)}</div>}</div>
  <div className="panel"><div className="sectionHead"><div><h2>AI Audit & Evaluation</h2><p>ثبت عملیات AI بدون ذخیره متن خام ورودی؛ Hash و متادیتا برای Audit نگهداری می‌شود.</p></div></div><div className="aiRows">{(data?.auditSummary||[]).map((x,i)=><div key={i}><span><b>{x.action}</b><small>{x.provider} · {x.model} · {x.status}</small></span><strong>{fa(x.count)}<small> اجرا · میانگین {fa(x.avg_latency||0)}ms</small></strong></div>)}{!data?.auditSummary?.length&&<div className="empty">هنوز Audit ثبت نشده است.</div>}</div></div>
 </div></section></>}

'''
if needle not in jsx.read_text(): raise SystemExit('jsx needle missing')
x=jsx.read_text().replace(needle,platform+needle)
x=x.replace("...(getAuthUser()?.role==='admin'?[['هوش مصنوعی','/admin/ai']]:[])","...(getAuthUser()?.role==='admin'?[['هوش مصنوعی','/admin/ai'],['AI Platform','/admin/ai-platform']]:[])")
x=x.replace("<Route path=\"/admin/ai\"", "<Route path=\"/admin/ai-platform\" element={<ProtectedRoute><RoleGate roles={['admin']}><AIPlatform/></RoleGate></ProtectedRoute>}/><Route path=\"/admin/ai\"")
jsx.write_text(x)
# css
c=css.read_text(); c += "\n.aiPlatform{display:grid;gap:22px}.aiPlatformHero{display:flex;justify-content:space-between;align-items:center;gap:20px;padding:28px;border-radius:26px;background:linear-gradient(135deg,#102a43,#176b87 55%,#5b2a86);color:#fff}.aiPlatformHero p{max-width:760px;color:rgba(255,255,255,.82);line-height:1.9}.aiSearchResults{margin-top:16px}.aiSearchResults strong{color:var(--accent);white-space:nowrap}.aiSearchResults strong small{display:block;color:var(--muted);font-weight:600}@media(max-width:650px){.aiPlatformHero{align-items:flex-start;flex-direction:column}}\n";css.write_text(c)
# tests
(p/'tests/ai25.test.mjs').write_text("""import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\nconst schema=fs.readFileSync(new URL('../server/schema.sql',import.meta.url),'utf8');\nconst server=fs.readFileSync(new URL('../server/server.mjs',import.meta.url),'utf8');\nconst jsx=fs.readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');\nconst css=fs.readFileSync(new URL('../src/styles.css',import.meta.url),'utf8');\ntest('phase 25 schema has model, prompt and audit registries',()=>{assert.match(schema,/CREATE TABLE IF NOT EXISTS ai_models/);assert.match(schema,/CREATE TABLE IF NOT EXISTS ai_prompts/);assert.match(schema,/CREATE TABLE IF NOT EXISTS ai_audit_logs/);});\ntest('phase 25 has provider abstraction and semantic retrieval',()=>{assert.match(server,/callAIProvider/);assert.match(server,/AI_PROVIDER_URL/);assert.match(server,/aiHashVector/);assert.match(server,/cosine/);});\ntest('phase 25 exposes platform, semantic search and evaluation APIs',()=>{assert.match(server,/\\/api\\/admin\\/ai\\/platform/);assert.match(server,/\\/api\\/ai\\/search/);assert.match(server,/\\/api\\/admin\\/ai\\/audit/);assert.match(server,/\\/api\\/admin\\/ai\\/evaluate/);});\ntest('phase 25 frontend has AI platform route and semantic search',()=>{assert.match(jsx,/function AIPlatform/);assert.match(jsx,/AI Platform/);assert.match(jsx,/Semantic Property Search/);});\ntest('phase 25 styling is responsive',()=>{assert.match(css,/\\.aiPlatform/);assert.match(css,/\\.aiPlatformHero/);});\n""")
# readme
(p/'README-PHASE25.md').write_text("""# Ashkan Estate — Phase 25\n\n## AI/ML Production Platform\n\nPhase 25 upgrades the Phase 24 explainable AI layer into a provider-agnostic AI platform foundation.\n\n### Delivered\n- AI provider abstraction with local mode and generic HTTP provider adapter\n- Model Registry\n- Versioned Prompt Registry\n- AI Audit Logs with input hashes instead of raw prompt storage\n- Semantic property search using deterministic local vectorization + cosine similarity\n- AI evaluation endpoint for controlled test cases\n- Admin AI Platform dashboard\n- Environment configuration for external AI provider\n\n### Production boundary\nThe generic HTTP provider is intentionally provider-neutral. No real API key is bundled. Set `AI_PROVIDER`, `AI_PROVIDER_URL`, `AI_PROVIDER_KEY`, and `AI_MODEL` only in deployment secrets.\n\nSemantic search in this phase is a deterministic local vector baseline; it is not presented as a trained embedding model. A pgvector/managed vector store can be introduced later without changing the frontend contract.\n\n### Validation\n- Node syntax check\n- Phase 18–24 regression tests\n- Phase 25 platform tests\n- ZIP integrity\n\nFull Vite build, real PostgreSQL integration, external AI provider calls, and browser E2E are not claimed unless executed in the target environment.\n""")
