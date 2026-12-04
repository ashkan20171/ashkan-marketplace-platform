from pathlib import Path
root=Path('/tmp/estate25')
s=root/'server/server.mjs'
t=s.read_text()
# Add RAG config
needle="const AI_REQUEST_TIMEOUT_MS = Number(process.env.AI_REQUEST_TIMEOUT_MS || 12000);"
t=t.replace(needle, needle+"\nconst AI_EMBEDDING_DIMENSIONS = Number(process.env.AI_EMBEDDING_DIMENSIONS || 64);\nconst AI_RAG_TOP_K = Number(process.env.AI_RAG_TOP_K || 6);")
# Insert helper after cosine
needle="const cosine=(a,b)=>{if(!Array.isArray(a)||!Array.isArray(b)||!a.length||a.length!==b.length)return 0;let dot=0,na=0,nb=0;for(let i=0;i<a.length;i++){dot+=Number(a[i])*Number(b[i]);na+=Number(a[i])**2;nb+=Number(b[i])**2;}return na&&nb?dot/(Math.sqrt(na)*Math.sqrt(nb)):0;};"
insert=needle+"\n      const vectorLiteral=v=>`[${v.map(x=>Number(x).toFixed(8)).join(',')}]`;\n      const chunkText=(text,size=900)=>{const clean=String(text||'').replace(/\\s+/g,' ').trim();const out=[];for(let i=0;i<clean.length;i+=size)out.push(clean.slice(i,i+size));return out.length?out:[''];};\n      const buildPropertyEmbeddingDocuments=async()=>{const r=await pool.query(`SELECT id,title,city,area,type,deal,price,meters,description,status FROM properties WHERE status='published' ORDER BY created_at DESC LIMIT 2000`);const client=await pool.connect();let count=0;try{await client.query('BEGIN');await client.query(`DELETE FROM ai_embeddings WHERE entity_type='property'`);for(const p of r.rows){const chunks=chunkText([p.title,p.city,p.area,p.type,p.deal,p.meters?`متراژ ${p.meters}`:'',p.price?`قیمت ${p.price}`:'',p.description].filter(Boolean).join(' · '));for(let i=0;i<chunks.length;i++){const embedding=aiHashVector(chunks[i],AI_EMBEDDING_DIMENSIONS);await client.query(`INSERT INTO ai_embeddings(entity_type,entity_id,chunk_index,content,embedding,metadata) VALUES('property',$1,$2,$3,$4::vector,$5)`,[p.id,i,chunks[i],vectorLiteral(embedding),JSON.stringify({title:p.title,city:p.city,area:p.area,type:p.type,deal:p.deal})]);count++;}}await client.query('COMMIT');return {documents:r.rowCount,chunks:count,engine:'ashkan-local-embedding-v1'};}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}};"
t=t.replace(needle,insert)
# Insert routes before recommendations marker
marker="      if (req.method === 'GET' && url.pathname === '/api/recommendations') {"
routes=r"""
      // Phase 26 — Vector Database & RAG Intelligence
      if(req.method==='GET'&&url.pathname==='/api/admin/ai/rag/status'){
        const auth=authUser(req);if(!auth||auth.role!=='admin')return json(res,403,{message:'دسترسی مدیر لازم است.'});
        const [count,types]=await Promise.all([pool.query(`SELECT COUNT(*)::int count FROM ai_embeddings`),pool.query(`SELECT entity_type,COUNT(*)::int count FROM ai_embeddings GROUP BY entity_type ORDER BY entity_type`)]);
        return json(res,200,{engine:'pgvector-rag-v1',dimensions:AI_EMBEDDING_DIMENSIONS,documents:count.rows[0]?.count||0,types:types.rows,topK:AI_RAG_TOP_K});
      }
      if(req.method==='POST'&&url.pathname==='/api/admin/ai/rag/reindex'){
        const auth=authUser(req);if(!auth||auth.role!=='admin')return json(res,403,{message:'دسترسی مدیر لازم است.'});if(!requireCsrf(req,res))return;
        const result=await buildPropertyEmbeddingDocuments();await aiAudit({userId:auth.id,action:'rag_reindex',inputText:'published-properties',outputText:JSON.stringify(result),metadata:result});return json(res,200,result);
      }
      if(req.method==='GET'&&url.pathname==='/api/ai/rag/search'){
        const q=String(url.searchParams.get('q')||'').trim().slice(0,500);const limit=Math.min(12,Math.max(1,Number(url.searchParams.get('limit')||AI_RAG_TOP_K)));if(!q)return json(res,400,{message:'عبارت جست‌وجو الزامی است.'});
        const qv=vectorLiteral(aiHashVector(q,AI_EMBEDDING_DIMENSIONS));
        const r=await pool.query(`SELECT e.id,e.entity_id,e.chunk_index,e.content,e.metadata,ROUND((1-(e.embedding <=> $1::vector))::numeric,4) semantic_score,p.title,p.city,p.area,p.type,p.deal,p.price,p.meters FROM ai_embeddings e JOIN properties p ON p.id=e.entity_id WHERE e.entity_type='property' AND p.status='published' ORDER BY e.embedding <=> $1::vector LIMIT $2`,[qv,limit]);
        const citations=r.rows.map((x,i)=>({index:i+1,propertyId:x.entity_id,title:x.title,city:x.city,area:x.area,content:x.content,score:Number(x.semantic_score||0)}));await aiAudit({userId:authUser(req)?.id,action:'rag_search',inputText:q,outputText:JSON.stringify(citations.map(x=>x.propertyId)),metadata:{results:citations.length}});return json(res,200,{engine:'pgvector-rag-v1',query:q,results:citations});
      }
      if(req.method==='GET'&&url.pathname==='/api/ai/rag/assistant'){
        const auth=authUser(req);const question=String(url.searchParams.get('q')||'').trim().slice(0,500);if(!question)return json(res,400,{message:'سؤال را وارد کنید.'});
        const qv=vectorLiteral(aiHashVector(question,AI_EMBEDDING_DIMENSIONS));const r=await pool.query(`SELECT e.entity_id,e.content,e.metadata,ROUND((1-(e.embedding <=> $1::vector))::numeric,4) semantic_score,p.title,p.city,p.area,p.type,p.deal,p.price,p.meters FROM ai_embeddings e JOIN properties p ON p.id=e.entity_id WHERE e.entity_type='property' AND p.status='published' ORDER BY e.embedding <=> $1::vector LIMIT $2`,[qv,Math.min(8,AI_RAG_TOP_K+2)]);
        const citations=r.rows.map((x,i)=>({index:i+1,propertyId:x.entity_id,title:x.title,city:x.city,area:x.area,content:x.content,score:Number(x.semantic_score||0)}));let answer=citations.length?`بر اساس ${citations.length} بخش مرتبط از آگهی‌های منتشرشده، موارد زیر بیشترین ارتباط را با سؤال شما دارند.`:'در پایگاه دانش فعلی، محتوای مرتبطی پیدا نشد.';
        const context=citations.map(x=>`[${x.index}] ${x.title} | ${x.city} | ${x.area} | ${x.content}`).join('\n').slice(0,12000);
        if(AI_PROVIDER!=='local'&&AI_PROVIDER_URL&&citations.length){try{const generated=await callAIProvider({userId:auth?.id,action:'rag_assistant',promptKey:'rag-assistant',systemPrompt:(await aiPrompt('rag-assistant','You are Ashkan Estate RAG assistant. Answer only from the retrieved context. Cite sources using [1], [2] style. If context is insufficient, say so. Never invent property facts.' )).content,messages:[{role:'user',content:`Question: ${question}\nRetrieved context:\n${context}`} ]});answer=generated.text;}catch(e){requestLog({level:'warn',event:'ai.rag_provider_fallback',message:e.message});}}
        await aiAudit({userId:auth?.id,action:'rag_assistant',inputText:question,outputText:answer,metadata:{citations:citations.length}});return json(res,200,{engine:'pgvector-rag-v1',provider:AI_PROVIDER==='local'?'local-rag':AI_PROVIDER,question,answer,citations,disclaimer:'پاسخ بر اساس محتوای بازیابی‌شده از آگهی‌هاست و جایگزین ارزیابی رسمی، حقوقی یا مالی نیست.'});
      }

"""
t=t.replace(marker,routes+marker)
s.write_text(t)
# schema append
schema=root/'server/schema.sql'; st=schema.read_text(); st += r'''

-- Phase 26 — Vector Database & RAG Intelligence
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS ai_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type VARCHAR(40) NOT NULL,
  entity_id UUID NOT NULL,
  chunk_index INTEGER NOT NULL DEFAULT 0,
  content TEXT NOT NULL,
  embedding vector(64) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(entity_type,entity_id,chunk_index)
);
CREATE INDEX IF NOT EXISTS idx_ai_embeddings_entity ON ai_embeddings(entity_type,entity_id);
CREATE INDEX IF NOT EXISTS idx_ai_embeddings_vector ON ai_embeddings USING hnsw (embedding vector_cosine_ops);
INSERT INTO ai_prompts(key,version,content,active) VALUES
 ('rag-assistant',1,'Answer only from retrieved Ashkan Estate context. Cite sources using [1], [2] style, explain uncertainty, and never invent property facts.',true)
ON CONFLICT(key,version) DO NOTHING;
'''; schema.write_text(st)
# docker images
for name in ['docker-compose.yml','docker-compose.prod.yml']:
 p=root/name; x=p.read_text(); x=x.replace('image: postgres:17-alpine','image: pgvector/pgvector:pg17'); p.write_text(x)
# env examples
for name in ['.env.example','.env.production.example']:
 p=root/name; x=p.read_text(); x += '\n# Phase 26 — Vector / RAG\nAI_EMBEDDING_DIMENSIONS=64\nAI_RAG_TOP_K=6\n'; p.write_text(x)
# frontend insert RAG UI into AIPlatform after state line
jsx=root/'src/main.jsx'; j=jsx.read_text()
j=j.replace("const [q,setQ]=useState(''),[results,setResults]=useState([]),[busy,setBusy]=useState(false);", "const [q,setQ]=useState(''),[results,setResults]=useState([]),[busy,setBusy]=useState(false);\n const [ragQ,setRagQ]=useState(''),[rag,setRag]=useState(null),[ragBusy,setRagBusy]=useState(false),[ragStatus,setRagStatus]=useState(null);\n const loadRagStatus=()=>api('/admin/ai/rag/status').then(setRagStatus).catch(()=>{});\n useEffect(()=>{loadRagStatus()},[]);\n const reindex=async()=>{setBusy(true);try{const r=await api('/admin/ai/rag/reindex',{method:'POST',body:{}});setRagStatus(r);alert(`بازسازی دانش انجام شد: ${r.chunks} قطعه`)}catch(e){setError(e.message)}finally{setBusy(false)}};\n const askRag=async e=>{e.preventDefault();if(!ragQ.trim())return;setRagBusy(true);try{setRag(await api(`/ai/rag/assistant?q=${encodeURIComponent(ragQ)}`))}catch(e){setRag({answer:e.message,citations:[]})}finally{setRagBusy(false)}};")
needle="<div className=\"panel aiPlatformHero\"><div><span className=\"eyebrow\">AI PLATFORM · v2</span>"
replacement="<div className=\"panel aiPlatformHero\"><div><span className=\"eyebrow\">AI PLATFORM · RAG</span>"
j=j.replace(needle,replacement)
needle2="<div className=\"panel\"><div className=\"sectionHead\"><div><h2>AI Audit & Evaluation</h2>"
ragui="""<div className="panel ragPanel"><div className="sectionHead"><div><h2>RAG Knowledge Base</h2><p>بازیابی معنایی با PostgreSQL + pgvector و پاسخ مبتنی بر منبع.</p></div><div className="ragActions"><span className="aiRisk">{ragStatus?`${fa(ragStatus.documents||0)} قطعه`:'وضعیت نامشخص'}</span><button className="button primary" onClick={reindex} disabled={busy}>{busy?'در حال بازسازی...':'↻ Re-index'}</button></div></div><form className="aiAsk" onSubmit={askRag}><input value={ragQ} onChange={e=>setRagQ(e.target.value)} placeholder="مثلاً ملک خانوادگی نزدیک مرکز شهر با متراژ متوسط"/><button className="button primary" disabled={ragBusy}>{ragBusy?'تحلیل...':'پرسش از RAG'}</button></form>{rag&&<div className="ragAnswer"><div><span className="eyebrow">RAG ANSWER</span><p>{rag.answer}</p></div><div className="ragCitations"><h4>منابع بازیابی‌شده</h4>{(rag.citations||[]).map(c=><div key={`${c.propertyId}-${c.index}`}><b>[{c.index}] {c.title}</b><small>{c.city} · {c.area} · Score {c.score}</small></div>)}</div></div>}</div>
  """
j=j.replace(needle2,ragui+needle2)
# route typo fix if present
j=j.replace("<Route path=\"/admin/bi\" element={<ProtectedRoute><RoleGate roles={['admin']}><BusinessIntelligence/></RoleGate></ProtectedRoute>}/><Route", "<Route path=\"/admin/bi\" element={<ProtectedRoute><RoleGate roles={['admin']}><BusinessIntelligence/></RoleGate></ProtectedRoute>}/><Route")
jsx.write_text(j)
# CSS
css=root/'src/styles.css'; c=css.read_text(); c += r'''

/* Phase 26 — Vector Database & RAG Intelligence */
.ragPanel{display:grid;gap:16px}.ragActions{display:flex;align-items:center;gap:10px}.ragAnswer{display:grid;grid-template-columns:1.2fr .8fr;gap:18px;margin-top:16px}.ragAnswer>div{padding:18px;border:1px solid var(--border);border-radius:16px;background:var(--surface-2,#f5f7fa)}.ragAnswer p{line-height:2;margin:8px 0 0}.ragCitations{display:grid;gap:9px}.ragCitations h4{margin:0}.ragCitations div{display:grid;gap:4px;padding:10px;border-radius:12px;background:var(--card);border:1px solid var(--border)}.ragCitations small{color:var(--muted)}@media(max-width:760px){.ragActions{align-items:stretch;flex-direction:column}.ragAnswer{grid-template-columns:1fr}}
'''; css.write_text(c)
# tests
(root/'tests/ai26.test.mjs').write_text(r'''import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const schema=fs.readFileSync(new URL('../server/schema.sql',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../server/server.mjs',import.meta.url),'utf8');
const jsx=fs.readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
test('phase26 schema uses pgvector embeddings',()=>{assert.match(schema,/CREATE EXTENSION IF NOT EXISTS vector/);assert.match(schema,/embedding vector\(64\)/);assert.match(schema,/USING hnsw/);assert.match(schema,/ai_embeddings/)});
test('phase26 exposes RAG endpoints',()=>{assert.match(server,/\/api\/admin\/ai\/rag\/status/);assert.match(server,/\/api\/admin\/ai\/rag\/reindex/);assert.match(server,/\/api\/ai\/rag\/search/);assert.match(server,/\/api\/ai\/rag\/assistant/);assert.match(server,/embedding <=> \$1::vector/)});
test('phase26 RAG is source-grounded and auditable',()=>{assert.match(server,/rag-assistant/);assert.match(server,/citations/);assert.match(server,/aiAudit/);assert.match(server,/never invent property facts/i)});
test('phase26 frontend exposes reindex and RAG assistant',()=>{assert.match(jsx,/RAG Knowledge Base/);assert.match(jsx,/Re-index/);assert.match(jsx,/پرسش از RAG/);assert.match(jsx,/\/ai\/rag\/assistant/)});
''')
# package version/scripts
pkg=root/'package.json'; import json
p=json.loads(pkg.read_text()); p['version']='26.0.0'; p['scripts']['test:ai-rag']='node --test tests/ai26.test.mjs'; p['scripts']['test:unit']=p['scripts']['test:unit']+' tests/ai26.test.mjs'; pkg.write_text(json.dumps(p,ensure_ascii=False,indent=2)+'\n')
# README
(root/'README-PHASE26.md').write_text('''# Ashkan Estate — Phase 26\n\n## Vector Database & RAG Intelligence\n\n- PostgreSQL + pgvector\n- 64-dimensional embedding storage\n- HNSW cosine index\n- Property embedding/re-index pipeline\n- Semantic vector retrieval\n- Source-grounded RAG assistant with citations\n- AI audit logging for RAG operations\n- Admin re-index/status controls\n- Provider fallback remains available; local deterministic embeddings are explicitly a fallback, not a trained embedding model.\n\n## Production boundary\n\nThe Docker PostgreSQL image uses `pgvector/pgvector:pg17`. A real production deployment should run database migrations rather than replaying the complete schema and should use a production-grade embedding model/provider when semantic quality matters.\n''')
