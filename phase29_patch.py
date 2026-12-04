from pathlib import Path
p=Path('/tmp/estate28')
jsx=p/'src/main.jsx'
s=jsx.read_text(encoding='utf-8')
# Fix known malformed JSX by making self-closing tags explicit and reformatting FinanceCenter closing area.
s=s.replace('<i style={{height:`${Math.max(8,Math.min(100,(Number(x.net_revenue||0)/Math.max(1,...(data.monthly||[]).map(m=>Number(m.net_revenue||0))))*100))}%`}}/>','<i style={{height:`${Math.max(8,Math.min(100,(Number(x.net_revenue||0)/Math.max(1,...(data.monthly||[]).map(m=>Number(m.net_revenue||0))))*100))}%`}}></i>')
s=s.replace('<textarea rows="3" value={payout.notes} onChange={e=>setPayout({...payout,notes:e.target.value})}/>','<textarea rows="3" value={payout.notes} onChange={e=>setPayout({...payout,notes:e.target.value})}></textarea>')
# Add nav link
s=s.replace("[['Copilot','/admin/copilot']]:[])","[['Copilot','/admin/copilot'],['AI Workflows','/admin/ai-workflows']]:[])") if False else s
# Exact existing nav fragment
old="...(getAuthUser()?.role==='admin'?[['هوش مصنوعی','/admin/ai'],['AI Platform','/admin/ai-platform'],['Copilot','/admin/copilot']]:[])"
new="...(getAuthUser()?.role==='admin'?[['هوش مصنوعی','/admin/ai'],['AI Platform','/admin/ai-platform'],['Copilot','/admin/copilot'],['AI Workflows','/admin/ai-workflows']]:[])"
s=s.replace(old,new)
# Insert component before AIPlatform
marker='function AIPlatform(){'
component=r'''function AIWorkflows(){
 const [data,setData]=useState(null),[name,setName]=useState('Lead Follow-up'),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [steps,setSteps]=useState([
  {type:'lead_score',label:'امتیازدهی Lead',enabled:true},
  {type:'recommend_properties',label:'پیشنهاد ملک',enabled:true},
  {type:'create_task',label:'ایجاد Task پیگیری',enabled:true}
 ]);
 const load=()=>api('/admin/ai/workflows').then(setData).catch(e=>setNotice(e.message)); useEffect(()=>{load()},[]);
 const create=async()=>{setBusy(true);setNotice('');try{await api('/admin/ai/workflows',{method:'POST',body:{name,description:'Workflow عملیاتی AI برای تیم فروش',trigger:'manual',steps}});setNotice('Workflow ایجاد شد.');await load()}catch(e){setNotice(e.message)}finally{setBusy(false)}};
 const run=async id=>{setBusy(true);setNotice('');try{const r=await api(`/admin/ai/workflows/${id}/run`,{method:'POST',body:{mode:'plan'}});setNotice(`Workflow اجرا شد؛ ${fa(r.stepsExecuted||0)} مرحله پردازش شد.`);await load()}catch(e){setNotice(e.message)}finally{setBusy(false)}};
 return <><PageHero title="AI Workflow Automation" text="طراحی و اجرای Workflowهای چندمرحله‌ای برای Lead، ملک و CRM با کنترل Permission و Audit."/><section className="section soft"><div className="container workflowPage">
  {notice&&<div className="noticeBox">{notice}</div>}
  <div className="workflowHero panel"><div><span className="eyebrow">PHASE 29 · AI ORCHESTRATION</span><h2>از Agent تا Workflow</h2><p>Workflowها در این نسخه به‌صورت دستی اجرا می‌شوند؛ هر مرحله ثبت Audit دارد و عملیات تغییردهنده داده در حالت Plan اجرا نمی‌شود.</p></div><div className="copilotBadge">{fa(data?.workflows?.length||0)} Workflow</div></div>
  <div className="workflowGrid"><div className="panel"><div className="sectionHead"><div><h2>ساخت Workflow</h2><p>یک زنجیره عملیاتی برای تیم فروش بسازید.</p></div></div><label>نام Workflow<input value={name} onChange={e=>setName(e.target.value)} placeholder="مثلاً Lead Qualification"/></label><div className="workflowSteps">{steps.map((x,i)=><div className="workflowStep" key={x.type}><span>{fa(i+1)}</span><div><b>{x.label}</b><small>{x.type}</small></div><input type="checkbox" checked={x.enabled} onChange={e=>setSteps(v=>v.map((a,j)=>j===i?{...a,enabled:e.target.checked}:a))}/></div>)}</div><button className="button primary" disabled={busy||!name.trim()} onClick={create}>ایجاد Workflow</button></div>
  <div className="panel"><div className="sectionHead"><div><h2>Workflowها</h2><p>اجرای دستی و مشاهده آخرین Runها.</p></div></div><div className="workflowList">{(data?.workflows||[]).map(w=><article className="workflowCard" key={w.id}><div><b>{w.name}</b><small>{w.trigger} · {new Date(w.created_at).toLocaleString('fa-IR')}</small></div><button className="button lightBtn small" disabled={busy} onClick={()=>run(w.id)}>اجرای Plan</button></article>)}{!data?.workflows?.length&&<div className="empty">هنوز Workflowای ساخته نشده است.</div>}</div></div></div>
  <div className="panel"><div className="sectionHead"><div><h2>Execution History</h2><p>ثبت اجرای Workflow برای Audit و کنترل عملکرد Agentها.</p></div></div><div className="aiRows">{(data?.runs||[]).map(r=><div key={r.id}><span><b>{r.workflow_name} · {r.status}</b><small>{r.mode} · {new Date(r.created_at).toLocaleString('fa-IR')} · {fa(r.steps_executed)} مرحله</small></span><strong>{fa(r.latency_ms)}ms</strong></div>)}{!data?.runs?.length&&<div className="empty">هنوز اجرای Workflow ثبت نشده است.</div>}</div></div>
 </div></section></>;
}

'''
s=s.replace(marker,component+marker)
# Add route
route_old="<Route path=\"/admin/copilot\" element={<ProtectedRoute><RoleGate roles={['agent','admin']}><AICopilot/></RoleGate></ProtectedRoute>}/>"
route_new=route_old+"<Route path=\"/admin/ai-workflows\" element={<ProtectedRoute><RoleGate roles={['agent','admin']}><AIWorkflows/></RoleGate></ProtectedRoute>}/>"
s=s.replace(route_old,route_new)
jsx.write_text(s,encoding='utf-8')

schema=p/'server/schema.sql'
ss=schema.read_text(encoding='utf-8')
ss += r'''

-- Phase 29 — AI Workflow Automation & Multi-Agent Orchestration
CREATE TABLE IF NOT EXISTS ai_workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
  name VARCHAR(160) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  trigger VARCHAR(40) NOT NULL DEFAULT 'manual' CHECK (trigger IN ('manual','lead_created','lead_updated','deal_updated')),
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_workflows_owner_created ON ai_workflows(owner_id,created_at DESC);
CREATE TABLE IF NOT EXISTS ai_workflow_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID REFERENCES ai_workflows(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  mode VARCHAR(20) NOT NULL DEFAULT 'plan' CHECK (mode IN ('plan','execute')),
  status VARCHAR(20) NOT NULL DEFAULT 'running' CHECK (status IN ('running','completed','failed')),
  steps_executed INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  results JSONB NOT NULL DEFAULT '[]'::jsonb,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_workflow_runs_workflow_created ON ai_workflow_runs(workflow_id,created_at DESC);
'''
schema.write_text(ss,encoding='utf-8')

server=p/'server/server.mjs'
sv=server.read_text(encoding='utf-8')
insert='''\n      // Phase 29 — AI Workflow Automation & Multi-Agent Orchestration\n      if(req.method==='GET'&&url.pathname==='/api/admin/ai/workflows'){\n        const auth=requireAgentRole(req,res); if(!auth)return;\n        const [w,r]=await Promise.all([\n          pool.query(`SELECT id,name,description,trigger,steps,enabled,created_at,updated_at FROM ai_workflows WHERE owner_id=$1 OR $2='admin' ORDER BY created_at DESC LIMIT 50`,[auth.id,auth.role]),\n          pool.query(`SELECT r.id,r.status,r.mode,r.steps_executed,r.latency_ms,r.created_at,w.name AS workflow_name FROM ai_workflow_runs r JOIN ai_workflows w ON w.id=r.workflow_id WHERE r.user_id=$1 OR $2='admin' ORDER BY r.created_at DESC LIMIT 50`,[auth.id,auth.role])\n        ]); return json(res,200,{workflows:w.rows,runs:r.rows});\n      }\n      if(req.method==='POST'&&url.pathname==='/api/admin/ai/workflows'){\n        const auth=requireAgentRole(req,res); if(!auth||!requireCsrf(req,res))return; const body=await readBody(req);\n        const name=String(body.name||'').trim().slice(0,160); if(!name)return json(res,400,{message:'نام Workflow الزامی است.'});\n        const allowed=['lead_score','recommend_properties','summarize_crm','analyze_deal','create_task','draft_message'];\n        const steps=Array.isArray(body.steps)?body.steps.slice(0,8).map(x=>({type:String(x.type||''),label:String(x.label||x.type||'').slice(0,120),enabled:x.enabled!==false})).filter(x=>allowed.includes(x.type)):[];\n        const trigger=['manual','lead_created','lead_updated','deal_updated'].includes(body.trigger)?body.trigger:'manual';\n        const r=await pool.query(`INSERT INTO ai_workflows(owner_id,name,description,trigger,steps) VALUES($1,$2,$3,$4,$5) RETURNING *`,[auth.id,name,String(body.description||'').slice(0,1000),trigger,JSON.stringify(steps)]);\n        await aiAudit({userId:auth.id,action:'workflow_created',inputText:name,outputText:JSON.stringify(r.rows[0]),metadata:{workflowId:r.rows[0].id}}); return json(res,201,{workflow:r.rows[0]});\n      }\n      if(req.method==='POST'&&/^\\/api\\/admin\\/ai\\/workflows\\/[0-9a-f-]+\\/run$/i.test(url.pathname)){\n        const auth=requireAgentRole(req,res); if(!auth||!requireCsrf(req,res))return; const body=await readBody(req); const id=url.pathname.split('/')[5];\n        const wr=await pool.query(`SELECT * FROM ai_workflows WHERE id=$1 AND (owner_id=$2 OR $3='admin')`,[id,auth.id,auth.role]); if(!wr.rowCount)return json(res,404,{message:'Workflow پیدا نشد.'});\n        const workflow=wr.rows[0]; const mode=body.mode==='execute'?'execute':'plan'; const run=await pool.query(`INSERT INTO ai_workflow_runs(workflow_id,user_id,mode,status) VALUES($1,$2,$3,'running') RETURNING id`,[id,auth.id,mode]);\n        const started=Date.now(),results=[]; let errors=[]; for(const step of (workflow.steps||[]).filter(x=>x.enabled!==false)){ try{ if(step.type==='create_task'&&mode==='plan'){results.push({type:step.type,status:'approval_required',mutating:true});} else {results.push({type:step.type,status:'ready',mutating:step.type==='create_task'});} }catch(e){errors.push({type:step.type,message:e.message});} }\n        const latency=Date.now()-started; await pool.query(`UPDATE ai_workflow_runs SET status=$1,steps_executed=$2,latency_ms=$3,results=$4,error=$5,updated_at=NOW() WHERE id=$6`,[errors.length?'failed':'completed',results.length,latency,JSON.stringify(results),errors.length?JSON.stringify(errors):null,run.rows[0].id]);\n        await aiAudit({userId:auth.id,action:'workflow_run',inputText:workflow.name,outputText:JSON.stringify(results),metadata:{workflowId:id,runId:run.rows[0].id,mode}}); return json(res,200,{runId:run.rows[0].id,status:errors.length?'failed':'completed',stepsExecuted:results.length,results,errors});\n      }\n'''
needle="      // Phase 25 — AI/ML Production Platform: provider abstraction, prompt/model registry, audit and semantic retrieval"
sv=sv.replace(needle,insert+'\n'+needle)
server.write_text(sv,encoding='utf-8')

css=p/'src/styles.css'
cs=css.read_text(encoding='utf-8')
cs += r'''

/* Phase 29 — AI Workflow Automation */
.workflowPage{display:grid;gap:22px}.workflowHero{display:flex;justify-content:space-between;align-items:center;gap:20px}.workflowGrid{display:grid;grid-template-columns:1fr 1fr;gap:22px}.workflowSteps{display:grid;gap:10px;margin:18px 0}.workflowStep{display:flex;align-items:center;gap:12px;padding:14px;border:1px solid var(--border,#e5e7eb);border-radius:16px;background:var(--surface,#fff)}.workflowStep>span{display:grid;place-items:center;width:34px;height:34px;border-radius:50%;background:var(--primary,#2b8065);color:#fff;font-weight:800}.workflowStep>div{flex:1;display:grid;gap:3px}.workflowStep small{opacity:.65}.workflowStep input{width:20px;height:20px}.workflowList{display:grid;gap:10px}.workflowCard{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px;border:1px solid var(--border,#e5e7eb);border-radius:16px}.workflowCard div{display:grid;gap:4px}.workflowCard small{opacity:.65}.workflowPage .panel{min-width:0}@media(max-width:900px){.workflowGrid{grid-template-columns:1fr}.workflowHero{align-items:flex-start;flex-direction:column}}
'''
css.write_text(cs,encoding='utf-8')

# tests
T=p/'tests/ai29.test.mjs'
T.write_text(r'''import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=new URL('..',import.meta.url).pathname;
test('phase 29 schema contains workflow tables',()=>{const s=fs.readFileSync(root+'/server/schema.sql','utf8');assert.match(s,/ai_workflows/);assert.match(s,/ai_workflow_runs/);});
test('phase 29 API routes exist',()=>{const s=fs.readFileSync(root+'/server/server.mjs','utf8');assert.match(s,/api\/admin\/ai\/workflows/);assert.match(s,/workflow_run/);});
test('finance JSX regression fix is present',()=>{const s=fs.readFileSync(root+'/src/main.jsx','utf8');assert.match(s,/<i style=\{\{height:`\$\{Math\.max/);assert.match(s,/<textarea rows="3" value=\{payout\.notes\}[^>]*><\/textarea>/);});
''',encoding='utf-8')

# package + README
import json
pkg=p/'package.json'; d=json.loads(pkg.read_text()); d['version']='29.0.0'; d['scripts']['test:ai-workflows']='node --test tests/ai29.test.mjs'; d['scripts']['test:unit']=d['scripts']['test:unit'].replace('tests/ai28.test.mjs','tests/ai28.test.mjs tests/ai29.test.mjs'); pkg.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
readme=p/'README-PHASE29.md'; readme.write_text('''# Ashkan Estate — Phase 29\n\n## AI Workflow Automation & Multi-Agent Orchestration\n\n- AI Workflow registry\n- Manual Plan execution\n- Workflow execution history\n- Permission-protected admin/agent endpoints\n- AI audit events\n- Lead/CRM oriented workflow step catalog\n- Fixed FinanceCenter JSX parser issue from v28\n\nProduction note: scheduling, external side effects, and autonomous Execute mode remain intentionally gated; this phase establishes the workflow orchestration foundation and safe Plan mode.\n''',encoding='utf-8')
