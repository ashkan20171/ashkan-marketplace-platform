from pathlib import Path
p=Path('/tmp/estate27')
server=p/'server/server.mjs'; s=server.read_text()
marker='      // Phase 25 — AI/ML Production Platform: provider abstraction, prompt/model registry, audit and semantic retrieval\n'
insert=r'''      // Phase 28 — AI Agents & Autonomous Real Estate Copilot: permissioned tools, plans, runs and audited actions
      const agentToolCatalog={
        get_lead:{description:'دریافت اطلاعات Lead و وضعیت پیگیری',mutating:false,roles:['agent','admin']},
        recommend_properties:{description:'پیدا کردن املاک مناسب برای یک Lead بر اساس داده‌های ساختاری و معنایی',mutating:false,roles:['agent','admin']},
        summarize_crm:{description:'خلاصه‌سازی Leadها، Viewingها، Taskها و Dealهای مرتبط',mutating:false,roles:['agent','admin']},
        analyze_deal:{description:'تحلیل وضعیت Deal و ریسک‌های عملیاتی',mutating:false,roles:['agent','admin']},
        create_task:{description:'ایجاد Task پیگیری برای Agent',mutating:true,roles:['agent','admin']},
        draft_message:{description:'تهیه متن پیشنهادی برای پیام مشتری بدون ارسال خودکار',mutating:false,roles:['agent','admin']}
      };
      const requireAgentRole=(req,res)=>{const a=requireRole(req,res,['agent','admin']);return a;};
      const runCopilotTool=async({tool,input,auth,execute=false})=>{
        const spec=agentToolCatalog[tool]; if(!spec) throw new Error('ابزار AI ناشناخته است.');
        if(!spec.roles.includes(auth.role)) throw new Error('سطح دسترسی برای این ابزار کافی نیست.');
        const leadId=String(input.leadId||'').trim();
        if(tool==='get_lead'){
          if(!leadId)throw new Error('leadId الزامی است.');
          const r=await pool.query(`SELECT l.id,l.name,l.email,l.phone,l.status,l.source,l.notes,l.created_at,l.updated_at,l.property_id,l.agent_id,p.title AS property_title,p.city,p.area,p.type,p.deal,p.price,p.meters,(SELECT COUNT(*) FROM lead_activities la WHERE la.lead_id=l.id)::int AS activities,(SELECT COUNT(*) FROM viewings v WHERE v.lead_id=l.id AND v.status IN ('scheduled','confirmed'))::int AS upcoming_viewings FROM leads l LEFT JOIN properties p ON p.id=l.property_id WHERE l.id=$1 AND ($2='admin' OR l.agent_id=$3)`,[leadId,auth.role,auth.id]); if(!r.rowCount)throw new Error('Lead پیدا نشد یا دسترسی ندارید.'); return {tool,readOnly:true,data:r.rows[0]};
        }
        if(tool==='recommend_properties'){
          if(!leadId)throw new Error('leadId الزامی است.');
          const lr=await pool.query(`SELECT l.id,l.property_id,p.city,p.area,p.type,p.deal,p.price,p.meters FROM leads l LEFT JOIN properties p ON p.id=l.property_id WHERE l.id=$1 AND ($2='admin' OR l.agent_id=$3)`,[leadId,auth.role,auth.id]); if(!lr.rowCount)throw new Error('Lead پیدا نشد یا دسترسی ندارید.'); const l=lr.rows[0];
          const q=await pool.query(`SELECT id,title,city,area,type,deal,price,meters,description,created_at FROM properties WHERE status='published' AND ($1::text IS NULL OR city=$1) ORDER BY CASE WHEN type=$2 THEN 0 ELSE 1 END, ABS(COALESCE(meters,0)-COALESCE($3,meters)), created_at DESC LIMIT 8`,[l.city||null,l.type||'',l.meters||0]); return {tool,readOnly:true,data:q.rows};
        }
        if(tool==='summarize_crm'){
          if(!leadId)throw new Error('leadId الزامی است.');
          const [l,a,v,t,d]=await Promise.all([
            pool.query(`SELECT id,name,status,source,notes,created_at,updated_at FROM leads WHERE id=$1 AND ($2='admin' OR agent_id=$3)`,[leadId,auth.role,auth.id]),
            pool.query(`SELECT id,activity_type,notes,created_at FROM lead_activities WHERE lead_id=$1 ORDER BY created_at DESC LIMIT 12`,[leadId]),
            pool.query(`SELECT id,scheduled_at,status,notes FROM viewings WHERE lead_id=$1 ORDER BY scheduled_at DESC LIMIT 8`,[leadId]),
            pool.query(`SELECT id,title,status,due_at,priority FROM crm_tasks WHERE lead_id=$1 ORDER BY due_at NULLS LAST LIMIT 8`,[leadId]),
            pool.query(`SELECT id,stage,amount,updated_at FROM deals WHERE lead_id=$1 ORDER BY updated_at DESC LIMIT 8`,[leadId])
          ]); if(!l.rowCount)throw new Error('Lead پیدا نشد یا دسترسی ندارید.'); return {tool,readOnly:true,data:{lead:l.rows[0],activities:a.rows,viewings:v.rows,tasks:t.rows,deals:d.rows}};
        }
        if(tool==='analyze_deal'){
          const dealId=String(input.dealId||'').trim(); if(!dealId)throw new Error('dealId الزامی است.');
          const r=await pool.query(`SELECT d.*,l.name AS lead_name,l.agent_id,p.title AS property_title,p.city,p.price FROM deals d LEFT JOIN leads l ON l.id=d.lead_id LEFT JOIN properties p ON p.id=d.property_id WHERE d.id=$1 AND ($2='admin' OR l.agent_id=$3)`,[dealId,auth.role,auth.id]); if(!r.rowCount)throw new Error('Deal پیدا نشد یا دسترسی ندارید.'); const d=r.rows[0]; const age=Math.max(0,(Date.now()-new Date(d.updated_at||d.created_at).getTime())/86400000); const risk=age>21?'high':age>10?'medium':'low'; return {tool,readOnly:true,data:{deal:d,risk,riskScore:Math.min(100,Math.round(age/30*100)),reason:risk==='high'?'عدم تغییر طولانی وضعیت Deal':risk==='medium'?'نیازمند پیگیری نزدیک':'وضعیت اخیر به‌روزرسانی شده'}};
        }
        if(tool==='create_task'){
          if(!execute) return {tool,readOnly:false,requiresConfirmation:true,proposal:{title:String(input.title||'پیگیری Lead').slice(0,160),description:String(input.description||'پیگیری پیشنهادی توسط AI Copilot').slice(0,1000),priority:['low','medium','high','urgent'].includes(input.priority)?input.priority:'medium',due_at:input.due_at||null,lead_id:leadId||null,agent_id:auth.id}};
          const title=String(input.title||'پیگیری Lead').trim().slice(0,160); if(!title)throw new Error('عنوان Task الزامی است.'); const r=await pool.query(`INSERT INTO crm_tasks(title,description,status,priority,due_at,lead_id,agent_id,created_at,updated_at) VALUES($1,$2,'pending',$3,$4,$5,$6,NOW(),NOW()) RETURNING *`,[title,String(input.description||'').slice(0,1000),['low','medium','high','urgent'].includes(input.priority)?input.priority:'medium',input.due_at||null,leadId||null,auth.id]); return {tool,mutating:true,data:r.rows[0]};
        }
        if(tool==='draft_message'){
          if(!leadId)throw new Error('leadId الزامی است.'); const r=await pool.query(`SELECT l.name,l.status,p.title AS property_title,p.city,p.area,p.type,p.deal FROM leads l LEFT JOIN properties p ON p.id=l.property_id WHERE l.id=$1 AND ($2='admin' OR l.agent_id=$3)`,[leadId,auth.role,auth.id]); if(!r.rowCount)throw new Error('Lead پیدا نشد یا دسترسی ندارید.'); const x=r.rows[0]; const message=`سلام ${x.name||''}، وقت بخیر. در ادامه پیگیری ملک ${x.property_title||'مورد موردنظر'} در ${x.city||'منطقه موردنظر'}، اگر هنوز تمایل دارید خوشحال می‌شویم زمان مناسب برای تماس یا بازدید را هماهنگ کنیم.`; return {tool,readOnly:true,data:{message,disclaimer:'این متن فقط پیش‌نویس است و بدون تأیید کاربر ارسال نمی‌شود.'}};
        }
      };
      if(req.method==='GET'&&url.pathname==='/api/admin/ai/copilot/overview'){
        const auth=requireAgentRole(req,res); if(!auth)return; const [runs,tasks]=await Promise.all([pool.query(`SELECT id,mode,status,tool_count,executed_actions,latency_ms,created_at FROM ai_agent_runs WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20`,[auth.id]),pool.query(`SELECT id,title,status,priority,due_at,lead_id,agent_id,created_at FROM crm_tasks WHERE agent_id=$1 ORDER BY created_at DESC LIMIT 20`,[auth.id])]); return json(res,200,{tools:Object.entries(agentToolCatalog).map(([key,v])=>({key,...v,allowed:v.roles.includes(auth.role)})),runs:runs.rows,tasks:tasks.rows});
      }
      if(req.method==='POST'&&url.pathname==='/api/ai/copilot'){
        const auth=requireAgentRole(req,res); if(!auth||!requireCsrf(req,res))return; const body=await readBody(req); const question=String(body.question||'').trim().slice(0,1200); const mode=body.mode==='execute'?'execute':'plan'; const requested=Array.isArray(body.tools)?body.tools.slice(0,6).map(String):[]; if(!question&&!requested.length)return json(res,400,{message:'سؤال یا ابزار AI الزامی است.'});
        const run=await pool.query(`INSERT INTO ai_agent_runs(user_id,mode,status,question,tool_count,executed_actions,metadata) VALUES($1,$2,'running', $3,$4,0,$5) RETURNING id`,[auth.id,mode,question,requested.length,JSON.stringify({requestedTools:requested})]); const runId=run.rows[0].id; const started=Date.now(); let results=[]; let errors=[]; for(const tool of requested){try{const input=body.inputs?.[tool]||{}; results.push(await runCopilotTool({tool,input,auth,execute:mode==='execute'}));}catch(e){errors.push({tool,message:e.message});}}
        let answer=''; if(question){try{const prompt=await aiPrompt('copilot','You are Ashkan Estate Copilot. Use only supplied tool results. Never claim an action was completed unless the tool result confirms it.'); const context=JSON.stringify(results).slice(0,12000); const out=await callAIProvider({userId:auth.id,action:'copilot',promptKey:'copilot',systemPrompt:prompt.content,messages:[{role:'user',content:`Question: ${question}\nTool results: ${context}\nErrors: ${JSON.stringify(errors)}`}]}); answer=out.text;}catch(e){answer='Copilot در حالت Local/بدون Provider مولد فعال است. نتایج ابزارها در ادامه نمایش داده شده‌اند.';}}
        await pool.query(`UPDATE ai_agent_runs SET status='completed',tool_count=$1,executed_actions=$2,latency_ms=$3,answer=$4,results=$5,error=$6,updated_at=NOW() WHERE id=$7`,[requested.length,results.filter(x=>x.mutating).length,Date.now()-started,answer,JSON.stringify(results),errors.length?JSON.stringify(errors):null,runId]); await aiAudit({userId:auth.id,action:'copilot_run',inputText:question,outputText:answer,metadata:{runId,mode,tools:requested,errors:errors.length}}); return json(res,200,{runId,mode,answer,results,errors});
      }
      if(req.method==='POST'&&url.pathname==='/api/ai/copilot/task'){
        const auth=requireAgentRole(req,res); if(!auth||!requireCsrf(req,res))return; const body=await readBody(req); const result=await runCopilotTool({tool:'create_task',input:body,auth,execute:true}); await aiAudit({userId:auth.id,action:'copilot_task_created',inputText:JSON.stringify(body),outputText:JSON.stringify(result.data),metadata:{taskId:result.data.id}}); return json(res,201,result);
      }

'''
if marker not in s: raise SystemExit('marker missing')
s=s.replace(marker,insert+marker,1)
server.write_text(s)

schema=p/'server/schema.sql'; ss=schema.read_text(); schema_marker='-- Phase 27 — Real AI Embeddings, Hybrid Search & Background Jobs\n'
schema_add=r'''-- Phase 28 — AI Agents & Autonomous Real Estate Copilot
CREATE TABLE IF NOT EXISTS ai_agent_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  mode VARCHAR(20) NOT NULL DEFAULT 'plan' CHECK (mode IN ('plan','execute')),
  status VARCHAR(20) NOT NULL DEFAULT 'running' CHECK (status IN ('running','completed','failed')),
  question TEXT NOT NULL DEFAULT '',
  tool_count INTEGER NOT NULL DEFAULT 0,
  executed_actions INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  answer TEXT NOT NULL DEFAULT '',
  results JSONB NOT NULL DEFAULT '[]'::jsonb,
  error TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_user_created ON ai_agent_runs(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_status_created ON ai_agent_runs(status,created_at DESC);
INSERT INTO ai_prompts(key,version,content,active) VALUES
 ('copilot',1,'You are Ashkan Estate Copilot. Use only supplied tool results. Never claim an action was completed unless the tool result confirms it. Never send messages or perform external communication. Explain uncertainty and keep financial/legal claims cautious.',true)
ON CONFLICT(key,version) DO NOTHING;

'''
if schema_marker not in ss: raise SystemExit('schema marker missing')
ss=ss.replace(schema_marker,schema_add+schema_marker,1); schema.write_text(ss)

# env
for fn in ['.env.example','.env.production.example']:
    ep=p/fn; t=ep.read_text();
    if 'AI_COPILOT' not in t: t += '\n# Phase 28 — AI Real Estate Copilot\nAI_COPILOT_MAX_TOOLS=6\nAI_COPILOT_TIMEOUT_MS=12000\n'; ep.write_text(t)

# frontend add component before AIPlatform
fp=p/'src/main.jsx'; f=fp.read_text(); marker='function AIPlatform(){\n'
comp=r'''function AICopilot(){
 const [overview,setOverview]=useState(null),[question,setQuestion]=useState(''),[leadId,setLeadId]=useState(''),[dealId,setDealId]=useState(''),[mode,setMode]=useState('plan'),[selected,setSelected]=useState(['get_lead','recommend_properties','summarize_crm','draft_message']),[result,setResult]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const load=()=>api('/admin/ai/copilot/overview').then(setOverview).catch(e=>setError(e.message)); useEffect(()=>{load()},[]);
 const toggle=k=>setSelected(x=>x.includes(k)?x.filter(y=>y!==k):[...x,k].slice(0,6));
 const run=async e=>{e.preventDefault();setBusy(true);setError('');try{const inputs={get_lead:{leadId},recommend_properties:{leadId},summarize_crm:{leadId},analyze_deal:{dealId},create_task:{leadId,title:'پیگیری پیشنهادی Copilot',priority:'medium'},draft_message:{leadId}};setResult(await api('/ai/copilot',{method:'POST',body:{question,mode,tools:selected,inputs}}));load()}catch(e){setError(e.message)}finally{setBusy(false)}};
 const createTask=async()=>{if(!result?.results)return;const proposal=result.results.find(x=>x.tool==='create_task')?.proposal;if(!proposal)return;try{const r=await api('/ai/copilot/task',{method:'POST',body:proposal});setResult({...result,taskCreated:r.data});load()}catch(e){setError(e.message)}};
 return <><PageHero title="AI Real Estate Copilot" text="دستیار عملیاتی املاک اشکان برای تحلیل CRM، پیشنهاد ملک و ساخت برنامه پیگیری با Permission و Audit."/><section className="section soft"><div className="container copilotPage">{error&&<div className="errorBox" role="alert">{error}</div>}
 <div className="copilotHero panel"><div><span className="eyebrow">AI AGENT · PHASE 28</span><h2>از سؤال تا برنامه اقدام</h2><p>Copilot فقط ابزارهای مجاز را اجرا می‌کند. عملیات تغییردهنده داده نیازمند تأیید صریح است و ارسال پیام به مشتری به‌صورت خودکار انجام نمی‌شود.</p></div><div className="copilotBadge">{fa(selected.length)} ابزار انتخاب‌شده</div></div>
 <div className="copilotGrid"><div className="panel"><div className="sectionHead"><div><h2>اجرای Copilot</h2><p>شناسه Lead یا Deal را در صورت نیاز وارد کنید.</p></div></div><form className="copilotForm" onSubmit={run}><label>Lead ID<input value={leadId} onChange={e=>setLeadId(e.target.value)} placeholder="UUID Lead"/></label><label>Deal ID<input value={dealId} onChange={e=>setDealId(e.target.value)} placeholder="UUID Deal"/></label><label className="full">درخواست شما<textarea rows="4" value={question} onChange={e=>setQuestion(e.target.value)} placeholder="مثلاً این Lead را تحلیل کن و سه اقدام بعدی را پیشنهاد بده."/></label><label>حالت اجرا<select value={mode} onChange={e=>setMode(e.target.value)}><option value="plan">Plan — بدون اجرای عملیات تغییردهنده</option><option value="execute">Execute — فقط عملیات مجاز</option></select></label><div className="toolPicker full">{(overview?.tools||[]).map(t=><button type="button" key={t.key} className={selected.includes(t.key)?'toolChip active':'toolChip'} onClick={()=>toggle(t.key)} disabled={!t.allowed}>{t.allowed?'✓':'×'} {t.key}<small>{t.description}</small></button>)}</div><button className="button primary" disabled={busy}>{busy?'در حال اجرای Copilot...':'اجرای Copilot'}</button></form></div>
 <div className="panel"><div className="sectionHead"><div><h2>نتیجه</h2><p>پاسخ، ابزارهای اجراشده و پیشنهادهای قابل تأیید.</p></div></div>{result?<><div className="copilotAnswer">{result.answer||'نتیجه ابزارها آماده است.'}</div><div className="aiRows">{(result.results||[]).map((x,i)=><div key={i}><span><b>{x.tool}</b><small>{x.readOnly?'Read-only':'Action'} · {x.requiresConfirmation?'نیازمند تأیید':''}</small></span><strong>{x.data?'✓':'—'}</strong></div>)}</div>{result.results?.some(x=>x.tool==='create_task'&&x.requiresConfirmation)&&<button className="button primary" onClick={createTask}>تأیید و ایجاد Task</button>}{result.taskCreated&&<div className="noticeBox">Task ایجاد شد: <b>{result.taskCreated.title}</b></div>}</>:<div className="empty">هنوز اجرایی انجام نشده است.</div>}</div></div>
 <div className="panel"><div className="sectionHead"><div><h2>Agent Runs</h2><p>تاریخچه اجرای Copilot برای Audit و بررسی عملکرد.</p></div></div><div className="aiRows">{(overview?.runs||[]).map(r=><div key={r.id}><span><b>{r.mode} · {r.status}</b><small>{new Date(r.created_at).toLocaleString('fa-IR')} · {fa(r.tool_count)} ابزار · {fa(r.latency_ms)}ms</small></span><strong>{fa(r.executed_actions)}</strong></div>)}{!overview?.runs?.length&&<div className="empty">هنوز اجرای ثبت‌شده‌ای وجود ندارد.</div>}</div></div>
 </div></section></>}

'''
if marker not in f: raise SystemExit('frontend marker missing')
f=f.replace(marker,comp+marker,1)
route_marker='<Route path="/admin/ai-platform" element={<ProtectedRoute><RoleGate roles={[\'admin\']}><AIPlatform/></RoleGate></ProtectedRoute>}/>'
if route_marker not in f: raise SystemExit('route marker missing')
f=f.replace(route_marker,route_marker+'<Route path="/admin/copilot" element={<ProtectedRoute><RoleGate roles={[\'agent\',\'admin\']}><AICopilot/></RoleGate></ProtectedRoute>}/>',1)
nav_marker="['AI Platform','/admin/ai-platform']"
f=f.replace(nav_marker,nav_marker+",['Copilot','/admin/copilot']",1)
fp.write_text(f)

css=p/'src/styles.css'; c=css.read_text(); c += r'''

/* Phase 28 — AI Real Estate Copilot */
.copilotPage{display:grid;gap:22px}.copilotHero{display:flex;justify-content:space-between;align-items:center;gap:20px;padding:30px;border-radius:26px;background:linear-gradient(135deg,#102a43,#5b2a86 55%,#176b87);color:#fff}.copilotHero p{max-width:760px;color:rgba(255,255,255,.82);line-height:1.9}.copilotBadge{padding:10px 14px;border:1px solid rgba(255,255,255,.25);border-radius:999px;background:rgba(255,255,255,.1);white-space:nowrap}.copilotGrid{display:grid;grid-template-columns:1.1fr .9fr;gap:22px}.copilotForm{display:grid;grid-template-columns:1fr 1fr;gap:14px}.copilotForm label{display:grid;gap:6px;font-weight:700}.copilotForm input,.copilotForm textarea,.copilotForm select{width:100%;box-sizing:border-box;padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--surface);font:inherit}.copilotForm .full{grid-column:1/-1}.toolPicker{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.toolChip{text-align:right;padding:12px;border:1px solid var(--border);border-radius:14px;background:var(--surface);font:inherit;cursor:pointer}.toolChip.active{border-color:#5b2a86;background:rgba(91,42,134,.08)}.toolChip:disabled{opacity:.45;cursor:not-allowed}.toolChip small{display:block;color:var(--muted);font-size:10px;margin-top:5px;line-height:1.6}.copilotAnswer{padding:18px;border-radius:16px;background:var(--soft);line-height:2;margin-bottom:14px;white-space:pre-wrap}.copilotGrid .panel{min-width:0}@media(max-width:850px){.copilotHero,.copilotGrid{display:grid;grid-template-columns:1fr}.copilotForm{grid-template-columns:1fr}.copilotForm .full{grid-column:auto}}@media(max-width:600px){.toolPicker{grid-template-columns:1fr}.copilotHero{padding:22px}}
'''; css.write_text(c)

# package + README + tests
pkg=p/'package.json'; import json; d=json.loads(pkg.read_text()); d['version']='28.0.0'; d['scripts']['test:ai-copilot']='node --test tests/ai28.test.mjs'; d['scripts']['test:unit']=d['scripts']['test:unit']+' tests/ai28.test.mjs'; pkg.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n')
readme=p/'README-PHASE28.md'; readme.write_text('''# Ashkan Estate — Phase 28\n\n## AI Agents & Autonomous Real Estate Copilot\n\nAdded a permissioned AI Copilot for agents/admins with explicit tool selection, plan/execute modes, audited runs, CRM analysis, property recommendations, message drafting and task creation.\n\n### Tools\n- get_lead\n- recommend_properties\n- summarize_crm\n- analyze_deal\n- create_task (mutation; confirmation required in plan mode)\n- draft_message (draft only; never auto-sends)\n\n### Security boundary\n- Agent/admin role required.\n- CSRF required for mutating endpoints.\n- Tool permissions are server-side.\n- Copilot never sends customer messages automatically.\n- A mutation is not considered completed until the server returns a created record.\n- Every run and action is audited.\n\n### Endpoints\n- `GET /api/admin/ai/copilot/overview`\n- `POST /api/ai/copilot`\n- `POST /api/ai/copilot/task`\n\n### Production boundary\nThe orchestration layer is provider-agnostic. External model use requires real provider credentials and production evaluation.\n''')

test=p/'tests/ai28.test.mjs'; test.write_text('''import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\nimport path from 'node:path';\nconst root=path.resolve(new URL('..',import.meta.url).pathname);\nconst server=fs.readFileSync(path.join(root,'server','server.mjs'),'utf8');\nconst schema=fs.readFileSync(path.join(root,'server','schema.sql'),'utf8');\nconst jsx=fs.readFileSync(path.join(root,'src','main.jsx'),'utf8');\nconst css=fs.readFileSync(path.join(root,'src','styles.css'),'utf8');\ntest('phase 28 copilot endpoints exist',()=>{assert.match(server,/\/api\/ai\/copilot/);assert.match(server,/\/api\/admin\/ai\/copilot\/overview/);assert.match(server,/\/api\/ai\/copilot\/task/);});\ntest('phase 28 permissioned tools exist',()=>{for(const x of ['get_lead','recommend_properties','summarize_crm','analyze_deal','create_task','draft_message'])assert.match(server,new RegExp(x));assert.match(server,/requireAgentRole/);});\ntest('phase 28 audit and run persistence exist',()=>{assert.match(schema,/CREATE TABLE IF NOT EXISTS ai_agent_runs/);assert.match(server,/ai_agent_runs/);assert.match(server,/copilot_run/);});\ntest('phase 28 frontend copilot exists',()=>{assert.match(jsx,/function AICopilot/);assert.match(jsx,/\/admin\/copilot/);assert.match(jsx,/تأیید و ایجاد Task/);});\ntest('phase 28 css exists',()=>{assert.match(css,/\.copilotPage/);assert.match(css,/\.toolChip/);});\n''')
