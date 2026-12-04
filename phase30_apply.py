from pathlib import Path
p=Path('/tmp/estate29/src/main.jsx')
s=p.read_text()
s=s.replace('ثبت درخواست تسویه</button></form></div></section></>;','ثبت درخواست تسویه</button></form></div></div></section></>;')
# Upgrade workflow component UI by replacing entire function block
start=s.index('function AIWorkflows(){')
end=s.index('\nfunction AIPlatform(){', start)
new=r'''function AIWorkflows(){
 const [data,setData]=useState(null),[name,setName]=useState('Lead Follow-up'),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [trigger,setTrigger]=useState('manual'),[schedule,setSchedule]=useState(''),[steps,setSteps]=useState([
  {type:'lead_score',label:'امتیازدهی Lead',enabled:true},
  {type:'recommend_properties',label:'پیشنهاد ملک',enabled:true},
  {type:'create_task',label:'ایجاد Task پیگیری',enabled:true}
 ]);
 const load=()=>api('/admin/ai/workflows').then(setData).catch(e=>setNotice(e.message)); useEffect(()=>{load()},[]);
 const create=async()=>{setBusy(true);setNotice('');try{await api('/api/admin/ai/workflows',{method:'POST',body:{name,description:'Workflow رویدادمحور AI برای تیم فروش',trigger,steps,schedule:schedule||null}});setNotice('Workflow ایجاد شد.');await load()}catch(e){setNotice(e.message)}finally{setBusy(false)}};
 const run=async id=>{setBusy(true);setNotice('');try{const r=await api(`/admin/ai/workflows/${id}/run`,{method:'POST',body:{mode:'plan'}});setNotice(`Workflow اجرا شد؛ ${fa(r.stepsExecuted||0)} مرحله پردازش شد.`);await load()}catch(e){setNotice(e.message)}finally{setBusy(false)}};
 const triggerEvent=async eventType=>{setBusy(true);setNotice('');try{const r=await api('/admin/ai/events',{method:'POST',body:{eventType,payload:{source:'workflow-center'}}});setNotice(`رویداد ${eventType} منتشر شد؛ ${fa(r.triggered||0)} Workflow فعال شد.`);await load()}catch(e){setNotice(e.message)}finally{setBusy(false)}};
 return <><PageHero title="AI Workflow Automation" text="Workflowهای رویدادمحور، زمان‌بندی‌شده و دارای Human Approval برای تیم فروش و مدیریت."/><section className="section soft"><div className="container workflowPage">
  {notice&&<div className="noticeBox">{notice}</div>}
  <div className="workflowHero panel"><div><span className="eyebrow">PHASE 30 · EVENT AUTOMATION</span><h2>از Trigger تا Action</h2><p>Workflowها می‌توانند با رویداد یا زمان‌بندی فعال شوند. عملیات حساس ابتدا در صف تأیید انسانی قرار می‌گیرند و اجرای خودکار بدون Permission انجام نمی‌شود.</p></div><div className="copilotBadge">{fa(data?.workflows?.length||0)} Workflow</div></div>
  <div className="workflowGrid"><div className="panel"><div className="sectionHead"><div><h2>ساخت Workflow</h2><p>Trigger، زمان‌بندی و مراحل Workflow را مشخص کنید.</p></div></div><label>نام Workflow<input value={name} onChange={e=>setName(e.target.value)} placeholder="مثلاً Lead Qualification"/></label><div className="workflowConfig"><label>Trigger<select value={trigger} onChange={e=>setTrigger(e.target.value)}><option value="manual">دستی</option><option value="lead_created">ایجاد Lead</option><option value="lead_updated">تغییر Lead</option><option value="deal_updated">تغییر Deal</option><option value="schedule">زمان‌بندی</option></select></label><label>Schedule (UTC)<input value={schedule} onChange={e=>setSchedule(e.target.value)} placeholder="*/15 * * * *" disabled={trigger!=='schedule'}/></label></div><div className="workflowSteps">{steps.map((x,i)=><div className="workflowStep" key={x.type}><span>{fa(i+1)}</span><div><b>{x.label}</b><small>{x.type}{x.type==='create_task'?' · نیازمند تأیید انسانی':''}</small></div><input type="checkbox" checked={x.enabled} onChange={e=>setSteps(v=>v.map((a,j)=>j===i?{...a,enabled:e.target.checked}:a))}/></div>)}</div><button className="button primary" disabled={busy||!name.trim()} onClick={create}>ایجاد Workflow</button></div>
  <div className="panel"><div className="sectionHead"><div><h2>Event Simulator</h2><p>برای تست محیط توسعه، رویدادهای اصلی را منتشر کنید.</p></div></div><div className="eventButtons"><button className="button lightBtn" disabled={busy} onClick={()=>triggerEvent('lead_created')}>Lead Created</button><button className="button lightBtn" disabled={busy} onClick={()=>triggerEvent('lead_updated')}>Lead Updated</button><button className="button lightBtn" disabled={busy} onClick={()=>triggerEvent('deal_updated')}>Deal Updated</button></div><div className="workflowList">{(data?.workflows||[]).map(w=><article className="workflowCard" key={w.id}><div><b>{w.name}</b><small>{w.trigger}{w.schedule?` · ${w.schedule}`:''} · {new Date(w.created_at).toLocaleString('fa-IR')}</small></div><button className="button lightBtn small" disabled={busy} onClick={()=>run(w.id)}>اجرای Plan</button></article>)}{!data?.workflows?.length&&<div className="empty">هنوز Workflowای ساخته نشده است.</div>}</div></div></div>
  <div className="panel"><div className="sectionHead"><div><h2>Execution & Approval History</h2><p>اجرای Workflow، Trigger، زمان‌بندی و وضعیت Approvalها.</p></div></div><div className="aiRows">{(data?.runs||[]).map(r=><div key={r.id}><span><b>{r.workflow_name} · {r.status}</b><small>{r.mode} · {new Date(r.created_at).toLocaleString('fa-IR')} · {fa(r.steps_executed)} مرحله{r.approval_status?` · ${r.approval_status}`:''}</small></span><strong>{fa(r.latency_ms)}ms</strong></div>)}{!data?.runs?.length&&<div className="empty">هنوز اجرای Workflow ثبت نشده است.</div>}</div></div>
 </div></section></>;
}'''
s=s[:start]+new+s[end:]
p.write_text(s)

# package version
import json
pp=Path('/tmp/estate29/package.json'); d=json.loads(pp.read_text()); d['version']='30.0.0'; d['scripts']['test:ai-workflows']='node --test tests/ai29.test.mjs tests/ai30.test.mjs'; pp.write_text(json.dumps(d,ensure_ascii=False,indent=2)+'\n')

# schema append
sp=Path('/tmp/estate29/server/schema.sql'); ss=sp.read_text(); ss += r'''

-- Phase 30 — Event-Driven AI Automation, Scheduler & Human Approval
CREATE TABLE IF NOT EXISTS ai_workflow_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type VARCHAR(60) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  source VARCHAR(80) NOT NULL DEFAULT 'system',
  status VARCHAR(20) NOT NULL DEFAULT 'received' CHECK (status IN ('received','processed','failed')),
  triggered_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_workflow_events_type_created ON ai_workflow_events(event_type,created_at DESC);
CREATE TABLE IF NOT EXISTS ai_workflow_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID REFERENCES ai_workflow_runs(id) ON DELETE CASCADE,
  step_type VARCHAR(60) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','expired')),
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_by UUID REFERENCES users(id) ON DELETE SET NULL,
  decision_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ai_workflow_approvals_status_created ON ai_workflow_approvals(status,created_at DESC);
'''
sp.write_text(ss)
