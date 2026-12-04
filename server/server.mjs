import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto, { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import Busboy from 'busboy';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '0.0.0.0';
const DATABASE_URL = process.env.DATABASE_URL || 'postgresql://ashkan:ashkan_dev_password@localhost:5432/ashkan_estate';
const NODE_ENV = process.env.NODE_ENV || 'development';
const SECRET = process.env.ASHKAN_JWT_SECRET || process.env.JWT_SECRET || '';
if (SECRET.length < 32 && NODE_ENV === 'production') throw new Error('ASHKAN_JWT_SECRET must be at least 32 characters in production.');
const ACCESS_TTL_MS = 15 * 60 * 1000;
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_JSON_BODY = 1024 * 1024;
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:5173';
const PAYMENT_PROVIDER = String(process.env.PAYMENT_PROVIDER || 'mock').toLowerCase();
const AI_PROVIDER = String(process.env.AI_PROVIDER || 'local').toLowerCase();
const AI_PROVIDER_URL = process.env.AI_PROVIDER_URL || '';
const AI_PROVIDER_KEY = process.env.AI_PROVIDER_KEY || '';
const AI_MODEL = process.env.AI_MODEL || 'ashkan-local-v1';
const AI_REQUEST_TIMEOUT_MS = Number(process.env.AI_REQUEST_TIMEOUT_MS || 12000);
const AI_EMBEDDING_DIMENSIONS = Number(process.env.AI_EMBEDDING_DIMENSIONS || 64);
const AI_RAG_TOP_K = Number(process.env.AI_RAG_TOP_K || 6);
const AI_EMBEDDING_PROVIDER = String(process.env.AI_EMBEDDING_PROVIDER || 'local').toLowerCase();
const AI_EMBEDDING_URL = process.env.AI_EMBEDDING_URL || '';
const AI_EMBEDDING_KEY = process.env.AI_EMBEDDING_KEY || '';
const AI_EMBEDDING_MODEL = process.env.AI_EMBEDDING_MODEL || 'text-embedding-3-small';
const AI_EMBEDDING_BATCH_SIZE = Number(process.env.AI_EMBEDDING_BATCH_SIZE || 32);
const AI_EMBEDDING_VERSION = process.env.AI_EMBEDDING_VERSION || `${AI_EMBEDDING_PROVIDER}:${AI_EMBEDDING_MODEL}:v1`;
const AI_HYBRID_VECTOR_WEIGHT = Number(process.env.AI_HYBRID_VECTOR_WEIGHT || 0.72);
const AI_HYBRID_TEXT_WEIGHT = Number(process.env.AI_HYBRID_TEXT_WEIGHT || 0.28);
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || '';
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';
const STRIPE_API_VERSION = process.env.STRIPE_API_VERSION || '2025-03-31.basil';
const PAYMENT_SUCCESS_URL = process.env.PAYMENT_SUCCESS_URL || 'http://localhost:5173/billing?payment=success';
const PAYMENT_CANCEL_URL = process.env.PAYMENT_CANCEL_URL || 'http://localhost:5173/billing?payment=cancelled';
const WEBHOOK_TOLERANCE_SEC = Number(process.env.PAYMENT_WEBHOOK_TOLERANCE_SEC || 300);
const COOKIE_SECURE = NODE_ENV === 'production' ? '; Secure' : '';
const CSRF_COOKIE = 'ashkan_csrf';
const pool = new Pool({ connectionString: DATABASE_URL, max: Number(process.env.DB_POOL_MAX || 10), idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 });
const startedAt = Date.now();
const metrics = { requests: 0, errors: 0, status: {}, totalLatencyMs: 0, slowRequests: 0, clientErrors: 0 };
const requestLog = (entry) => console.log(JSON.stringify({ timestamp: new Date().toISOString(), service: 'ashkan-estate-api', ...entry }));
const requestId = req => String(req.headers['x-request-id'] || crypto.randomUUID()).slice(0, 100);
const dbHealth = async () => { const started = Date.now(); await pool.query('SELECT 1'); return { ok: true, latencyMs: Date.now()-started }; };
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
const MAX_FILE_SIZE = 8 * 1024 * 1024;
await fs.mkdir(UPLOAD_DIR, { recursive: true });

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-site',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' http://localhost:4000 ws://localhost:4000; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
};

const setHeaders = (res, contentType = 'application/json; charset=utf-8') => {
  for (const [k,v] of Object.entries(securityHeaders)) res.setHeader(k,v);
  res.setHeader('Content-Type', contentType);
  const origin = res.req?.headers?.origin;
  if (origin && origin === CORS_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token, X-Device-Name');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
};

const json = (res, status, payload) => {
  setHeaders(res);
  res.writeHead(status);
  res.end(JSON.stringify(payload));
};

const text = (res, status, body, contentType = 'text/plain; charset=utf-8') => {
  setHeaders(res, contentType);
  res.writeHead(status);
  res.end(body);
};

const cookie = (res, name, value, maxAge, options = {}) => { const httpOnly = options.httpOnly === false ? '' : ' HttpOnly;'; const sameSite=options.sameSite||'Lax'; const cookiePath=options.path||'/api/auth'; res.setHeader('Set-Cookie', `${name}=${encodeURIComponent(value)};${httpOnly} Path=${cookiePath}; SameSite=${sameSite}; Max-Age=${maxAge}${COOKIE_SECURE}`); };
const clearCookie = res => cookie(res, 'ashkan_refresh', '', 0);
const setCsrfCookie=(res,token)=>cookie(res,CSRF_COOKIE,token,7200,{httpOnly:false,sameSite:'Strict',path:'/api'});
const getCsrfCookie=req=>getCookie(req,CSRF_COOKIE);
const issueCsrf=res=>{const token=crypto.randomBytes(32).toString('base64url');setCsrfCookie(res,token);return token;};
const requireCsrf=(req,res)=>{const a=getCsrfCookie(req),b=String(req.headers['x-csrf-token']||'');if(!a||!b||a.length!==b.length||!timingSafeEqual(Buffer.from(a),Buffer.from(b))){json(res,403,{message:'درخواست امنیتی نامعتبر است. صفحه را دوباره بارگذاری کنید.'});return false;}return true;};
const getCookie = (req, name) => {
  const raw = String(req.headers.cookie || '');
  const item = raw.split(';').map(x=>x.trim()).find(x=>x.startsWith(`${name}=`));
  try{return item ? decodeURIComponent(item.slice(name.length + 1)) : '';}catch{return '';}
};

const readBody = req => new Promise((resolve, reject) => {
  let raw = ''; let size = 0;
  req.on('data', chunk => { size += chunk.length; if (size > MAX_JSON_BODY) { reject(Object.assign(new Error('حجم درخواست بیش از حد مجاز است.'), { status: 413 })); req.destroy(); return; } raw += chunk; });
  req.on('end', () => {
    try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(Object.assign(new Error('JSON نامعتبر است.'), { status: 400 })); }
  });
  req.on('error', reject);
});

const base64url = value => Buffer.from(value).toString('base64url');
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');
const base32Encode=buffer=>{const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits=0,value=0,out='';for(const byte of buffer){value=(value<<8)|byte;bits+=8;while(bits>=5){out+=alphabet[(value>>(bits-5))&31];bits-=5;}}if(bits>0)out+=alphabet[(value<<(5-bits))&31];return out;};
const base32Decode=input=>{const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits=0,value=0,out=[];for(const ch of String(input||'').replace(/=+$/,'').toUpperCase().replace(/\s+/g,'')){const i=alphabet.indexOf(ch);if(i<0)throw new Error('Invalid base32');value=(value<<5)|i;bits+=5;if(bits>=8){out.push((value>>(bits-8))&255);bits-=8;}}return Buffer.from(out);};
const encryptSecret=plain=>{const key=crypto.createHash('sha256').update(SECRET||'development-secret').digest(),iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv),enc=Buffer.concat([c.update(plain,'utf8'),c.final()]);return `${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${enc.toString('base64url')}`;};
const decryptSecret=packed=>{const [iv,tag,data]=String(packed||'').split('.');const key=crypto.createHash('sha256').update(SECRET||'development-secret').digest(),d=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64url'));d.setAuthTag(Buffer.from(tag,'base64url'));return Buffer.concat([d.update(Buffer.from(data,'base64url')),d.final()]).toString('utf8');};
const verifyTotp=(secret,code)=>{if(!/^\d{6}$/.test(String(code||'')))return false;const key=base32Decode(secret),counter=Math.floor(Date.now()/1000/30);for(let o=-1;o<=1;o++){const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(counter+o));const h=crypto.createHmac('sha1',key).update(b).digest(),pos=h[h.length-1]&15,n=(((h[pos]&127)<<24)|((h[pos+1]&255)<<16)|((h[pos+2]&255)<<8)|(h[pos+3]&255))%1000000;if(String(n).padStart(6,'0')===String(code))return true;}return false;};
const securityEvent=async(req,type,severity='info',userId=null,metadata={})=>{try{await pool.query('INSERT INTO security_events(user_id,event_type,severity,ip_address,user_agent,request_id,metadata) VALUES($1,$2,$3,$4,$5,$6,$7)',[userId,type,severity,String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').slice(0,120),String(req.headers['user-agent']||'').slice(0,1000),String(req._requestId||''),metadata]);}catch(e){requestLog({type:'security_event_write_failed',error:e.message});}};
const signToken = user => {
  const payload = base64url(JSON.stringify({ id: user.id, role: user.role, sid: user.sessionId || null, exp: Date.now() + ACCESS_TTL_MS }));
  const signature = crypto.createHmac('sha256', SECRET || 'development-secret').update(payload).digest('base64url');
  return `${payload}.${signature}`;
};
const verifyAccessToken = token => {
  const [payload, signature] = String(token || '').split('.');
  if (!payload || !signature) return null;
  const expected = crypto.createHmac('sha256', SECRET || 'development-secret').update(payload).digest('base64url');
  const a=Buffer.from(signature), b=Buffer.from(expected); if(a.length!==b.length || !timingSafeEqual(a,b)) return null;
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  return data.exp > Date.now() ? data : null;
};
const authUser = req => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try { return verifyAccessToken(header.slice(7)); } catch { return null; }
};
const createSession=async(userId,req)=>{const r=await pool.query('INSERT INTO auth_sessions(user_id,device_name,user_agent,ip_address) VALUES($1,$2,$3,$4) RETURNING id',[userId,String(req.headers['x-device-name']||'Web Browser').slice(0,180),String(req.headers['user-agent']||'').slice(0,1000),String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').slice(0,120)]);return r.rows[0].id;};
const createRefreshToken=async(userId,sessionId)=>{const raw=crypto.randomBytes(48).toString('base64url');const r=await pool.query("INSERT INTO refresh_tokens(user_id,session_id,token_hash,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '30 days') RETURNING id",[userId,sessionId,hashToken(raw)]);return {raw,id:r.rows[0].id};};
const rotateRefreshToken=async raw=>{if(!raw)return null;const r=await pool.query(`SELECT rt.*,u.id AS user_id,u.role,u.name,u.email FROM refresh_tokens rt JOIN users u ON u.id=rt.user_id LEFT JOIN auth_sessions s ON s.id=rt.session_id WHERE rt.token_hash=$1 AND rt.revoked_at IS NULL AND rt.expires_at>NOW() AND (rt.session_id IS NULL OR s.revoked_at IS NULL)`,[hashToken(raw)]);if(!r.rowCount)return null;const old=r.rows[0],next=await createRefreshToken(old.user_id,old.session_id);await pool.query('UPDATE refresh_tokens SET revoked_at=NOW(),replaced_by=$1 WHERE id=$2',[next.id,old.id]);if(old.session_id)await pool.query('UPDATE auth_sessions SET last_seen_at=NOW() WHERE id=$1',[old.session_id]);return {user:{id:old.user_id,role:old.role,name:old.name,email:old.email},raw:next.raw,sessionId:old.session_id};};

const requireAuth = (req, res) => {
  const user = authUser(req);
  if (!user) { json(res, 401, { message: 'برای این عملیات باید وارد شوید.' }); return null; }
  return user;
};

const requireRole = (req, res, roles) => {
  const user = requireAuth(req, res);
  if (!user) return null;
  if (!roles.includes(user.role)) { json(res, 403, { message: 'شما دسترسی لازم برای این بخش را ندارید.' }); return null; }
  return user;
};

const logActivity = async (userId, action, entityType = '', entityId = null, metadata = {}) => {
  await pool.query('INSERT INTO activity_logs(user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,$3,$4,$5)', [userId, action, entityType, entityId, metadata]);
};

const createNotification = async (userId, type, title, body = '', entityType = '', entityId = null) => {
  if (!userId) return null;
  const r = await pool.query('INSERT INTO notifications(user_id,type,title,body,entity_type,entity_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [userId,type,title,body,entityType,entityId]);
  return r.rows[0];
};


const parseMultipart = (req) => new Promise((resolve, reject) => {
  const bb = Busboy({ headers: req.headers, limits: { fileSize: MAX_FILE_SIZE, files: 12 } });
  const fields = {};
  const files = [];
  let invalidType = false;
  bb.on('field', (name, value) => { fields[name] = value; });
  bb.on('file', (name, stream, info) => {
    const { filename, mimeType } = info;
    if (!/^image\/(jpeg|png|webp)$/i.test(mimeType)) { invalidType = true; stream.resume(); return; }
    const ext = path.extname(filename || '').toLowerCase() || (mimeType === 'image/png' ? '.png' : mimeType === 'image/webp' ? '.webp' : '.jpg');
    const safeName = `${crypto.randomUUID()}${ext}`;
    const target = path.join(UPLOAD_DIR, safeName);
    const chunks = [];
    let size = 0;
    stream.on('data', chunk => { size += chunk.length; chunks.push(chunk); });
    stream.on('limit', () => reject(new Error('حجم تصویر بیش از ۸ مگابایت است.')));
    stream.on('end', () => files.push({ field: name, filename: safeName, originalName: filename, mimeType, size, buffer: Buffer.concat(chunks), target }));
  });
  bb.on('error', reject);
  bb.on('finish', async () => {
    try { if (invalidType) throw new Error('فرمت تصویر مجاز نیست. فقط JPEG، PNG و WEBP قابل قبول است.'); for (const file of files) await fs.writeFile(file.target, file.buffer); resolve({ fields, files }); }
    catch (e) { reject(e); }
  });
  req.pipe(bb);
});

const normalizeEmail = value => String(value || '').trim().toLowerCase();
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, role: u.role });
const propertyDto = row => ({
  id: row.id, ownerId: row.owner_id, title: row.title, city: row.city, area: row.area,
  type: row.type, deal: row.deal, price: Number(row.price), meters: row.meters, beds: row.beds,
  year: row.year, description: row.description, status: row.status, createdAt: row.created_at,
  images: row.images || []
});

const readRawBody = req => new Promise((resolve,reject)=>{
  const chunks=[]; let size=0;
  req.on('data',chunk=>{size+=chunk.length;if(size>MAX_JSON_BODY*2){reject(Object.assign(new Error('Webhook body too large.'),{status:413}));req.destroy();return;}chunks.push(chunk);});
  req.on('end',()=>resolve(Buffer.concat(chunks)));
  req.on('error',reject);
});
const stripeSignatureValid=(payload,header,secret)=>{
  if(!secret||!header)return false;
  const parts=String(header).split(',').map(x=>x.split('=')); const ts=parts.find(x=>x[0]==='t')?.[1]; const sigs=parts.filter(x=>x[0]==='v1').map(x=>x[1]).filter(Boolean);
  if(!ts||!sigs.length)return false; const age=Math.abs(Date.now()/1000-Number(ts)); if(!Number.isFinite(age)||age>WEBHOOK_TOLERANCE_SEC)return false;
  const expected=crypto.createHmac('sha256',secret).update(`${ts}.${payload}`).digest('hex'); const eb=Buffer.from(expected,'hex');
  return sigs.some(sig=>{try{const sb=Buffer.from(sig,'hex');return sb.length===eb.length&&timingSafeEqual(sb,eb)}catch{return false}});
};
const stripeRequest=async(path,params)=>{
  if(!STRIPE_SECRET_KEY) throw new Error('Stripe is not configured. Set STRIPE_SECRET_KEY.');
  const body=new URLSearchParams(); for(const [k,v] of Object.entries(params)){if(v!==undefined&&v!==null)body.set(k,String(v));}
  const r=await fetch(`https://api.stripe.com${path}`,{method:'POST',headers:{Authorization:`Bearer ${STRIPE_SECRET_KEY}`,'Stripe-Version':STRIPE_API_VERSION,'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':params._idempotencyKey||crypto.randomUUID()},body});
  const data=await r.json(); if(!r.ok)throw new Error(data?.error?.message||`Stripe API error ${r.status}`); return data;
};
const paymentProviderReady=()=>PAYMENT_PROVIDER==='stripe'&&Boolean(STRIPE_SECRET_KEY&&STRIPE_WEBHOOK_SECRET);
const createStripeCheckout=async({tx,user,description,amount,currency})=>{
  const unit=Math.max(1,Math.round(Number(amount))); const cur=String(currency||'USD').toLowerCase();
  const params={mode:'payment','line_items[0][price_data][currency]':cur,'line_items[0][price_data][product_data][name]':description,'line_items[0][price_data][unit_amount]':unit,'line_items[0][quantity]':'1',success_url:PAYMENT_SUCCESS_URL,cancel_url:PAYMENT_CANCEL_URL,'metadata[transaction_id]':tx.id,'metadata[user_id]':user.id,_idempotencyKey:tx.idempotency_key};
  const session=await stripeRequest('/v1/checkout/sessions',params); return session;
};
const addLedgerPayment=async(client,t)=>{await client.query(`INSERT INTO financial_ledger_entries(transaction_id,entry_type,account_code,direction,amount,currency,reference) VALUES($1,'payment','cash_clearing','debit',$2,$3,$4),($1,'payment','revenue','credit',$2,$3,$4)`,[t.id,t.amount,t.currency,t.provider_reference||t.id]);};
const addLedgerRefund=async(client,t,amount)=>{await client.query(`INSERT INTO financial_ledger_entries(transaction_id,entry_type,account_code,direction,amount,currency,reference) VALUES($1,'refund','refunds','debit',$2,$3,$4),($1,'refund','cash_clearing','credit',$2,$3,$4)`,[t.id,amount,t.currency,`REFUND-${t.id}`]);};
const fulfillPaidTransaction=async(client,transactionId,providerData={})=>{
  const q=await client.query('SELECT * FROM billing_transactions WHERE id=$1 FOR UPDATE',[transactionId]); if(!q.rowCount)throw new Error('Transaction not found'); const t=q.rows[0];
  if(t.status==='paid'||t.status==='refunded')return t;
  const r=await client.query(`UPDATE billing_transactions SET status='paid',paid_at=COALESCE(paid_at,NOW()),provider_reference=COALESCE($2,provider_reference),provider_payment_id=COALESCE($3,provider_payment_id),provider_session_id=COALESCE($4,provider_session_id) WHERE id=$1 RETURNING *`,[transactionId,providerData.reference||null,providerData.paymentId||null,providerData.sessionId||null]); const paid=r.rows[0];
  if(paid.type==='subscription'){await client.query(`UPDATE subscriptions SET status='expired' WHERE user_id=$1 AND status='active' AND id<>$2`,[paid.user_id,paid.subscription_id]);await client.query(`UPDATE subscriptions SET status='active' WHERE id=$1`,[paid.subscription_id]);}
  if(paid.type==='featured_listing'){const days=Math.max(1,Math.round(Number(paid.amount)/29000000));await client.query(`INSERT INTO featured_listings(property_id,user_id,transaction_id,starts_at,ends_at) VALUES($1,$2,$3,NOW(),NOW()+($4 || ' days')::interval) ON CONFLICT DO NOTHING`,[paid.property_id,paid.user_id,paid.id,days]);}
  const invoice=`INV-${new Date().getFullYear()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;await client.query(`INSERT INTO invoices(transaction_id,user_id,invoice_number,amount,currency) VALUES($1,$2,$3,$4,$5) ON CONFLICT(transaction_id) DO NOTHING`,[paid.id,paid.user_id,invoice,paid.amount,paid.currency]);await addLedgerPayment(client,paid);return paid;
};

async function initSchema() {
  const schema = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
}

const buckets = new Map();
const rateLimit = (key, limit, windowMs) => {
  const now=Date.now(); const b=buckets.get(key);
  if(!b || now-b.startedAt>=windowMs){buckets.set(key,{startedAt:now,count:1});return true;}
  if(b.count>=limit)return false; b.count++; return true;
};
const clientKey = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
const normalizeText = (value, max=200) => String(value ?? '').trim().slice(0,max);
const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value||''));
const strongPassword = value => typeof value === 'string' && value.length >= 8 && value.length <= 128;
const issueAuth=async(res,user,req,sessionId=null)=>{const sid=sessionId||await createSession(user.id,req);const refresh=await createRefreshToken(user.id,sid);cookie(res,'ashkan_refresh',refresh.raw,Math.floor(REFRESH_TTL_MS/1000));return {token:signToken({...user,sessionId:sid}),user:publicUser(user),sessionId:sid};};

async function main() {
  await initSchema();
  await pool.query("DELETE FROM refresh_tokens WHERE expires_at < NOW() - INTERVAL '1 day'");
  await pool.query("DELETE FROM password_reset_tokens WHERE expires_at < NOW() - INTERVAL '1 day'");
  await pool.query("DELETE FROM email_verification_tokens WHERE expires_at < NOW() - INTERVAL '1 day'");
  const cronMatchesNow=(expr,date=new Date())=>{const parts=String(expr||'').trim().split(/\s+/);if(parts.length!==5)return false;const [min,hour,dom,month,dow]=parts;const match=(v,part)=>part==='*'||part===String(v)||(part.startsWith('*/')&&Number(part.slice(2))>0&&v%Number(part.slice(2))===0);return match(date.getUTCMinutes(),min)&&match(date.getUTCHours(),hour)&&match(date.getUTCDate(),dom)&&match(date.getUTCMonth()+1,month)&&match(date.getUTCDay(),dow)};
  const schedulerTick=async()=>{let lock=false;try{const l=await pool.query('SELECT pg_try_advisory_lock(5830029) AS locked');lock=l.rows[0]?.locked;if(!lock)return;const now=new Date();const ws=await pool.query(`SELECT * FROM ai_workflows WHERE enabled=true AND trigger='schedule' AND schedule IS NOT NULL`);for(const workflow of ws.rows){if(!cronMatchesNow(workflow.schedule,now))continue;const owner=await pool.query(`SELECT id,role FROM users WHERE id=$1`,[workflow.owner_id]);if(!owner.rowCount)continue;const run=await pool.query(`INSERT INTO ai_workflow_runs(workflow_id,user_id,mode,status,approval_status,results) VALUES($1,$2,'plan','completed',$3,$4) RETURNING id`,[workflow.id,owner.rows[0].id,(workflow.steps||[]).some(x=>x.type==='create_task'&&x.enabled!==false)?'pending':'none',JSON.stringify((workflow.steps||[]).filter(x=>x.enabled!==false).map(x=>({type:x.type,status:x.type==='create_task'?'approval_required':'ready'})))]);if((workflow.steps||[]).some(x=>x.type==='create_task'&&x.enabled!==false)){for(const step of workflow.steps.filter(x=>x.enabled!==false&&x.type==='create_task'))await pool.query(`INSERT INTO ai_workflow_approvals(run_id,step_type,input,status,requested_by) VALUES($1,$2,$3,'pending',$4)`,[run.rows[0].id,step.type,JSON.stringify({trigger:'schedule',scheduledAt:now.toISOString()}),owner.rows[0].id]);}}}catch(e){requestLog({type:'workflow_scheduler_error',message:e.message})}finally{if(lock){try{await pool.query('SELECT pg_advisory_unlock(5830029)')}catch{}}}};

  const server = http.createServer(async (req, res) => {
    const requestStartedAt = Date.now();
    const rid = requestId(req); req._requestId=rid;
    res.setHeader('X-Request-ID', rid);
    metrics.requests++;
    res.on('finish', () => {
      const latencyMs = Date.now()-requestStartedAt;
      metrics.totalLatencyMs += latencyMs;
      metrics.status[res.statusCode] = (metrics.status[res.statusCode] || 0) + 1;
      if (res.statusCode >= 500) metrics.errors++;
      if (latencyMs >= 1000) metrics.slowRequests++;
      requestLog({ type:'request', requestId:rid, method:req.method, path:req.url?.split('?')[0], status:res.statusCode, latencyMs });
    });
    if (req.method === 'OPTIONS') { setHeaders(res); res.writeHead(204); return res.end(); }
    if (req.method === 'POST' && req.url?.split('?')[0] === '/api/payments/stripe/webhook') {
      if(PAYMENT_PROVIDER!=='stripe'||!STRIPE_WEBHOOK_SECRET)return json(res,503,{message:'Stripe webhook is not configured.'});
      const raw=await readRawBody(req); const signature=req.headers['stripe-signature'];
      if(!stripeSignatureValid(raw.toString('utf8'),signature,STRIPE_WEBHOOK_SECRET))return json(res,400,{message:'Invalid webhook signature.'});
      let event; try{event=JSON.parse(raw.toString('utf8'));}catch{return json(res,400,{message:'Invalid webhook payload.'});}
      const hash=crypto.createHash('sha256').update(raw).digest('hex'); const client=await pool.connect();
      try{await client.query('BEGIN');const inserted=await client.query(`INSERT INTO payment_webhook_events(provider,provider_event_id,event_type,payload_hash,status) VALUES('stripe',$1,$2,$3,'received') ON CONFLICT(provider,provider_event_id) DO NOTHING RETURNING id`,[event.id,event.type,hash]);if(!inserted.rowCount){await client.query('ROLLBACK');return json(res,200,{received:true,idempotent:true});}
        if(event.type==='checkout.session.completed'||event.type==='checkout.session.async_payment_succeeded'){
          const obj=event.data?.object||{};const txid=obj.metadata?.transaction_id; if(txid)await fulfillPaidTransaction(client,txid,{reference:obj.payment_intent||obj.id,paymentId:obj.payment_intent||null,sessionId:obj.id});
        }
        if(event.type==='checkout.session.async_payment_failed'){const obj=event.data?.object||{};const txid=obj.metadata?.transaction_id;if(txid)await client.query(`UPDATE billing_transactions SET status='failed' WHERE id=$1 AND status='pending'`,[txid]);}
        if(event.type==='charge.refunded'||event.type==='refund.created'){const obj=event.data?.object||{};const paymentId=obj.payment_intent||obj.charge||null;if(paymentId){const q=await client.query('SELECT * FROM billing_transactions WHERE provider_payment_id=$1 FOR UPDATE',[paymentId]);if(q.rowCount){const t=q.rows[0],amount=Math.max(0,Number(obj.amount_refunded||obj.amount||0));const refundable=Math.max(0,Number(t.amount)-Number(t.refunded_amount||0));const applied=Math.min(refundable,amount);if(applied>0){await client.query(`UPDATE billing_transactions SET refunded_amount=refunded_amount+$2,status=CASE WHEN refunded_amount+$2>=amount THEN 'refunded' ELSE status END WHERE id=$1`,[t.id,applied]);await addLedgerRefund(client,t,applied);}}}}
        await client.query(`UPDATE payment_webhook_events SET status='processed',processed_at=NOW() WHERE id=$1`,[inserted.rows[0].id]);await client.query('COMMIT');return json(res,200,{received:true});
      }catch(e){await client.query('ROLLBACK');requestLog({type:'payment_webhook_failed',error:e.message});return json(res,500,{message:'Webhook processing failed.'});}finally{client.release()}
    }
    const key = clientKey(req);
    if (!rateLimit(`global:${key}`, 300, 60_000)) return json(res, 429, { message: 'تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد دوباره تلاش کنید.' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (req.method === 'GET' && url.pathname.startsWith('/uploads/')) {
        const filename = path.basename(url.pathname.slice('/uploads/'.length));
        const filePath = path.join(UPLOAD_DIR, filename);
        try {
          const stat = await fs.stat(filePath);
          const ext = path.extname(filename).toLowerCase();
          const types = {'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif'};
          setHeaders(res, types[ext] || 'application/octet-stream'); res.setHeader('Content-Length', stat.size); res.setHeader('Cache-Control','public, max-age=31536000, immutable'); res.writeHead(200);
          return fs.createReadStream(filePath).pipe(res);
        } catch { return json(res, 404, {message:'فایل پیدا نشد.'}); }
      }

      if (req.method === 'GET' && url.pathname === '/api/auth/csrf') return json(res,200,{token:issueCsrf(res)});

      if (req.method === 'GET' && url.pathname === '/api/health') {
        let database = { ok:false };
        try { database = await dbHealth(); } catch (e) { database = { ok:false, error: process.env.NODE_ENV === 'production' ? 'database_unavailable' : e.message }; }
        return json(res, database.ok ? 200 : 503, { ok: database.ok, service: 'ashkan-estate-api', version: '24.0.0', uptimeSec: Math.floor((Date.now()-startedAt)/1000), database, time: new Date().toISOString() });
      }

      if (req.method === 'GET' && url.pathname === '/api/health/live') {
        return json(res, 200, { ok:true, service:'ashkan-estate-api', uptimeSec:Math.floor((Date.now()-startedAt)/1000) });
      }

      if (req.method === 'GET' && url.pathname === '/api/health/ready') {
        try { const database = await dbHealth(); return json(res, 200, { ok:true, database }); }
        catch (e) { return json(res, 503, { ok:false, database:{ok:false, error:process.env.NODE_ENV === 'production' ? 'database_unavailable' : e.message} }); }
      }

      if (req.method === 'GET' && url.pathname === '/api/metrics') {
        const auth = requireRole(req, res, ['admin']); if (!auth) return;
        return json(res, 200, { uptimeSec:Math.floor((Date.now()-startedAt)/1000), requests:metrics.requests, errors:metrics.errors, clientErrors:metrics.clientErrors, slowRequests:metrics.slowRequests, averageLatencyMs:metrics.requests ? Number((metrics.totalLatencyMs/metrics.requests).toFixed(2)) : 0, status:metrics.status, memory:process.memoryUsage(), node:process.version, timestamp:new Date().toISOString() });
      }

      if (req.method === 'POST' && url.pathname === '/api/client-errors') {
        if (!rateLimit(`client-error:${key}`, 30, 60_000)) return json(res,429,{message:'خطاهای ثبت‌شده بیش از حد مجاز است.'});
        const body = await readBody(req);
        metrics.clientErrors++;
        requestLog({ type:'client_error', requestId:rid, message:normalizeText(body.message,500), stack:normalizeText(body.stack,3000), route:normalizeText(body.route,300), userAgent:normalizeText(req.headers['user-agent'],300) });
        return json(res, 202, { ok:true });
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/register') {
        if(!requireCsrf(req,res))return;
        if (!rateLimit(`register:${key}`, 5, 15*60_000)) return json(res,429,{message:'تلاش‌های ثبت‌نام بیش از حد مجاز است.'});
        const { name, email, password } = await readBody(req);
        const normalized = normalizeEmail(email);
        if (!normalizeText(name,120) || !validEmail(normalized) || !strongPassword(password)) return json(res, 400, { message: 'نام، ایمیل معتبر و رمز عبور ۸ تا ۱۲۸ کاراکتری الزامی است.' });
        const exists = await pool.query('SELECT id FROM users WHERE email=$1', [normalized]);
        if (exists.rowCount) return json(res, 409, { message: 'این ایمیل قبلاً ثبت شده است.' });
        const passwordHash = await bcrypt.hash(password, 12);
        const result = await pool.query('INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,name,email,role', [normalizeText(name,120), normalized, passwordHash]);
        const user = result.rows[0];
        await logActivity(user.id, 'user.registered', 'user', user.id);
        return json(res, 201, await issueAuth(res,user,req));
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/login') {
        if(!requireCsrf(req,res))return;
        if (!rateLimit(`login:${key}`, 10, 15*60_000)) return json(res,429,{message:'تلاش‌های ورود بیش از حد مجاز است. ۱۵ دقیقه بعد دوباره تلاش کنید.'});
        const { email, password, otp } = await readBody(req);
        const normalized=normalizeEmail(email);
        const result = await pool.query('SELECT id,name,email,password_hash,role,failed_login_attempts,locked_until,two_factor_enabled,two_factor_secret_encrypted FROM users WHERE email=$1', [normalized]);
        const user = result.rows[0];
        if (user?.locked_until && new Date(user.locked_until)>new Date()) return json(res,423,{message:'حساب موقتاً قفل شده است. بعداً دوباره تلاش کنید.'});
        const ok = user && await bcrypt.compare(String(password || ''), user.password_hash);
        if (!ok) { if(user){ const attempts=Number(user.failed_login_attempts||0)+1; const locked=attempts>=5?new Date(Date.now()+15*60_000):null; await pool.query('UPDATE users SET failed_login_attempts=$1,locked_until=$2 WHERE id=$3',[locked?0:attempts,locked,user.id]); await logActivity(user.id,'auth.login_failed','user',user.id); await securityEvent(req,'auth.login_failed','warning',user.id); } return json(res,401,{message:'ایمیل یا رمز عبور نادرست است.'}); }
        if(user.two_factor_enabled){let valid=false;try{valid=verifyTotp(decryptSecret(user.two_factor_secret_encrypted),otp);}catch{}if(!valid){await securityEvent(req,'auth.2fa_failed','warning',user.id);return json(res,401,{message:'کد احراز هویت دومرحله‌ای نامعتبر است.'});}}
        await pool.query('UPDATE users SET failed_login_attempts=0,locked_until=NULL WHERE id=$1',[user.id]);
        await logActivity(user.id, 'auth.login', 'user', user.id);
        return json(res, 200, await issueAuth(res,user,req));
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/refresh') {
        if(!requireCsrf(req,res))return;
        if (!rateLimit(`refresh:${key}`,20,15*60_000)) return json(res,429,{message:'تعداد درخواست‌های refresh بیش از حد مجاز است.'});
        const rotated=await rotateRefreshToken(getCookie(req,'ashkan_refresh'));
        if(!rotated){clearCookie(res);return json(res,401,{message:'نشست منقضی شده است. دوباره وارد شوید.'});}
        const payload=await issueAuth(res,rotated.user,req,rotated.sessionId);
        return json(res,200,payload);
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
        if(!requireCsrf(req,res))return;
        const raw=getCookie(req,'ashkan_refresh');
        if(raw) await pool.query('UPDATE refresh_tokens SET revoked_at=NOW() WHERE token_hash=$1 AND revoked_at IS NULL',[hashToken(raw)]);
        clearCookie(res); return json(res,200,{ok:true});
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/password-reset/request') {
        if(!requireCsrf(req,res))return;
        if(!rateLimit(`reset:${key}`,5,15*60_000)) return json(res,429,{message:'تعداد درخواست‌های بازیابی بیش از حد مجاز است.'});
        const {email}=await readBody(req); const normalized=normalizeEmail(email);
        const result=await pool.query('SELECT id FROM users WHERE email=$1',[normalized]);
        let devToken=null;
        if(result.rowCount){ const raw=crypto.randomBytes(32).toString('base64url'); await pool.query("INSERT INTO password_reset_tokens(user_id,token_hash,expires_at) VALUES($1,$2,NOW()+INTERVAL '30 minutes')",[result.rows[0].id,hashToken(raw)]); if(NODE_ENV!=='production')devToken=raw; }
        const payload={message:'اگر حسابی با این ایمیل وجود داشته باشد، دستورالعمل بازیابی ارسال خواهد شد.'}; if(devToken)payload.devToken=devToken; return json(res,200,payload);
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/password-reset/confirm') {
        if(!requireCsrf(req,res))return;
        const {token,password}=await readBody(req); if(!token||!strongPassword(password))return json(res,400,{message:'توکن و رمز عبور معتبر الزامی است.'});
        const r=await pool.query('SELECT id,user_id FROM password_reset_tokens WHERE token_hash=$1 AND used_at IS NULL AND expires_at>NOW()',[hashToken(token)]); if(!r.rowCount)return json(res,400,{message:'توکن بازیابی نامعتبر یا منقضی شده است.'});
        const hash=await bcrypt.hash(password,12); await pool.query('UPDATE users SET password_hash=$1,failed_login_attempts=0,locked_until=NULL,updated_at=NOW() WHERE id=$2',[hash,r.rows[0].user_id]); await pool.query('UPDATE password_reset_tokens SET used_at=NOW() WHERE id=$1',[r.rows[0].id]); await pool.query('UPDATE refresh_tokens SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL',[r.rows[0].user_id]); return json(res,200,{message:'رمز عبور با موفقیت تغییر کرد.'});
      }

      if (req.method === 'POST' && url.pathname === '/api/auth/verify-email/request') {
        if(!requireCsrf(req,res))return;
        const auth=requireAuth(req,res); if(!auth)return;
        const raw=crypto.randomBytes(32).toString('base64url'); await pool.query("INSERT INTO email_verification_tokens(user_id,token_hash,expires_at) VALUES($1,$2,NOW()+INTERVAL '24 hours')",[auth.id,hashToken(raw)]);
        const payload={message:'درخواست تأیید ایمیل ثبت شد.'}; if(NODE_ENV!=='production')payload.devToken=raw; return json(res,200,payload);
      }
      if (req.method === 'POST' && url.pathname === '/api/auth/verify-email/confirm') {
        if(!requireCsrf(req,res))return;
        const {token}=await readBody(req); if(!token)return json(res,400,{message:'توکن الزامی است.'}); const r=await pool.query('SELECT id,user_id FROM email_verification_tokens WHERE token_hash=$1 AND used_at IS NULL AND expires_at>NOW()',[hashToken(token)]); if(!r.rowCount)return json(res,400,{message:'توکن تأیید نامعتبر یا منقضی شده است.'}); await pool.query('UPDATE users SET email_verified_at=NOW(),updated_at=NOW() WHERE id=$1',[r.rows[0].user_id]); await pool.query('UPDATE email_verification_tokens SET used_at=NOW() WHERE id=$1',[r.rows[0].id]); return json(res,200,{message:'ایمیل با موفقیت تأیید شد.'});
      }

      if(req.method==='GET' && url.pathname==='/api/auth/sessions'){const auth=requireAuth(req,res);if(!auth)return;const r=await pool.query('SELECT id,device_name,user_agent,ip_address,created_at,last_seen_at,revoked_at FROM auth_sessions WHERE user_id=$1 ORDER BY created_at DESC',[auth.id]);return json(res,200,{items:r.rows.map(x=>({...x,current:x.id===auth.sid}))});}
      const sessionMatch=url.pathname.match(/^\/api\/auth\/sessions\/([^/]+)$/); if(req.method==='DELETE'&&sessionMatch){if(!requireCsrf(req,res))return;const auth=requireAuth(req,res);if(!auth)return;const r=await pool.query('UPDATE auth_sessions SET revoked_at=NOW() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL RETURNING id',[sessionMatch[1],auth.id]);if(!r.rowCount)return json(res,404,{message:'نشست پیدا نشد.'});await pool.query('UPDATE refresh_tokens SET revoked_at=NOW() WHERE session_id=$1 AND revoked_at IS NULL',[sessionMatch[1]]);await securityEvent(req,'auth.session_revoked','info',auth.id,{sessionId:sessionMatch[1]});return json(res,200,{ok:true});}
      if(req.method==='POST'&&url.pathname==='/api/auth/sessions/revoke-all'){if(!requireCsrf(req,res))return;const auth=requireAuth(req,res);if(!auth)return;await pool.query('UPDATE auth_sessions SET revoked_at=NOW() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL',[auth.id,auth.sid||'00000000-0000-0000-0000-000000000000']);await pool.query('UPDATE refresh_tokens SET revoked_at=NOW() WHERE user_id=$1 AND session_id<>$2 AND revoked_at IS NULL',[auth.id,auth.sid||'00000000-0000-0000-0000-000000000000']);return json(res,200,{ok:true});}

      if(req.method==='GET'&&url.pathname==='/api/auth/privacy'){
        const auth=requireAuth(req,res);if(!auth)return;
        const [u,c,sess]=await Promise.all([
          pool.query('SELECT id,name,email,role,created_at,updated_at,email_verified_at,two_factor_enabled FROM users WHERE id=$1',[auth.id]),
          pool.query('SELECT consent_key,granted,updated_at FROM privacy_consents WHERE user_id=$1 ORDER BY consent_key',[auth.id]),
          pool.query('SELECT id,device_name,user_agent,ip_address,created_at,last_seen_at,revoked_at FROM auth_sessions WHERE user_id=$1 ORDER BY created_at DESC',[auth.id])
        ]);
        return json(res,200,{user:u.rows[0],consents:c.rows,sessions:sess.rows});
      }
      if(req.method==='PUT'&&url.pathname==='/api/auth/privacy/consents'){
        if(!requireCsrf(req,res))return;const auth=requireAuth(req,res);if(!auth)return;
        const body=await readBody(req);const allowed=['product_updates','analytics','marketing'];
        const key=String(body.consentKey||'');if(!allowed.includes(key))return json(res,400,{message:'نوع رضایت نامعتبر است.'});
        const granted=!!body.granted;
        await pool.query(`INSERT INTO privacy_consents(user_id,consent_key,granted) VALUES($1,$2,$3) ON CONFLICT(user_id,consent_key) DO UPDATE SET granted=EXCLUDED.granted,updated_at=NOW()`,[auth.id,key,granted]);
        await securityEvent(req,granted?'privacy.consent_granted':'privacy.consent_revoked','info',auth.id,{consentKey:key});
        return json(res,200,{ok:true,consentKey:key,granted});
      }
      if(req.method==='GET'&&url.pathname==='/api/auth/privacy/export'){
        const auth=requireAuth(req,res);if(!auth)return;
        const [user,properties,favorites,searches,activities,sessions,consents,notifications]=await Promise.all([
          pool.query('SELECT id,name,email,role,created_at,updated_at,email_verified_at,two_factor_enabled FROM users WHERE id=$1',[auth.id]),
          pool.query('SELECT id,title,city,area,type,deal,price,meters,beds,year,status,created_at,updated_at FROM properties WHERE owner_id=$1 ORDER BY created_at DESC',[auth.id]),
          pool.query('SELECT property_id,created_at FROM favorites WHERE user_id=$1 ORDER BY created_at DESC',[auth.id]),
          pool.query('SELECT id,name,filters,created_at FROM saved_searches WHERE user_id=$1 ORDER BY created_at DESC',[auth.id]).catch(()=>({rows:[]})),
          pool.query('SELECT action,entity_type,entity_id,metadata,created_at FROM activity_logs WHERE user_id=$1 ORDER BY created_at DESC LIMIT 500',[auth.id]),
          pool.query('SELECT id,device_name,user_agent,ip_address,created_at,last_seen_at,revoked_at FROM auth_sessions WHERE user_id=$1 ORDER BY created_at DESC',[auth.id]),
          pool.query('SELECT consent_key,granted,updated_at FROM privacy_consents WHERE user_id=$1',[auth.id]),
          pool.query('SELECT type,title,body,is_read,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 500',[auth.id])
        ]);
        const data={exportedAt:new Date().toISOString(),user:user.rows[0],properties:properties.rows,favorites:favorites.rows,savedSearches:searches.rows,activity:activities.rows,sessions:sessions.rows,consents:consents.rows,notifications:notifications.rows};
        await pool.query("INSERT INTO data_export_requests(user_id,status) VALUES($1,'completed')",[auth.id]);
        await securityEvent(req,'privacy.data_exported','info',auth.id);
        res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Content-Disposition','attachment; filename="ashkan-estate-data-export.json"');res.writeHead(200);return res.end(JSON.stringify(data,null,2));
      }
      if(req.method==='DELETE'&&url.pathname==='/api/auth/account'){
        if(!requireCsrf(req,res))return;const auth=requireAuth(req,res);if(!auth)return;
        const {password}=await readBody(req);if(!password)return json(res,400,{message:'رمز عبور برای حذف حساب الزامی است.'});
        const r=await pool.query('SELECT password_hash FROM users WHERE id=$1',[auth.id]);if(!r.rowCount||!(await bcrypt.compare(String(password),r.rows[0].password_hash))){await securityEvent(req,'privacy.account_delete_failed','warning',auth.id);return json(res,401,{message:'رمز عبور نادرست است.'});}
        await securityEvent(req,'privacy.account_deleted','critical',auth.id);await pool.query('DELETE FROM users WHERE id=$1',[auth.id]);clearCookie(res);return json(res,200,{ok:true});
      }
      if(req.method==='GET'&&url.pathname==='/api/auth/2fa/status'){const auth=requireAuth(req,res);if(!auth)return;const r=await pool.query('SELECT two_factor_enabled FROM users WHERE id=$1',[auth.id]);return json(res,200,{enabled:!!r.rows[0]?.two_factor_enabled});}
      if(req.method==='POST'&&url.pathname==='/api/auth/2fa/setup'){if(!requireCsrf(req,res))return;const auth=requireAuth(req,res);if(!auth)return;const secret=base32Encode(crypto.randomBytes(20));await pool.query('UPDATE users SET two_factor_secret_encrypted=$1 WHERE id=$2',[encryptSecret(secret),auth.id]);const issuer='Ashkan Estate';return json(res,200,{secret,otpauth:`otpauth://totp/${encodeURIComponent(issuer+':'+auth.id)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`});}
      if(req.method==='POST'&&url.pathname==='/api/auth/2fa/enable'){if(!requireCsrf(req,res))return;const auth=requireAuth(req,res);if(!auth)return;const {code}=await readBody(req);const r=await pool.query('SELECT two_factor_secret_encrypted FROM users WHERE id=$1',[auth.id]);let valid=false;try{valid=verifyTotp(decryptSecret(r.rows[0]?.two_factor_secret_encrypted),code);}catch{}if(!valid)return json(res,400,{message:'کد تأیید دومرحله‌ای نامعتبر است.'});await pool.query('UPDATE users SET two_factor_enabled=TRUE WHERE id=$1',[auth.id]);await securityEvent(req,'auth.2fa_enabled','info',auth.id);return json(res,200,{enabled:true});}
      if(req.method==='POST'&&url.pathname==='/api/auth/2fa/disable'){if(!requireCsrf(req,res))return;const auth=requireAuth(req,res);if(!auth)return;const {code}=await readBody(req);const r=await pool.query('SELECT two_factor_secret_encrypted FROM users WHERE id=$1',[auth.id]);let valid=false;try{valid=verifyTotp(decryptSecret(r.rows[0]?.two_factor_secret_encrypted),code);}catch{}if(!valid)return json(res,400,{message:'کد تأیید دومرحله‌ای نامعتبر است.'});await pool.query('UPDATE users SET two_factor_enabled=FALSE,two_factor_secret_encrypted=NULL WHERE id=$1',[auth.id]);await securityEvent(req,'auth.2fa_disabled','warning',auth.id);return json(res,200,{enabled:false});}

      if (req.method === 'GET' && url.pathname === '/api/billing/plans') {
        const rows = await pool.query('SELECT id,code,name,description,price,currency,duration_days,listing_limit,featured_days FROM billing_plans WHERE is_active=TRUE ORDER BY price ASC');
        return json(res,200,{items:rows.rows});
      }

      if (req.method === 'GET' && url.pathname === '/api/billing/overview') {
        const auth=requireAuth(req,res); if(!auth)return;
        const [plans,subs,transactions,featured]=await Promise.all([
          pool.query('SELECT id,code,name,description,price,currency,duration_days,listing_limit,featured_days FROM billing_plans WHERE is_active=TRUE ORDER BY price ASC'),
          pool.query(`SELECT s.id,s.status,s.starts_at,s.ends_at,p.code,p.name,p.price,p.currency,p.listing_limit,p.featured_days FROM subscriptions s JOIN billing_plans p ON p.id=s.plan_id WHERE s.user_id=$1 ORDER BY s.created_at DESC LIMIT 10`,[auth.id]),
          pool.query(`SELECT id,type,provider,provider_reference,amount,currency,status,description,created_at,paid_at FROM billing_transactions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50`,[auth.id]),
          pool.query(`SELECT f.id,f.property_id,f.starts_at,f.ends_at,p.title FROM featured_listings f JOIN properties p ON p.id=f.property_id WHERE f.user_id=$1 AND f.ends_at>NOW() ORDER BY f.ends_at DESC`,[auth.id])
        ]);
        return json(res,200,{plans:plans.rows,subscriptions:subs.rows,transactions:transactions.rows,featured:featured.rows});
      }

      const billingCheckoutMatch=url.pathname.match(/^\/api\/billing\/checkout\/(subscription|featured)$/);
      if(req.method==='POST'&&billingCheckoutMatch){
        if(!requireCsrf(req,res))return; const auth=requireAuth(req,res); if(!auth)return;
        const data=await readBody(req); const kind=billingCheckoutMatch[1]; const idem=String(req.headers['idempotency-key']||data.idempotencyKey||'').trim().slice(0,180)||crypto.randomUUID();
        const existing=await pool.query('SELECT id,status,provider,provider_session_id FROM billing_transactions WHERE user_id=$1 AND idempotency_key=$2',[auth.id,idem]); if(existing.rowCount)return json(res,200,{item:existing.rows[0],idempotent:true});
        let tx;
        if(kind==='subscription'){
          const plan=await pool.query('SELECT * FROM billing_plans WHERE id=$1 AND is_active=TRUE',[data.planId]); if(!plan.rowCount)return json(res,404,{message:'پلن پیدا نشد.'}); const p=plan.rows[0];
          const sub=await pool.query(`INSERT INTO subscriptions(user_id,plan_id,status,starts_at,ends_at) VALUES($1,$2,'pending',NOW(),NOW()+($3 || ' days')::interval) RETURNING id`,[auth.id,p.id,p.duration_days]);
          const r=await pool.query(`INSERT INTO billing_transactions(user_id,subscription_id,type,provider,provider_reference,amount,currency,status,description,idempotency_key) VALUES($1,$2,'subscription',$3,$4,$5,$6,'pending',$7,$8) RETURNING *`,[auth.id,sub.rows[0].id,paymentProviderReady()?'stripe':'mock',`LOCAL-${crypto.randomUUID()}`,p.price,p.currency,`اشتراک ${p.name}`,idem]);tx=r.rows[0];
          if(paymentProviderReady()){const session=await createStripeCheckout({tx,user:auth,description:`Ashkan Estate — ${p.name}`,amount:tx.amount,currency:process.env.STRIPE_CURRENCY||'usd'});await pool.query('UPDATE billing_transactions SET provider_session_id=$2,provider_reference=$3 WHERE id=$1',[tx.id,session.id,session.id]);return json(res,201,{item:{transactionId:tx.id,subscriptionId:tx.subscription_id,status:'pending',provider:'stripe',checkoutUrl:session.url}});}
          return json(res,201,{item:{transactionId:tx.id,subscriptionId:tx.subscription_id,status:'pending',provider:'mock',message:'Mock payment is active. Set PAYMENT_PROVIDER=stripe to enable real checkout.'}});
        }
        const property=await pool.query('SELECT id,title FROM properties WHERE id=$1 AND owner_id=$2',[data.propertyId,auth.id]);if(!property.rowCount)return json(res,404,{message:'ملک پیدا نشد یا دسترسی ندارید.'}); const days=Math.min(30,Math.max(1,Number(data.days||7)));const amount=days*29000000;
        const r=await pool.query(`INSERT INTO billing_transactions(user_id,property_id,type,provider,provider_reference,amount,currency,status,description,idempotency_key) VALUES($1,$2,'featured_listing',$3,$4,$5,$6,'pending',$7,$8) RETURNING *`,[auth.id,property.rows[0].id,paymentProviderReady()?'stripe':'mock',`LOCAL-${crypto.randomUUID()}`,amount,process.env.STRIPE_CURRENCY&&paymentProviderReady()?'USD':'IRR',`ویژه‌سازی آگهی ${property.rows[0].title}`,idem]);tx=r.rows[0];
        if(paymentProviderReady()){const session=await createStripeCheckout({tx,user:auth,description:`Ashkan Estate — ویژه‌سازی ${property.rows[0].title}`,amount:tx.amount,currency:process.env.STRIPE_CURRENCY||'usd'});await pool.query('UPDATE billing_transactions SET provider_session_id=$2,provider_reference=$3 WHERE id=$1',[tx.id,session.id,session.id]);return json(res,201,{item:{transactionId:tx.id,status:'pending',provider:'stripe',checkoutUrl:session.url,days}});}
        return json(res,201,{item:{transactionId:tx.id,status:'pending',provider:'mock',amount,currency:tx.currency,days,message:'Mock payment is active. Set PAYMENT_PROVIDER=stripe to enable real checkout.'}});
      }

      const billingPayMatch=url.pathname.match(/^\/api\/billing\/transactions\/([0-9a-f-]+)\/demo-pay$/i);
      if(req.method==='POST'&&billingPayMatch){if(!requireCsrf(req,res))return;const auth=requireAuth(req,res);if(!auth)return;if(paymentProviderReady())return json(res,409,{message:'Demo payment is disabled while Stripe is active.'});const client=await pool.connect();try{await client.query('BEGIN');const q=await client.query('SELECT * FROM billing_transactions WHERE id=$1 AND user_id=$2 AND status=\'pending\' FOR UPDATE',[billingPayMatch[1],auth.id]);if(!q.rowCount){await client.query('ROLLBACK');return json(res,404,{message:'تراکنش پرداخت‌نشده پیدا نشد.'});}const t=await fulfillPaidTransaction(client,billingPayMatch[1],{reference:q.rows[0].provider_reference});await client.query('COMMIT');await securityEvent(req,'billing.transaction_paid','info',auth.id,{transactionId:t.id,type:t.type,provider:'mock'});return json(res,200,{ok:true,transactionId:t.id,status:'paid',provider:'mock'});}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}}

      if(req.method==='POST'&&url.pathname.match(/^\/api\/billing\/transactions\/[0-9a-f-]+\/refund$/i)){if(!requireCsrf(req,res))return;const auth=requireRole(req,res,['admin']);if(!auth)return;const id=url.pathname.split('/')[4];const body=await readBody(req);const client=await pool.connect();try{await client.query('BEGIN');const q=await client.query('SELECT * FROM billing_transactions WHERE id=$1 FOR UPDATE',[id]);if(!q.rowCount){await client.query('ROLLBACK');return json(res,404,{message:'تراکنش پیدا نشد.'});}const t=q.rows[0];const refundable=Math.max(0,Number(t.amount)-Number(t.refunded_amount||0));const amount=Math.min(refundable,Math.max(1,Number(body.amount||refundable)));if(t.status!=='paid'||!refundable){await client.query('ROLLBACK');return json(res,409,{message:'این تراکنش قابل بازپرداخت نیست.'});}
          if(t.provider==='stripe'){if(!t.provider_payment_id)throw new Error('Stripe payment id is missing.');const params={'payment_intent':t.provider_payment_id,'amount':amount,_idempotencyKey:`refund-${t.id}-${t.refunded_amount||0}-${amount}`};await stripeRequest('/v1/refunds',params);}
          await client.query(`UPDATE billing_transactions SET refunded_amount=refunded_amount+$2,status=CASE WHEN refunded_amount+$2>=amount THEN 'refunded' ELSE status END WHERE id=$1`,[t.id,amount]);await addLedgerRefund(client,t,amount);await client.query('COMMIT');await securityEvent(req,'billing.refund_created','warning',auth.id,{transactionId:t.id,amount});return json(res,200,{ok:true,transactionId:t.id,refundedAmount:amount});
        }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}}

      if(req.method==='GET'&&url.pathname==='/api/admin/billing/reconciliation'){const auth=requireRole(req,res,['admin']);if(!auth)return;const limit=Math.min(Math.max(Number(url.searchParams.get('limit')||100),1),200);const r=await pool.query(`SELECT r.*,t.amount,t.currency,t.status AS transaction_status FROM payment_reconciliations r JOIN billing_transactions t ON t.id=r.transaction_id ORDER BY r.checked_at DESC LIMIT $1`,[limit]);return json(res,200,{items:r.rows});}
      if(req.method==='POST'&&url.pathname==='/api/admin/billing/reconcile'){if(!requireCsrf(req,res))return;const auth=requireRole(req,res,['admin']);if(!auth)return;const q=await pool.query(`SELECT * FROM billing_transactions WHERE provider='stripe' AND provider_session_id IS NOT NULL ORDER BY created_at DESC LIMIT 200`);let matched=0,mismatch=0;for(const t of q.rows){try{if(!STRIPE_SECRET_KEY)break;const session=await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(t.provider_session_id)}`,{headers:{Authorization:`Bearer ${STRIPE_SECRET_KEY}`,'Stripe-Version':STRIPE_API_VERSION}}).then(r=>r.json());const paid=session.payment_status==='paid';const result=(paid&&t.status==='paid')||(!paid&&t.status==='pending')?'matched':'mismatch';await pool.query(`INSERT INTO payment_reconciliations(transaction_id,provider,provider_status,local_status,result,provider_amount,local_amount,currency,notes) VALUES($1,'stripe',$2,$3,$4,$5,$6,$7,$8)`,[t.id,session.payment_status,t.status,result,session.amount_total||null,t.amount,session.currency||t.currency,`Reconciled against Stripe Checkout Session ${t.provider_session_id}`]);result==='matched'?matched++:mismatch++;}catch(e){await pool.query(`INSERT INTO payment_reconciliations(transaction_id,provider,provider_status,local_status,result,local_amount,currency,notes) VALUES($1,'stripe','error',$2,'missing_remote',$3,$4,$5)`,[t.id,t.status,t.amount,t.currency,e.message]);}}
        await securityEvent(req,'billing.reconciliation_run','info',auth.id,{matched,mismatch});return json(res,200,{matched,mismatch,checked:q.rows.length});}

      if(req.method==='GET'&&url.pathname.match(/^\/api\/billing\/transactions\/[0-9a-f-]+\/invoice$/i)){
        const auth=requireAuth(req,res); if(!auth)return; const id=url.pathname.split('/')[4];
        const r=await pool.query(`SELECT i.invoice_number,i.amount,i.currency,i.issued_at,t.type,t.description,u.name,u.email FROM invoices i JOIN billing_transactions t ON t.id=i.transaction_id JOIN users u ON u.id=i.user_id WHERE i.transaction_id=$1 AND i.user_id=$2`,[id,auth.id]);
        if(!r.rowCount)return json(res,404,{message:'فاکتور پیدا نشد.'}); return json(res,200,{item:r.rows[0]});
      }

      if (req.method === 'GET' && url.pathname === '/api/me') {
        const auth = requireAuth(req, res); if (!auth) return;
        const result = await pool.query('SELECT id,name,email,role FROM users WHERE id=$1', [auth.id]);
        if (!result.rowCount) return json(res, 404, { message: 'کاربر پیدا نشد.' });
        return json(res, 200, { user: publicUser(result.rows[0]) });
      }

      // Phase 23 — Advanced Business Intelligence & Financial Analytics
      if(req.method==='GET'&&url.pathname==='/api/admin/bi/overview'){
        const auth=requireRole(req,res,['admin']);if(!auth)return;
        const months=Math.min(Math.max(Number(url.searchParams.get('months')||12),3),36);
        const [summary,monthly,agents,properties,plans,arap,forecast]=await Promise.all([
          pool.query(`SELECT
            (SELECT COALESCE(SUM(amount),0) FROM billing_transactions WHERE status IN ('paid','refunded'))::bigint AS revenue,
            (SELECT COALESCE(SUM(refunded_amount),0) FROM billing_transactions)::bigint AS refunds,
            (SELECT COALESCE(SUM(amount),0) FROM bi_expenses WHERE status IN ('approved','paid'))::bigint AS expenses,
            (SELECT COALESCE(SUM(amount),0) FROM agent_commissions WHERE status IN ('accrued','approved','paid'))::bigint AS commissions,
            (SELECT COUNT(DISTINCT user_id) FROM billing_transactions WHERE status IN ('paid','refunded'))::int AS paying_customers,
            (SELECT COUNT(DISTINCT user_id) FROM billing_transactions WHERE status IN ('paid','refunded') AND created_at>=CURRENT_DATE-INTERVAL '30 days')::int AS active_paying_customers,
            (SELECT COUNT(*) FROM users WHERE role='user')::int AS customers,
            (SELECT COUNT(*) FROM users WHERE role='user' AND created_at>=CURRENT_DATE-INTERVAL '30 days')::int AS new_customers`),
          pool.query(`SELECT m.month,
            COALESCE(r.revenue,0)::bigint AS revenue,COALESCE(r.refunds,0)::bigint AS refunds,
            COALESCE(e.expenses,0)::bigint AS expenses,COALESCE(c.commissions,0)::bigint AS commissions,
            (COALESCE(r.revenue,0)-COALESCE(r.refunds,0)-COALESCE(e.expenses,0)-COALESCE(c.commissions,0))::bigint AS net_profit
          FROM generate_series(date_trunc('month',CURRENT_DATE)-($1::int-1)*INTERVAL '1 month',date_trunc('month',CURRENT_DATE),INTERVAL '1 month') g(month)
          LEFT JOIN (SELECT date_trunc('month',created_at) month,SUM(amount) FILTER(WHERE status IN('paid','refunded')) revenue,SUM(refunded_amount) refunds FROM billing_transactions GROUP BY 1) r ON r.month=g.month
          LEFT JOIN (SELECT date_trunc('month',expense_date::timestamptz) month,SUM(amount) FILTER(WHERE status IN('approved','paid')) expenses FROM bi_expenses GROUP BY 1) e ON e.month=g.month
          LEFT JOIN (SELECT date_trunc('month',created_at) month,SUM(amount) FILTER(WHERE status IN('accrued','approved','paid')) commissions FROM agent_commissions GROUP BY 1) c ON c.month=g.month
          ORDER BY g.month`,[months]),
          pool.query(`SELECT u.id,u.name,u.email,COUNT(DISTINCT d.id) FILTER(WHERE d.stage='won')::int AS won_deals,COALESCE(SUM(d.amount) FILTER(WHERE d.stage='won'),0)::bigint AS deal_value,COALESCE(SUM(c.amount) FILTER(WHERE c.status<>'cancelled'),0)::bigint AS commissions,COUNT(l.id)::int AS leads
            FROM users u LEFT JOIN leads l ON l.agent_id=u.id LEFT JOIN deals d ON d.agent_id=u.id LEFT JOIN agent_commissions c ON c.agent_id=u.id
            WHERE u.role='agent' GROUP BY u.id,u.name,u.email ORDER BY deal_value DESC,commissions DESC LIMIT 20`),
          pool.query(`SELECT p.id,p.title,p.city,p.area,COUNT(DISTINCT v.id)::int AS views,COUNT(DISTINCT l.id)::int AS leads,COALESCE(SUM(d.amount) FILTER(WHERE d.stage='won'),0)::bigint AS won_value
            FROM properties p LEFT JOIN property_visits v ON v.property_id=p.id LEFT JOIN leads l ON l.property_id=p.id LEFT JOIN deals d ON d.property_id=p.id
            GROUP BY p.id,p.title,p.city,p.area ORDER BY won_value DESC,views DESC LIMIT 20`),
          pool.query(`SELECT p.code,p.name,COUNT(DISTINCT s.id)::int AS subscriptions,COALESCE(SUM(t.amount) FILTER(WHERE t.status='paid'),0)::bigint AS revenue
            FROM billing_plans p LEFT JOIN subscriptions s ON s.plan_id=p.id LEFT JOIN billing_transactions t ON t.subscription_id=s.id GROUP BY p.id,p.code,p.name ORDER BY revenue DESC`),
          pool.query(`SELECT
            (SELECT COALESCE(SUM(i.amount),0)::bigint FROM invoices i JOIN billing_transactions t ON t.id=i.transaction_id WHERE t.status='pending') AS accounts_receivable,
            (SELECT COALESCE(SUM(amount),0)::bigint FROM financial_payouts WHERE status IN('pending','processing')) AS accounts_payable,
            (SELECT COALESCE(SUM(amount),0)::bigint FROM financial_payouts WHERE status='paid') AS paid_out,
            (SELECT COALESCE(SUM(amount),0)::bigint FROM bi_expenses WHERE status IN('approved','paid')) AS operating_expenses`),
          pool.query(`SELECT COALESCE(AVG(x.net_revenue),0)::bigint AS monthly_average FROM (SELECT date_trunc('month',created_at) m,SUM(amount-refunded_amount) FILTER(WHERE status IN('paid','refunded')) net_revenue FROM billing_transactions WHERE created_at>=date_trunc('month',CURRENT_DATE)-INTERVAL '5 months' GROUP BY 1) x`)
        ]);
        const row=summary.rows[0]||{}; const avg=Number(forecast.rows[0]?.monthly_average||0);
        const revenue=Number(row.revenue||0), refunds=Number(row.refunds||0), expenses=Number(row.expenses||0), commissions=Number(row.commissions||0), customers=Math.max(1,Number(row.paying_customers||0));
        const cac=expenses/Math.max(1,Number(row.new_customers||row.customers||0));
        const ltv=revenue/customers;
        const netProfit=revenue-refunds-expenses-commissions;
        return json(res,200,{summary:{...row,net_profit:netProfit,cac:Math.round(cac),ltv:Math.round(ltv),gross_margin:revenue?Math.round((netProfit/revenue)*10000)/100:0},monthly:monthly.rows,agents:agents.rows,properties:properties.rows,plans:plans.rows,arap:arap.rows[0],forecast:{monthly_average:avg,next_3_months:[1,2,3].map(i=>({month:i,value:Math.round(avg*i*0+avg)}))}});
      }

      if(req.method==='GET'&&url.pathname==='/api/admin/bi/expenses'){
        const auth=requireRole(req,res,['admin']);if(!auth)return;const limit=Math.min(Math.max(Number(url.searchParams.get('limit')||100),1),300);
        const r=await pool.query(`SELECT e.*,u.name AS created_by_name FROM bi_expenses e LEFT JOIN users u ON u.id=e.created_by ORDER BY e.expense_date DESC,e.created_at DESC LIMIT $1`,[limit]);return json(res,200,{items:r.rows});
      }
      if(req.method==='POST'&&url.pathname==='/api/admin/bi/expenses'){
        if(!requireCsrf(req,res))return;const auth=requireRole(req,res,['admin']);if(!auth)return;const b=await readBody(req);const amount=Math.floor(Number(b.amount||0));if(!Number.isFinite(amount)||amount<=0)return json(res,400,{message:'مبلغ هزینه نامعتبر است.'});
        const r=await pool.query(`INSERT INTO bi_expenses(category,description,amount,currency,expense_date,status,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[String(b.category||'operating').slice(0,60),String(b.description||'').slice(0,255),amount,String(b.currency||'IRR').slice(0,10),b.expenseDate||new Date().toISOString().slice(0,10),['draft','approved','paid','cancelled'].includes(b.status)?b.status:'paid',auth.id]);await securityEvent(req,'bi.expense_created','warning',auth.id,{expenseId:r.rows[0].id,amount});return json(res,201,{item:r.rows[0]});
      }
      if(req.method==='GET'&&url.pathname==='/api/admin/bi/commissions'){
        const auth=requireRole(req,res,['admin']);if(!auth)return;const limit=Math.min(Math.max(Number(url.searchParams.get('limit')||100),1),300);
        const r=await pool.query(`SELECT c.*,u.name AS agent_name,u.email AS agent_email,d.stage,d.amount AS deal_amount FROM agent_commissions c JOIN users u ON u.id=c.agent_id LEFT JOIN deals d ON d.id=c.deal_id ORDER BY c.created_at DESC LIMIT $1`,[limit]);return json(res,200,{items:r.rows});
      }
      if(req.method==='POST'&&url.pathname==='/api/admin/bi/commissions'){
        if(!requireCsrf(req,res))return;const auth=requireRole(req,res,['admin']);if(!auth)return;const b=await readBody(req);const base=Math.max(0,Math.floor(Number(b.baseAmount||0)));const rate=Math.min(10000,Math.max(0,Math.floor(Number(b.rateBps||0))));const amount=Math.floor(base*rate/10000);if(!b.agentId||amount<0)return json(res,400,{message:'اطلاعات کمیسیون نامعتبر است.'});
        const r=await pool.query(`INSERT INTO agent_commissions(agent_id,deal_id,transaction_id,base_amount,rate_bps,amount,currency,status) VALUES($1,$2,$3,$4,$5,$6,$7,'accrued') RETURNING *`,[b.agentId,b.dealId||null,b.transactionId||null,base,rate,amount,String(b.currency||'IRR').slice(0,10)]);await securityEvent(req,'bi.commission_created','warning',auth.id,{commissionId:r.rows[0].id,agentId:b.agentId,amount});return json(res,201,{item:r.rows[0]});
      }
      if(req.method==='PUT'&&url.pathname.match(/^\/api\/admin\/bi\/commissions\/[0-9a-f-]+$/i)){
        if(!requireCsrf(req,res))return;const auth=requireRole(req,res,['admin']);if(!auth)return;const id=url.pathname.split('/').pop();const b=await readBody(req);const statuses=['accrued','approved','paid','cancelled'];if(!statuses.includes(b.status))return json(res,400,{message:'وضعیت کمیسیون نامعتبر است.'});
        const r=await pool.query(`UPDATE agent_commissions SET status=$1,paid_at=CASE WHEN $1='paid' THEN COALESCE(paid_at,NOW()) ELSE paid_at END WHERE id=$2 RETURNING *`,[b.status,id]);if(!r.rowCount)return json(res,404,{message:'کمیسیون پیدا نشد.'});await securityEvent(req,'bi.commission_status_changed','warning',auth.id,{commissionId:id,status:b.status});return json(res,200,{item:r.rows[0]});
      }

      // Phase 22 — Financial Admin & Accounting Center
      if(req.method==='GET'&&url.pathname==='/api/admin/finance/overview'){
        const auth=requireRole(req,res,['admin']);if(!auth)return;
        const months=Math.min(Math.max(Number(url.searchParams.get('months')||6),1),24);
        const [totals,monthly,plans,ledger,payouts]=await Promise.all([
          pool.query(`SELECT
            COALESCE(SUM(amount) FILTER (WHERE status IN ('paid','refunded')),0)::bigint AS revenue,
            COALESCE(SUM(refunded_amount),0)::bigint AS refunds,
            COALESCE(SUM(amount-refunded_amount) FILTER (WHERE status IN ('paid','refunded')),0)::bigint AS net_revenue,
            COUNT(*) FILTER (WHERE status='paid')::int AS paid_transactions,
            COUNT(*) FILTER (WHERE status='pending')::int AS pending_transactions,
            COUNT(*) FILTER (WHERE status='failed')::int AS failed_transactions,
            COUNT(*) FILTER (WHERE status='refunded')::int AS refunded_transactions
            FROM billing_transactions`),
          pool.query(`SELECT to_char(date_trunc('month',created_at),'YYYY-MM') AS month,
            COALESCE(SUM(amount) FILTER (WHERE status IN ('paid','refunded')),0)::bigint AS revenue,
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

      if(req.method==='GET'&&url.pathname==='/api/admin/security-events'){const auth=requireRole(req,res,['admin']);if(!auth)return;const limit=Math.min(Math.max(Number(url.searchParams.get('limit')||100),1),200);const r=await pool.query('SELECT id,user_id,event_type,severity,ip_address,user_agent,request_id,metadata,created_at FROM security_events ORDER BY created_at DESC LIMIT $1',[limit]);return json(res,200,{items:r.rows});}

      if (req.method === 'GET' && url.pathname === '/api/admin/stats') {
        const auth = requireRole(req, res, ['admin']); if (!auth) return;
        const [users, properties, pending, agents, leads, visits] = await Promise.all([
          pool.query('SELECT COUNT(*)::int AS count FROM users'),
          pool.query('SELECT COUNT(*)::int AS count FROM properties'),
          pool.query("SELECT COUNT(*)::int AS count FROM properties WHERE status='pending'"),
          pool.query("SELECT COUNT(*)::int AS count FROM users WHERE role='agent'"),
          pool.query('SELECT COUNT(*)::int AS count FROM leads WHERE status <> \'closed\''),
          pool.query('SELECT COUNT(*)::int AS count FROM property_visits')
        ]);
        return json(res, 200, { users: users.rows[0].count, properties: properties.rows[0].count, pending: pending.rows[0].count, agents: agents.rows[0].count, openLeads: leads.rows[0].count, visits: visits.rows[0].count });
      }

      if (req.method === 'GET' && url.pathname === '/api/admin/users') {
        const auth = requireRole(req, res, ['admin']); if (!auth) return;
        const q = String(url.searchParams.get('q') || '').trim();
        const values = [];
        let where = '';
        if (q) { values.push(`%${q}%`); where = 'WHERE name ILIKE $1 OR email ILIKE $1'; }
        const rows = await pool.query(`SELECT id,name,email,role,created_at FROM users ${where} ORDER BY created_at DESC LIMIT 100`, values);
        return json(res, 200, { items: rows.rows.map(publicUser).map((u,i)=>({...u, createdAt: rows.rows[i].created_at})) });
      }

      if (req.method === 'PUT' && url.pathname.match(/^\/api\/admin\/users\/[0-9a-f-]+\/role$/i)) {
        const auth = requireRole(req, res, ['admin']); if (!auth) return;
        const id = url.pathname.split('/')[4]; const { role } = await readBody(req);
        if (!['user','agent','admin'].includes(role)) return json(res, 400, { message: 'نقش نامعتبر است.' });
        const result = await pool.query('UPDATE users SET role=$1,updated_at=NOW() WHERE id=$2 RETURNING id,name,email,role', [role,id]);
        if (!result.rowCount) return json(res, 404, { message: 'کاربر پیدا نشد.' });
        await logActivity(auth.id, 'user.role_changed', 'user', id, { role });
        return json(res, 200, { user: publicUser(result.rows[0]) });
      }

      if (req.method === 'GET' && url.pathname === '/api/admin/properties') {
        const auth = requireRole(req, res, ['admin']); if (!auth) return;
        const status = String(url.searchParams.get('status') || '').trim();
        const values = []; let where = '';
        if (status) { values.push(status); where = 'WHERE p.status=$1'; }
        const rows = await pool.query(`SELECT p.*, u.name AS owner_name, u.email AS owner_email FROM properties p JOIN users u ON u.id=p.owner_id ${where} ORDER BY p.created_at DESC LIMIT 100`, values);
        return json(res, 200, { items: rows.rows.map(r => ({...propertyDto(r), ownerName:r.owner_name, ownerEmail:r.owner_email})) });
      }

      if (req.method === 'PUT' && url.pathname.match(/^\/api\/admin\/properties\/[0-9a-f-]+\/status$/i)) {
        const auth = requireRole(req, res, ['admin']); if (!auth) return;
        const id = url.pathname.split('/')[4]; const { status } = await readBody(req);
        if (!['pending','published','rejected','archived'].includes(status)) return json(res, 400, { message: 'وضعیت نامعتبر است.' });
        const result = await pool.query('UPDATE properties SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING *', [status,id]);
        if (!result.rowCount) return json(res, 404, { message: 'ملک پیدا نشد.' });
        await logActivity(auth.id, 'property.status_changed', 'property', id, { status });
        return json(res, 200, { item: propertyDto(result.rows[0]) });
      }

      if (req.method === 'GET' && url.pathname === '/api/admin/activity') {
        const auth = requireRole(req, res, ['admin']); if (!auth) return;
        const rows = await pool.query(`SELECT a.id,a.action,a.entity_type,a.entity_id,a.metadata,a.created_at,u.name AS user_name FROM activity_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 50`);
        return json(res, 200, { items: rows.rows });
      }

      // Phase 8 — Real Estate CRM APIs
      if (req.method === 'GET' && url.pathname === '/api/crm/summary') {
        const auth = requireRole(req, res, ['agent','admin']); if (!auth) return;
        const agentId = auth.role === 'admin' && url.searchParams.get('agentId') ? url.searchParams.get('agentId') : auth.id;
        const [leads, viewings, tasks, deals] = await Promise.all([
          pool.query("SELECT COUNT(*)::int AS count FROM leads WHERE agent_id=$1 AND status <> 'closed'", [agentId]),
          pool.query("SELECT COUNT(*)::int AS count FROM viewings WHERE agent_id=$1 AND status IN ('scheduled','confirmed')", [agentId]),
          pool.query("SELECT COUNT(*)::int AS count FROM crm_tasks WHERE agent_id=$1 AND status='open'", [agentId]),
          pool.query("SELECT COUNT(*)::int AS count FROM deals WHERE agent_id=$1 AND stage NOT IN ('won','lost')", [agentId])
        ]);
        return json(res, 200, { openLeads: leads.rows[0].count, upcomingViewings: viewings.rows[0].count, openTasks: tasks.rows[0].count, activeDeals: deals.rows[0].count });
      }

      if (req.method === 'GET' && url.pathname === '/api/crm/leads') {
        const auth = requireRole(req, res, ['agent','admin']); if (!auth) return;
        const agentId = auth.role === 'admin' && url.searchParams.get('agentId') ? url.searchParams.get('agentId') : auth.id;
        const rows = await pool.query(`SELECT l.*, p.title AS property_title, u.name AS agent_name,
          (SELECT COUNT(*)::int FROM lead_activities la WHERE la.lead_id=l.id) AS activity_count,
          (SELECT MAX(la.created_at) FROM lead_activities la WHERE la.lead_id=l.id) AS last_activity
          FROM leads l LEFT JOIN properties p ON p.id=l.property_id LEFT JOIN users u ON u.id=l.agent_id
          WHERE l.agent_id=$1 ORDER BY l.created_at DESC LIMIT 100`, [agentId]);
        return json(res, 200, { items: rows.rows });
      }

      const crmLeadMatch = url.pathname.match(/^\/api\/crm\/leads\/([0-9a-f-]+)$/i);
      if (req.method === 'GET' && crmLeadMatch) {
        const auth = requireRole(req, res, ['agent','admin']); if (!auth) return;
        const result = await pool.query(`SELECT l.*, p.title AS property_title, p.city, p.area FROM leads l LEFT JOIN properties p ON p.id=l.property_id WHERE l.id=$1 AND l.agent_id=$2`, [crmLeadMatch[1], auth.id]);
        if (!result.rowCount) return json(res, 404, { message:'Lead پیدا نشد.' });
        const activities = await pool.query(`SELECT la.*,u.name AS user_name FROM lead_activities la LEFT JOIN users u ON u.id=la.user_id WHERE la.lead_id=$1 ORDER BY la.created_at DESC`, [crmLeadMatch[1]]);
        return json(res, 200, { item: result.rows[0], activities: activities.rows });
      }

      const crmActivityMatch = url.pathname.match(/^\/api\/crm\/leads\/([0-9a-f-]+)\/activities$/i);
      if (req.method === 'POST' && crmActivityMatch) {
        const auth = requireRole(req, res, ['agent','admin']); if (!auth) return;
        const data = await readBody(req);
        const owns = await pool.query('SELECT id FROM leads WHERE id=$1 AND agent_id=$2',[crmActivityMatch[1],auth.id]);
        if (!owns.rowCount) return json(res,404,{message:'Lead پیدا نشد.'});
        if (!String(data.body||'').trim()) return json(res,400,{message:'متن فعالیت الزامی است.'});
        const result = await pool.query('INSERT INTO lead_activities(lead_id,user_id,activity_type,body) VALUES($1,$2,$3,$4) RETURNING *',[crmActivityMatch[1],auth.id,String(data.activityType||'note'),String(data.body).trim()]);
        await logActivity(auth.id,'crm.lead_activity_created','lead',crmActivityMatch[1]);
        return json(res,201,{item:result.rows[0]});
      }

      if (req.method === 'GET' && url.pathname === '/api/crm/viewings') {
        const auth = requireRole(req, res, ['agent','admin']); if (!auth) return;
        const agentId = auth.role === 'admin' && url.searchParams.get('agentId') ? url.searchParams.get('agentId') : auth.id;
        const rows = await pool.query(`SELECT v.*, l.name AS lead_name, l.phone AS lead_phone, p.title AS property_title
          FROM viewings v LEFT JOIN leads l ON l.id=v.lead_id LEFT JOIN properties p ON p.id=v.property_id
          WHERE v.agent_id=$1 ORDER BY v.scheduled_at ASC LIMIT 100`, [agentId]);
        return json(res,200,{items:rows.rows});
      }

      if (req.method === 'POST' && url.pathname === '/api/crm/viewings') {
        const auth = requireRole(req,res,['agent','admin']); if(!auth)return;
        const data=await readBody(req);
        if(!data.scheduledAt) return json(res,400,{message:'زمان بازدید الزامی است.'});
        const result=await pool.query(`INSERT INTO viewings(lead_id,property_id,agent_id,scheduled_at,status,notes) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[data.leadId||null,data.propertyId||null,auth.id,new Date(data.scheduledAt),String(data.status||'scheduled'),String(data.notes||'')]);
        await logActivity(auth.id,'crm.viewing_created','viewing',result.rows[0].id);
        if(data.leadId){ const lr=await pool.query('SELECT user_id FROM leads WHERE id=$1',[data.leadId]); if(lr.rows[0]?.user_id) await createNotification(lr.rows[0].user_id,'viewing','قرار بازدید ثبت شد','یک قرار بازدید برای درخواست شما ثبت شده است.','viewing',result.rows[0].id); }
        return json(res,201,{item:result.rows[0]});
      }

      const viewingMatch=url.pathname.match(/^\/api\/crm\/viewings\/([0-9a-f-]+)$/i);
      if(req.method==='PUT' && viewingMatch){const auth=requireRole(req,res,['agent','admin']);if(!auth)return;const d=await readBody(req);const r=await pool.query(`UPDATE viewings SET status=COALESCE($1,status),scheduled_at=COALESCE($2,scheduled_at),notes=COALESCE($3,notes),updated_at=NOW() WHERE id=$4 AND agent_id=$5 RETURNING *`,[d.status,d.scheduledAt?new Date(d.scheduledAt):null,d.notes,viewingMatch[1],auth.id]);if(!r.rowCount)return json(res,404,{message:'بازدید پیدا نشد.'});return json(res,200,{item:r.rows[0]});}

      if(req.method==='GET' && url.pathname==='/api/crm/tasks'){const auth=requireRole(req,res,['agent','admin']);if(!auth)return;const rows=await pool.query(`SELECT t.*,l.name AS lead_name,p.title AS property_title FROM crm_tasks t LEFT JOIN leads l ON l.id=t.lead_id LEFT JOIN properties p ON p.id=t.property_id WHERE t.agent_id=$1 ORDER BY (t.status='open') DESC,t.due_at ASC NULLS LAST LIMIT 100`,[auth.id]);return json(res,200,{items:rows.rows});}
      if(req.method==='POST' && url.pathname==='/api/crm/tasks'){const auth=requireRole(req,res,['agent','admin']);if(!auth)return;const d=await readBody(req);if(!String(d.title||'').trim())return json(res,400,{message:'عنوان وظیفه الزامی است.'});const r=await pool.query(`INSERT INTO crm_tasks(agent_id,lead_id,property_id,title,due_at,priority,notes) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[auth.id,d.leadId||null,d.propertyId||null,String(d.title).trim(),d.dueAt?new Date(d.dueAt):null,String(d.priority||'medium'),String(d.notes||'')]);await logActivity(auth.id,'crm.task_created','task',r.rows[0].id);return json(res,201,{item:r.rows[0]});}
      const taskMatch=url.pathname.match(/^\/api\/crm\/tasks\/([0-9a-f-]+)$/i);
      if(req.method==='PUT' && taskMatch){const auth=requireRole(req,res,['agent','admin']);if(!auth)return;const d=await readBody(req);const r=await pool.query(`UPDATE crm_tasks SET status=COALESCE($1,status),title=COALESCE($2,title),priority=COALESCE($3,priority),due_at=COALESCE($4,due_at),notes=COALESCE($5,notes),updated_at=NOW() WHERE id=$6 AND agent_id=$7 RETURNING *`,[d.status,d.title,d.priority,d.dueAt?new Date(d.dueAt):null,d.notes,taskMatch[1],auth.id]);if(!r.rowCount)return json(res,404,{message:'وظیفه پیدا نشد.'});return json(res,200,{item:r.rows[0]});}

      if(req.method==='GET' && url.pathname==='/api/crm/deals'){const auth=requireRole(req,res,['agent','admin']);if(!auth)return;const rows=await pool.query(`SELECT d.*,l.name AS lead_name,p.title AS property_title FROM deals d LEFT JOIN leads l ON l.id=d.lead_id LEFT JOIN properties p ON p.id=d.property_id WHERE d.agent_id=$1 ORDER BY d.updated_at DESC LIMIT 100`,[auth.id]);return json(res,200,{items:rows.rows});}
      if(req.method==='POST' && url.pathname==='/api/crm/deals'){const auth=requireRole(req,res,['agent','admin']);if(!auth)return;const d=await readBody(req);const r=await pool.query(`INSERT INTO deals(lead_id,property_id,agent_id,stage,amount,notes) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[d.leadId||null,d.propertyId||null,auth.id,String(d.stage||'negotiation'),Number(d.amount||0),String(d.notes||'')]);await logActivity(auth.id,'crm.deal_created','deal',r.rows[0].id);return json(res,201,{item:r.rows[0]});}
      const dealMatch=url.pathname.match(/^\/api\/crm\/deals\/([0-9a-f-]+)$/i);
      if(req.method==='PUT' && dealMatch){const auth=requireRole(req,res,['agent','admin']);if(!auth)return;const d=await readBody(req);const r=await pool.query(`UPDATE deals SET stage=COALESCE($1,stage),amount=COALESCE($2,amount),notes=COALESCE($3,notes),updated_at=NOW() WHERE id=$4 AND agent_id=$5 RETURNING *`,[d.stage,d.amount===undefined?null:Number(d.amount),d.notes,dealMatch[1],auth.id]);if(!r.rowCount)return json(res,404,{message:'معامله پیدا نشد.'});return json(res,200,{item:r.rows[0]});}

      if (req.method === 'GET' && url.pathname === '/api/agent/stats') {
        const auth = requireRole(req, res, ['agent','admin']); if (!auth) return;
        const owner = auth.role === 'admin' ? null : auth.id;
        const values = owner ? [owner] : [];
        const where = owner ? 'WHERE owner_id=$1' : '';
        const [all, published, pending, visits, leads] = await Promise.all([
          pool.query(`SELECT COUNT(*)::int AS count FROM properties ${where}`, values),
          pool.query(`SELECT COUNT(*)::int AS count FROM properties ${where ? where+' AND' : 'WHERE'} status='published'`, values),
          pool.query(`SELECT COUNT(*)::int AS count FROM properties ${where ? where+' AND' : 'WHERE'} status='pending'`, values),
          pool.query(owner ? 'SELECT COUNT(*)::int AS count FROM property_visits v JOIN properties p ON p.id=v.property_id WHERE p.owner_id=$1' : 'SELECT COUNT(*)::int AS count FROM property_visits', owner ? [owner] : []),
          pool.query(owner ? 'SELECT COUNT(*)::int AS count FROM leads WHERE agent_id=$1 AND status <> \'closed\'' : "SELECT COUNT(*)::int AS count FROM leads WHERE status <> 'closed'", owner ? [owner] : [])
        ]);
        return json(res, 200, { listings:all.rows[0].count, published:published.rows[0].count, pending:pending.rows[0].count, visits:visits.rows[0].count, openLeads:leads.rows[0].count });
      }

      if (req.method === 'GET' && url.pathname === '/api/agent/leads') {
        const auth = requireRole(req, res, ['agent','admin']); if (!auth) return;
        const rows = await pool.query(auth.role === 'admin' ? `SELECT l.*,p.title AS property_title FROM leads l LEFT JOIN properties p ON p.id=l.property_id ORDER BY l.created_at DESC LIMIT 100` : `SELECT l.*,p.title AS property_title FROM leads l LEFT JOIN properties p ON p.id=l.property_id WHERE l.agent_id=$1 ORDER BY l.created_at DESC LIMIT 100`, auth.role === 'admin' ? [] : [auth.id]);
        return json(res, 200, { items: rows.rows });
      }

      if (req.method === 'PUT' && url.pathname.match(/^\/api\/agent\/leads\/[0-9a-f-]+$/i)) {
        const auth = requireRole(req, res, ['agent','admin']); if (!auth) return;
        const id = url.pathname.split('/').pop(); const { status } = await readBody(req);
        if (!['new','contacted','qualified','closed'].includes(status)) return json(res, 400, { message:'وضعیت Lead نامعتبر است.' });
        const query = auth.role === 'admin' ? 'UPDATE leads SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING *' : 'UPDATE leads SET status=$1,updated_at=NOW() WHERE id=$2 AND agent_id=$3 RETURNING *';
        const args = auth.role === 'admin' ? [status,id] : [status,id,auth.id];
        const result = await pool.query(query,args);
        if (!result.rowCount) return json(res,404,{message:'Lead پیدا نشد یا دسترسی ندارید.'});
        return json(res,200,{item:result.rows[0]});
      }

      // Phase 9 — Notification Center
      if (req.method === 'GET' && url.pathname === '/api/notifications') {
        const auth = requireAuth(req,res); if (!auth) return;
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 30)));
        const rows = await pool.query('SELECT id,type,title,body,entity_type,entity_id,is_read,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT $2',[auth.id,limit]);
        const unread = await pool.query('SELECT COUNT(*)::int AS count FROM notifications WHERE user_id=$1 AND is_read=false',[auth.id]);
        return json(res,200,{items:rows.rows,unread:unread.rows[0].count});
      }
      const notificationMatch = url.pathname.match(/^\/api\/notifications\/([0-9a-f-]+)\/read$/i);
      if (req.method === 'PUT' && notificationMatch) {
        const auth = requireAuth(req,res); if (!auth) return;
        const r = await pool.query('UPDATE notifications SET is_read=true WHERE id=$1 AND user_id=$2 RETURNING id',[notificationMatch[1],auth.id]);
        if(!r.rowCount) return json(res,404,{message:'اعلان پیدا نشد.'});
        return json(res,200,{ok:true});
      }
      if (req.method === 'PUT' && url.pathname === '/api/notifications/read-all') {
        const auth = requireAuth(req,res); if (!auth) return;
        await pool.query('UPDATE notifications SET is_read=true WHERE user_id=$1 AND is_read=false',[auth.id]);
        return json(res,200,{ok:true});
      }

      // Phase 9 — Internal Messaging
      if (req.method === 'GET' && url.pathname === '/api/messages/conversations') {
        const auth = requireAuth(req,res); if (!auth) return;
        const rows = await pool.query(`SELECT c.id,c.subject,c.created_at,c.updated_at,
          (SELECT m.body FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message,
          (SELECT m.created_at FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message_at,
          (SELECT COUNT(*)::int FROM messages m WHERE m.conversation_id=c.id AND m.sender_id<>$1 AND m.created_at>COALESCE(cm.last_read_at,'epoch')) AS unread_count
          FROM conversations c JOIN conversation_members cm ON cm.conversation_id=c.id AND cm.user_id=$1
          ORDER BY COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id=c.id),c.updated_at) DESC`,[auth.id]);
        return json(res,200,{items:rows.rows});
      }
      if (req.method === 'POST' && url.pathname === '/api/messages/conversations') {
        const auth = requireAuth(req,res); if (!auth) return;
        const d=await readBody(req); const memberId=String(d.userId||''); const subject=String(d.subject||'').trim();
        if(!memberId || memberId===auth.id) return json(res,400,{message:'گیرنده پیام معتبر نیست.'});
        const member=await pool.query('SELECT id,name,role FROM users WHERE id=$1',[memberId]); if(!member.rowCount)return json(res,404,{message:'کاربر مقصد پیدا نشد.'});
        const c=await pool.query('INSERT INTO conversations(created_by,subject) VALUES($1,$2) RETURNING *',[auth.id,subject]);
        await pool.query('INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2),($1,$3)',[c.rows[0].id,auth.id,memberId]);
        await createNotification(memberId,'message','پیام جدید',`${getUserNamePlaceholder()} برای شما گفتگو ایجاد کرد.`,'conversation',c.rows[0].id);
        return json(res,201,{item:c.rows[0],member:member.rows[0]});
      }
      const conversationMatch=url.pathname.match(/^\/api\/messages\/conversations\/([0-9a-f-]+)$/i);
      if(req.method==='GET' && conversationMatch){
        const auth=requireAuth(req,res);if(!auth)return;
        const member=await pool.query('SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2',[conversationMatch[1],auth.id]);
        if(!member.rowCount)return json(res,403,{message:'به این گفتگو دسترسی ندارید.'});
        const c=await pool.query('SELECT c.id,c.subject,c.created_at,c.updated_at FROM conversations c WHERE c.id=$1',[conversationMatch[1]]);
        const m=await pool.query(`SELECT m.id,m.body,m.created_at,m.sender_id,u.name AS sender_name FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.conversation_id=$1 ORDER BY m.created_at ASC`,[conversationMatch[1]]);
        await pool.query('UPDATE conversation_members SET last_read_at=NOW() WHERE conversation_id=$1 AND user_id=$2',[conversationMatch[1],auth.id]);
        return json(res,200,{conversation:c.rows[0],messages:m.rows});
      }
      const messagesMatch=url.pathname.match(/^\/api\/messages\/conversations\/([0-9a-f-]+)\/messages$/i);
      if(req.method==='POST' && messagesMatch){
        const auth=requireAuth(req,res);if(!auth)return;
        const member=await pool.query('SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2',[messagesMatch[1],auth.id]);
        if(!member.rowCount)return json(res,403,{message:'به این گفتگو دسترسی ندارید.'});
        const d=await readBody(req); if(!String(d.body||'').trim())return json(res,400,{message:'متن پیام الزامی است.'});
        const m=await pool.query('INSERT INTO messages(conversation_id,sender_id,body) VALUES($1,$2,$3) RETURNING *',[messagesMatch[1],auth.id,String(d.body).trim()]);
        await pool.query('UPDATE conversations SET updated_at=NOW() WHERE id=$1',[messagesMatch[1]]);
        const other=await pool.query('SELECT user_id FROM conversation_members WHERE conversation_id=$1 AND user_id<>$2',[messagesMatch[1],auth.id]);
        for(const row of other.rows) await createNotification(row.user_id,'message','پیام جدید','یک پیام جدید برای شما ارسال شده است.','conversation',messagesMatch[1]);
        return json(res,201,{item:m.rows[0]});
      }
      function getUserNamePlaceholder(){ return 'کاربر'; }

      if (req.method === 'GET' && url.pathname === '/api/analytics/overview') {
        const auth = requireRole(req, res, ['agent','admin']); if (!auth) return;
        const isAgent = auth.role === 'agent';
        const propScope = isAgent ? 'WHERE p.owner_id=$1' : '';
        const propScopeValues = isAgent ? [auth.id] : [];
        const propJoin = isAgent ? 'JOIN properties p ON p.id=v.property_id AND p.owner_id=$1' : '';
        const leadScope = isAgent ? 'WHERE l.agent_id=$1' : '';
        const dealScope = isAgent ? 'WHERE d.agent_id=$1' : '';
        const baseArgs = isAgent ? [auth.id] : [];
        const [summary, series, cities, topProperties, agents, statuses] = await Promise.all([
          pool.query(`SELECT
            (SELECT COUNT(*)::int FROM properties p ${propScope}) AS properties,
            (SELECT COUNT(*)::int FROM properties p ${propScope} ${isAgent?'AND p.status=\'published\'':''}) AS published,
            (SELECT COUNT(*)::int FROM property_visits v ${propJoin}) AS visits,
            (SELECT COUNT(DISTINCT COALESCE(v.user_id::text,'anon:'||v.id::text))::int FROM property_visits v ${propJoin}) AS unique_visitors,
            (SELECT COUNT(*)::int FROM leads l ${leadScope}) AS leads,
            (SELECT COUNT(*)::int FROM leads l ${leadScope} ${isAgent?'AND l.status IN (\'qualified\',\'closed\')':''}) AS qualified_leads,
            (SELECT COUNT(*)::int FROM deals d ${dealScope} ${isAgent?'AND d.stage=\'won\'':''}) AS won_deals,
            (SELECT COALESCE(SUM(d.amount),0)::bigint FROM deals d ${dealScope} ${isAgent?'AND d.stage=\'won\'':''}) AS revenue`, baseArgs),
          pool.query(`WITH months AS (SELECT date_trunc('month', CURRENT_DATE) - (n || ' months')::interval AS month FROM generate_series(5,0,-1) n)
            SELECT to_char(m.month,'YYYY-MM') AS key,
              COALESCE((SELECT COUNT(*) FROM property_visits v ${isAgent?'JOIN properties pp ON pp.id=v.property_id AND pp.owner_id=$1':''} WHERE v.visited_at >= m.month AND v.visited_at < m.month + interval '1 month'),0)::int AS visits,
              COALESCE((SELECT COUNT(*) FROM leads l ${isAgent?'WHERE l.agent_id=$1 AND':'WHERE'} l.created_at >= m.month AND l.created_at < m.month + interval '1 month'),0)::int AS leads,
              COALESCE((SELECT COUNT(*) FROM deals d ${isAgent?'WHERE d.agent_id=$1 AND':'WHERE'} d.created_at >= m.month AND d.created_at < m.month + interval '1 month' AND d.stage='won'),0)::int AS won_deals
            FROM months m ORDER BY m.month`, baseArgs),
          pool.query(`SELECT p.city, COUNT(v.id)::int AS views FROM property_visits v JOIN properties p ON p.id=v.property_id ${isAgent?'WHERE p.owner_id=$1':''} GROUP BY p.city ORDER BY views DESC LIMIT 6`, baseArgs),
          pool.query(`SELECT p.id,p.title,p.city,p.area,COUNT(v.id)::int AS views FROM properties p LEFT JOIN property_visits v ON v.property_id=p.id ${propScope} GROUP BY p.id ORDER BY views DESC,p.created_at DESC LIMIT 6`, baseArgs),
          pool.query(`SELECT u.id,u.name,COUNT(DISTINCT p.id)::int AS listings,COUNT(DISTINCT l.id)::int AS leads,COUNT(DISTINCT d.id) FILTER (WHERE d.stage='won')::int AS won_deals,COALESCE(SUM(d.amount) FILTER (WHERE d.stage='won'),0)::bigint AS revenue FROM users u LEFT JOIN properties p ON p.owner_id=u.id LEFT JOIN leads l ON l.agent_id=u.id LEFT JOIN deals d ON d.agent_id=u.id WHERE u.role='agent' GROUP BY u.id ORDER BY won_deals DESC,leads DESC LIMIT 8`),
          pool.query(`SELECT status,COUNT(*)::int AS count FROM properties ${isAgent?'WHERE owner_id=$1':''} GROUP BY status ORDER BY count DESC`, baseArgs)
        ]);
        const r=summary.rows[0]||{};
        const leads=Number(r.leads||0), qualified=Number(r.qualified_leads||0), won=Number(r.won_deals||0);
        return json(res,200,{summary:{properties:Number(r.properties||0),published:Number(r.published||0),visits:Number(r.visits||0),uniqueVisitors:Number(r.unique_visitors||0),leads,qualifiedLeads:qualified,wonDeals:won,revenue:Number(r.revenue||0),leadConversion:leads?Math.round((qualified/leads)*1000)/10:0,dealConversion:leads?Math.round((won/leads)*1000)/10:0},series:series.rows.map(x=>({...x,month:x.key})),cities:cities.rows,topProperties:topProperties.rows,agents:agents.rows.map(x=>({...x,listings:Number(x.listings),leads:Number(x.leads),wonDeals:Number(x.won_deals),revenue:Number(x.revenue)})),statuses:statuses.rows});
      }


      // Phase 28 — AI Agents & Autonomous Real Estate Copilot: permissioned tools, plans, runs and audited actions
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
          const title=String(input.title||'پیگیری Lead').trim().slice(0,160); if(!title)throw new Error('عنوان Task الزامی است.'); const r=await pool.query(`INSERT INTO crm_tasks(title,notes,status,priority,due_at,lead_id,agent_id,created_at,updated_at) VALUES($1,$2,'open',$3,$4,$5,$6,NOW(),NOW()) RETURNING *`,[title,String(input.description||input.notes||'').slice(0,1000),['low','medium','high'].includes(input.priority)?input.priority:'medium',input.due_at||null,leadId||null,auth.id]); return {tool,mutating:true,data:r.rows[0]};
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


      // Phase 29 — AI Workflow Automation & Multi-Agent Orchestration
      if(req.method==='GET'&&url.pathname==='/api/admin/ai/workflows'){
        const auth=requireAgentRole(req,res); if(!auth)return;
        const [w,r]=await Promise.all([
          pool.query(`SELECT id,name,description,trigger,schedule,steps,enabled,created_at,updated_at FROM ai_workflows WHERE owner_id=$1 OR $2='admin' ORDER BY created_at DESC LIMIT 50`,[auth.id,auth.role]),
          pool.query(`SELECT r.id,r.status,r.mode,r.steps_executed,r.latency_ms,r.created_at,w.name AS workflow_name FROM ai_workflow_runs r JOIN ai_workflows w ON w.id=r.workflow_id WHERE r.user_id=$1 OR $2='admin' ORDER BY r.created_at DESC LIMIT 50`,[auth.id,auth.role])
        ]); return json(res,200,{workflows:w.rows,runs:r.rows});
      }
      if(req.method==='POST'&&url.pathname==='/api/admin/ai/workflows'){
        const auth=requireAgentRole(req,res); if(!auth||!requireCsrf(req,res))return; const body=await readBody(req);
        const name=String(body.name||'').trim().slice(0,160); if(!name)return json(res,400,{message:'نام Workflow الزامی است.'});
        const allowed=['lead_score','recommend_properties','summarize_crm','analyze_deal','create_task','draft_message'];
        const steps=Array.isArray(body.steps)?body.steps.slice(0,8).map(x=>({type:String(x.type||''),label:String(x.label||x.type||'').slice(0,120),enabled:x.enabled!==false})).filter(x=>allowed.includes(x.type)):[];
        const trigger=['manual','lead_created','lead_updated','deal_updated','schedule'].includes(body.trigger)?body.trigger:'manual'; const schedule=body.trigger==='schedule'?String(body.schedule||'').slice(0,80):null;
        const r=await pool.query(`INSERT INTO ai_workflows(owner_id,name,description,trigger,schedule,steps) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[auth.id,name,String(body.description||'').slice(0,1000),trigger,schedule,JSON.stringify(steps)]);
        await aiAudit({userId:auth.id,action:'workflow_created',inputText:name,outputText:JSON.stringify(r.rows[0]),metadata:{workflowId:r.rows[0].id}}); return json(res,201,{workflow:r.rows[0]});
      }
      const runWorkflow=async({workflow,auth,mode='plan',eventPayload={}})=>{
        const run=await pool.query(`INSERT INTO ai_workflow_runs(workflow_id,user_id,mode,status,approval_status) VALUES($1,$2,$3,'running',$4) RETURNING id`,[workflow.id,auth.id,mode,'none']);
        const started=Date.now(),results=[],errors=[],approvals=[];
        for(const step of (workflow.steps||[]).filter(x=>x.enabled!==false)){
          try{
            const input={...(step.input||{}),...(eventPayload||{})};
            const mutating=['create_task'].includes(step.type);
            if(mutating && mode!=='execute'){
              const a=await pool.query(`INSERT INTO ai_workflow_approvals(run_id,step_type,input,status,requested_by) VALUES($1,$2,$3,'pending',$4) RETURNING id`,[run.rows[0].id,step.type,JSON.stringify(input),auth.id]);
              approvals.push(a.rows[0].id); results.push({type:step.type,status:'approval_required',mutating:true,approvalId:a.rows[0].id});
            }else if(['lead_score','recommend_properties','summarize_crm','analyze_deal','draft_message'].includes(step.type)){
              results.push({type:step.type,status:'ready',mutating:false});
            }else if(step.type==='create_task'){
              const out=await runCopilotTool({tool:'create_task',input,auth,execute:true}); results.push({type:step.type,status:'completed',mutating:true,data:out.data});
            }else{ results.push({type:step.type,status:'skipped',mutating:false}); }
          }catch(e){errors.push({type:step.type,message:e.message});}
        }
        const approvalStatus=approvals.length?'pending':'none'; const status=errors.length?'failed':approvals.length?'completed':'completed';
        const latency=Date.now()-started; await pool.query(`UPDATE ai_workflow_runs SET status=$1,approval_status=$2,steps_executed=$3,latency_ms=$4,results=$5,error=$6,updated_at=NOW() WHERE id=$7`,[status,approvalStatus,results.length,latency,JSON.stringify(results),errors.length?JSON.stringify(errors):null,run.rows[0].id]);
        await aiAudit({userId:auth.id,action:'workflow_run',inputText:workflow.name,outputText:JSON.stringify(results),metadata:{workflowId:workflow.id,runId:run.rows[0].id,mode,approvals:approvals.length,eventPayloadKeys:Object.keys(eventPayload||{})}});
        return {runId:run.rows[0].id,status,stepsExecuted:results.length,results,errors,approvalIds:approvals};
      };
      if(req.method==='POST'&&/^\/api\/admin\/ai\/workflows\/[0-9a-f-]+\/run$/i.test(url.pathname)){
        const auth=requireAgentRole(req,res); if(!auth||!requireCsrf(req,res))return; const body=await readBody(req); const id=url.pathname.split('/')[5];
        const wr=await pool.query(`SELECT * FROM ai_workflows WHERE id=$1 AND (owner_id=$2 OR $3='admin')`,[id,auth.id,auth.role]); if(!wr.rowCount)return json(res,404,{message:'Workflow پیدا نشد.'});
        const result=await runWorkflow({workflow:wr.rows[0],auth,mode:body.mode==='execute'?'execute':'plan',eventPayload:body.payload||{}}); return json(res,200,result);
      }
      if(req.method==='POST'&&url.pathname==='/api/admin/ai/events'){
        const auth=requireAgentRole(req,res); if(!auth||!requireCsrf(req,res))return; const body=await readBody(req); const eventType=String(body.eventType||'').trim(); if(!['lead_created','lead_updated','deal_updated'].includes(eventType))return json(res,400,{message:'Event نامعتبر است.'});
        const ev=await pool.query(`INSERT INTO ai_workflow_events(event_type,payload,source,status) VALUES($1,$2,$3,'received') RETURNING id`,[eventType,JSON.stringify(body.payload||{}),String(body.source||'admin').slice(0,80)]);
        const ws=await pool.query(`SELECT * FROM ai_workflows WHERE enabled=true AND trigger=$1 ORDER BY created_at ASC`,[eventType]); let triggered=0,runIds=[]; for(const workflow of ws.rows){const result=await runWorkflow({workflow,auth,mode:'plan',eventPayload:body.payload||{}});triggered++;runIds.push(result.runId);}
        await pool.query(`UPDATE ai_workflow_events SET status='processed',triggered_count=$1 WHERE id=$2`,[triggered,ev.rows[0].id]); return json(res,202,{eventId:ev.rows[0].id,triggered,runIds});
      }
      if(req.method==='GET'&&url.pathname==='/api/admin/ai/approvals'){
        const auth=requireAgentRole(req,res); if(!auth)return; const q=await pool.query(`SELECT a.id,a.step_type,a.status,a.decision_note,a.created_at,a.decided_at,r.id AS run_id,w.name AS workflow_name FROM ai_workflow_approvals a JOIN ai_workflow_runs r ON r.id=a.run_id JOIN ai_workflows w ON w.id=r.workflow_id WHERE a.status='pending' AND (a.requested_by=$1 OR $2='admin') ORDER BY a.created_at DESC LIMIT 50`,[auth.id,auth.role]); return json(res,200,{items:q.rows});
      }
      if(req.method==='POST'&&/^\/api\/admin\/ai\/approvals\/[0-9a-f-]+\/decision$/i.test(url.pathname)){
        const auth=requireAgentRole(req,res); if(!auth||!requireCsrf(req,res))return; const id=url.pathname.split('/')[5]; const body=await readBody(req); const decision=body.decision==='approved'?'approved':'rejected';
        const a=await pool.query(`SELECT a.*,r.workflow_id,r.user_id,w.name AS workflow_name FROM ai_workflow_approvals a JOIN ai_workflow_runs r ON r.id=a.run_id JOIN ai_workflows w ON w.id=r.workflow_id WHERE a.id=$1 AND (a.requested_by=$2 OR $3='admin') FOR UPDATE`,[id,auth.id,auth.role]); if(!a.rowCount)return json(res,404,{message:'Approval پیدا نشد.'});
        const row=a.rows[0]; if(row.status!=='pending')return json(res,409,{message:'این Approval قبلاً تعیین تکلیف شده است.'});
        await pool.query(`UPDATE ai_workflow_approvals SET status=$1,decided_by=$2,decision_note=$3,decided_at=NOW() WHERE id=$4`,[decision,auth.id,String(body.note||'').slice(0,500),id]);
        let executed=null; if(decision==='approved'&&row.step_type==='create_task'){const input=typeof row.input==='string'?JSON.parse(row.input):row.input; executed=await runCopilotTool({tool:'create_task',input,auth,execute:true});}
        const pending=await pool.query(`SELECT count(*)::int AS n FROM ai_workflow_approvals WHERE run_id=$1 AND status='pending'`,[row.run_id]); if(!pending.rows[0].n)await pool.query(`UPDATE ai_workflow_runs SET approval_status='resolved',updated_at=NOW() WHERE id=$1`,[row.run_id]);
        await aiAudit({userId:auth.id,action:'workflow_approval_decision',inputText:row.workflow_name,outputText:JSON.stringify({decision,approvalId:id}),metadata:{runId:row.run_id,decision}}); return json(res,200,{ok:true,decision,executed});
      }

      // Phase 25 — AI/ML Production Platform: provider abstraction, prompt/model registry, audit and semantic retrieval
      const aiHashVector = (input, dimensions=64) => {
        const vec = new Array(dimensions).fill(0); const tokens = String(input||'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim().split(/\s+/).filter(Boolean);
        for (const token of tokens) { const digest=crypto.createHash('sha256').update(token).digest(); for(let i=0;i<digest.length;i++){vec[digest[i]%dimensions] += (digest[(i+7)%digest.length]/255)*(i%2?-.7:.7);} }
        const norm=Math.sqrt(vec.reduce((a,b)=>a+b*b,0))||1; return vec.map(x=>Math.round((x/norm)*100000)/100000);
      };
      const cosine=(a,b)=>{if(!Array.isArray(a)||!Array.isArray(b)||!a.length||a.length!==b.length)return 0;let dot=0,na=0,nb=0;for(let i=0;i<a.length;i++){dot+=Number(a[i])*Number(b[i]);na+=Number(a[i])**2;nb+=Number(b[i])**2;}return na&&nb?dot/(Math.sqrt(na)*Math.sqrt(nb)):0;};
      const vectorLiteral=v=>`[${v.map(x=>Number(x).toFixed(8)).join(',')}]`;
      const chunkText=(text,size=900)=>{const clean=String(text||'').replace(/\s+/g,' ').trim();const out=[];for(let i=0;i<clean.length;i+=size)out.push(clean.slice(i,i+size));return out.length?out:[''];};
      const embedTexts=async(texts)=>{
        const clean=texts.map(x=>String(x||'').slice(0,8000));
        if(AI_EMBEDDING_PROVIDER==='openai-compatible' && AI_EMBEDDING_URL){
          const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),AI_REQUEST_TIMEOUT_MS);
          try{const r=await fetch(AI_EMBEDDING_URL,{method:'POST',headers:{'Content-Type':'application/json',...(AI_EMBEDDING_KEY?{'Authorization':`Bearer ${AI_EMBEDDING_KEY}`}:{})},body:JSON.stringify({model:AI_EMBEDDING_MODEL,input:clean,dimensions:AI_EMBEDDING_DIMENSIONS}),signal:controller.signal});const raw=await r.text();if(!r.ok)throw new Error(`Embedding provider HTTP ${r.status}`);const data=JSON.parse(raw);const vectors=(data.data||[]).sort((a,b)=>a.index-b.index).map(x=>x.embedding);if(vectors.length!==clean.length)throw new Error('Embedding provider returned an unexpected batch size');return {vectors,provider:AI_EMBEDDING_PROVIDER,model:AI_EMBEDDING_MODEL};}finally{clearTimeout(timer);}
        }
        return {vectors:clean.map(x=>aiHashVector(x,AI_EMBEDDING_DIMENSIONS)),provider:'local',model:'ashkan-local-embedding-v1'};
      };
      const embeddingDimension=v=>Array.isArray(v)?v.length:0;
      const buildPropertyEmbeddingDocuments=async({full=false,jobId=null}={})=>{
        const r=await pool.query(`SELECT id,title,city,area,type,deal,price,meters,description,status,updated_at,created_at FROM properties WHERE status='published' ORDER BY updated_at DESC NULLS LAST,created_at DESC LIMIT 5000`);
        const client=await pool.connect();let count=0,documents=0,skipped=0;try{await client.query('BEGIN');if(full)await client.query(`DELETE FROM ai_embeddings WHERE entity_type='property'`);
          for(let start=0;start<r.rows.length;start+=AI_EMBEDDING_BATCH_SIZE){const batch=r.rows.slice(start,start+AI_EMBEDDING_BATCH_SIZE);const pending=[];for(const p of batch){const chunks=chunkText([p.title,p.city,p.area,p.type,p.deal,p.meters?`متراژ ${p.meters}`:'',p.price?`قیمت ${p.price}`:'',p.description].filter(Boolean).join(' · '));const sourceHash=crypto.createHash('sha256').update(chunks.join('\n')).digest('hex');const ex=await client.query(`SELECT COUNT(*)::int count FROM ai_embeddings WHERE entity_type='property' AND entity_id=$1 AND metadata->>'source_hash'=$2 AND metadata->>'embedding_version'=$3`,[p.id,sourceHash,AI_EMBEDDING_VERSION]);if(ex.rows[0].count===chunks.length&&!full){skipped++;continue;}await client.query(`DELETE FROM ai_embeddings WHERE entity_type='property' AND entity_id=$1`,[p.id]);pending.push({p,chunks,sourceHash});}
            const texts=pending.flatMap(x=>x.chunks);const embedded=texts.length?await embedTexts(texts):{vectors:[]};let vi=0;for(const item of pending){for(let i=0;i<item.chunks.length;i++){const vec=embedded.vectors[vi++];if(embeddingDimension(vec)!==AI_EMBEDDING_DIMENSIONS)throw new Error(`Embedding dimension mismatch: expected ${AI_EMBEDDING_DIMENSIONS}, got ${embeddingDimension(vec)}`);await client.query(`INSERT INTO ai_embeddings(entity_type,entity_id,chunk_index,content,embedding,metadata) VALUES('property',$1,$2,$3,$4::vector,$5)`,[item.p.id,i,item.chunks[i],vectorLiteral(vec),JSON.stringify({title:item.p.title,city:item.p.city,area:item.p.area,type:item.p.type,deal:item.p.deal,source_hash:item.sourceHash,embedding_version:AI_EMBEDDING_VERSION})]);count++;}documents++;}
            if(jobId)await client.query(`UPDATE ai_embedding_jobs SET processed_items=$1,processed_chunks=$2,updated_at=NOW() WHERE id=$3`,[Math.min(start+batch.length,r.rows.length),count,jobId]);}
          await client.query('COMMIT');return {documents,skipped,chunks:count,engine:AI_EMBEDDING_PROVIDER==='local'?'ashkan-local-embedding-v2':'provider-embedding-v1',provider:AI_EMBEDDING_PROVIDER,model:AI_EMBEDDING_MODEL,version:AI_EMBEDDING_VERSION};}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}};
      const runEmbeddingJob=async(jobId,full=false)=>{try{await pool.query(`UPDATE ai_embedding_jobs SET status='running',started_at=COALESCE(started_at,NOW()),updated_at=NOW() WHERE id=$1`,[jobId]);const result=await buildPropertyEmbeddingDocuments({full,jobId});await pool.query(`UPDATE ai_embedding_jobs SET status='completed',result=$1,finished_at=NOW(),updated_at=NOW() WHERE id=$2`,[JSON.stringify(result),jobId]);await aiAudit({action:'embedding_job_completed',inputText:String(jobId),outputText:JSON.stringify(result),metadata:{jobId,full}});}catch(e){await pool.query(`UPDATE ai_embedding_jobs SET status='failed',error=$1,finished_at=NOW(),updated_at=NOW() WHERE id=$2`,[e.message,jobId]);requestLog({level:'error',event:'ai.embedding_job_failed',jobId,message:e.message});}};
      const aiPrompt=async(key,fallback)=>{const r=await pool.query('SELECT content,version FROM ai_prompts WHERE key=$1 AND active=true ORDER BY version DESC LIMIT 1',[key]);return r.rowCount?r.rows[0]:{content:fallback,version:0};};
      const aiAudit=async({userId,action,provider=AI_PROVIDER,model=AI_MODEL,promptKey=null,inputText='',outputText='',status='success',latencyMs=0,metadata={}})=>{try{await pool.query(`INSERT INTO ai_audit_logs(user_id,action,provider,model,prompt_key,input_hash,input_chars,output_chars,status,latency_ms,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[userId||null,action,provider,model,promptKey,crypto.createHash('sha256').update(String(inputText)).digest('hex'),String(inputText).length,String(outputText).length,status,latencyMs,metadata]);}catch(e){requestLog({level:'warn',event:'ai.audit_failed',message:e.message});}};
      const callAIProvider=async({messages,systemPrompt='You are Ashkan Estate AI.',userId=null,action='chat',promptKey=null})=>{
        const started=Date.now(); const input=JSON.stringify({systemPrompt,messages});
        if(AI_PROVIDER==='local'||!AI_PROVIDER_URL){const last=messages.at(-1)?.content||'';const result={text:`حالت Local فعال است. پاسخ مولد خارجی برای این سؤال پیکربندی نشده؛ از بازیابی معنایی و داده‌های داخلی Ashkan Estate استفاده کنید.`,provider:'local',model:AI_MODEL};await aiAudit({userId,action,model:AI_MODEL,promptKey,inputText:input,outputText:result.text,latencyMs:Date.now()-started,metadata:{mode:'local'}});return result;}
        const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),AI_REQUEST_TIMEOUT_MS);
        try{const r=await fetch(AI_PROVIDER_URL,{method:'POST',headers:{'Content-Type':'application/json',...(AI_PROVIDER_KEY?{'Authorization':`Bearer ${AI_PROVIDER_KEY}`}:{})},body:JSON.stringify({model:AI_MODEL,messages:[{role:'system',content:systemPrompt},...messages]}),signal:controller.signal});const raw=await r.text();if(!r.ok)throw new Error(`AI provider HTTP ${r.status}`);let data;try{data=JSON.parse(raw)}catch{data={text:raw}}const textValue=data.text||data.output_text||data.choices?.[0]?.message?.content||data.choices?.[0]?.text||'';if(!textValue)throw new Error('AI provider returned no text');await aiAudit({userId,action,provider:AI_PROVIDER,model:AI_MODEL,promptKey,inputText:input,outputText:textValue,latencyMs:Date.now()-started,metadata:{httpStatus:r.status}});return {text:textValue,provider:AI_PROVIDER,model:AI_MODEL};}
        catch(e){await aiAudit({userId,action,provider:AI_PROVIDER,model:AI_MODEL,promptKey,inputText:input,outputText:'',status:'error',latencyMs:Date.now()-started,metadata:{error:e.message}});throw e;}finally{clearTimeout(timer);}
      };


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

      // Phase 24 — AI-Powered Real Estate Intelligence (explainable, provider-agnostic)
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
        const anomalies=props.rows.map(p=>{const ppm=Number(p.meters)>0?Number(p.price)/Number(p.meters):0;const avg=Number(p.city_avg_ppm||0);const deviation=avg?Math.abs(ppm-avg)/avg:0;return {...p,price_per_meter:Math.round(ppm),deviation_percent:Math.round(deviation*100),severity:deviation>=.5?'high':deviation>=.3?'medium':'low',reason:deviation>=.5?'قیمت هر متر به‌طور غیرعادی با میانگین محلی فاصله دارد':'نیازمند بررسی بیشتر'}}).filter(x=>x.severity!=='low').sort((a,b)=>b.deviation_percent-a.deviation_percent).slice(0,20);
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
        if(AI_PROVIDER!=='local'&&AI_PROVIDER_URL){
          try{const ctx=JSON.stringify(data).slice(0,12000);const generated=await callAIProvider({userId:auth?.id,action:'assistant',promptKey:'real-estate-assistant',systemPrompt:(await aiPrompt('real-estate-assistant','You are Ashkan Estate assistant. Answer from retrieved real-estate context and explain uncertainty.')) .content,messages:[{role:'user',content:`Question: ${question}\nRetrieved context: ${ctx}\nDeterministic baseline: ${answer}`}]});answer=generated.text;return json(res,200,{engine:'ashkan-ai-platform-v2',provider:generated.provider,model:generated.model,question,answer,data,personalized:Boolean(auth),disclaimer:'پاسخ مولد بر اساس داده بازیابی‌شده ارائه شده و برای تصمیم مالی، حقوقی یا ارزش‌گذاری رسمی باید توسط متخصص بررسی شود.'});}catch(e){requestLog({level:'warn',event:'ai.provider_fallback',message:e.message});}
        }
        await aiAudit({userId:auth?.id,action:'assistant',inputText:question,outputText:answer,metadata:{mode:'deterministic'}});
        return json(res,200,{engine:'ashkan-explainable-ai-v1',provider:'local-rules',question,answer,data,personalized:Boolean(auth),disclaimer:'پاسخ‌ها بر اساس داده‌های فعلی سیستم و قوانین قابل توضیح تولید می‌شوند؛ برای تحلیل آزاد LLM می‌توان یک Provider خارجی را جداگانه متصل کرد.'});
      }


      // Phase 27 — Real Embeddings, Hybrid Search & Background Jobs
      if(req.method==='GET'&&url.pathname==='/api/admin/ai/embeddings/status'){const auth=authUser(req);if(!auth||auth.role!=='admin')return json(res,403,{message:'دسترسی مدیر لازم است.'});const [jobs,count,versions]=await Promise.all([pool.query(`SELECT id,status,total_items,processed_items,processed_chunks,started_at,finished_at,error,result,created_at FROM ai_embedding_jobs ORDER BY created_at DESC LIMIT 10`),pool.query(`SELECT COUNT(*)::int count FROM ai_embeddings`),pool.query(`SELECT metadata->>'embedding_version' version,COUNT(*)::int count FROM ai_embeddings GROUP BY 1 ORDER BY 1`)]);return json(res,200,{provider:AI_EMBEDDING_PROVIDER,model:AI_EMBEDDING_MODEL,dimensions:AI_EMBEDDING_DIMENSIONS,version:AI_EMBEDDING_VERSION,embeddings:count.rows[0]?.count||0,jobs:jobs.rows,versions:versions.rows});}
      if(req.method==='POST'&&url.pathname==='/api/admin/ai/embeddings/jobs'){const auth=authUser(req);if(!auth||auth.role!=='admin')return json(res,403,{message:'دسترسی مدیر لازم است.'});if(!requireCsrf(req,res))return;const body=await readJson(req);const full=Boolean(body.full);const c=await pool.query(`SELECT COUNT(*)::int count FROM properties WHERE status='published'`);const job=await pool.query(`INSERT INTO ai_embedding_jobs(job_type,status,total_items,created_by) VALUES($1,'queued',$2,$3) RETURNING id`,[full?'full_reindex':'incremental',c.rows[0].count,auth.id]);setImmediate(()=>runEmbeddingJob(job.rows[0].id,full));return json(res,202,{jobId:job.rows[0].id,status:'queued',totalItems:c.rows[0].count,provider:AI_EMBEDDING_PROVIDER,model:AI_EMBEDDING_MODEL});}
      if(req.method==='GET'&&url.pathname==='/api/admin/ai/embeddings/jobs'){const auth=authUser(req);if(!auth||auth.role!=='admin')return json(res,403,{message:'دسترسی مدیر لازم است.'});const id=String(url.searchParams.get('id')||'');if(!id)return json(res,400,{message:'شناسه Job الزامی است.'});const r=await pool.query(`SELECT * FROM ai_embedding_jobs WHERE id=$1`,[id]);if(!r.rowCount)return json(res,404,{message:'Job پیدا نشد.'});return json(res,200,{job:r.rows[0]});}
      if(req.method==='GET'&&url.pathname==='/api/ai/hybrid-search'){const q=String(url.searchParams.get('q')||'').trim().slice(0,500);const limit=Math.min(20,Math.max(1,Number(url.searchParams.get('limit')||10)));if(!q)return json(res,400,{message:'عبارت جست‌وجو الزامی است.'});const qv=vectorLiteral((await embedTexts([q])).vectors[0]);const r=await pool.query(`WITH ranked AS (SELECT e.entity_id,e.content,e.metadata,(1-(e.embedding <=> $1::vector)) AS vector_score,ts_rank_cd(to_tsvector('simple',coalesce(p.title,'')||' '||coalesce(p.description,'')||' '||coalesce(p.city,'')||' '||coalesce(p.area,'')),plainto_tsquery('simple',$2)) AS text_score,p.title,p.city,p.area,p.type,p.deal,p.price,p.meters FROM ai_embeddings e JOIN properties p ON p.id=e.entity_id WHERE e.entity_type='property' AND p.status='published'), scored AS (SELECT *,($3*vector_score+$4*LEAST(text_score,1)) AS hybrid_score FROM ranked) SELECT * FROM scored ORDER BY hybrid_score DESC LIMIT $5`,[qv,q,AI_HYBRID_VECTOR_WEIGHT,AI_HYBRID_TEXT_WEIGHT,limit]);const results=r.rows.map((x,i)=>({index:i+1,propertyId:x.entity_id,title:x.title,city:x.city,area:x.area,type:x.type,deal:x.deal,price:x.price,meters:x.meters,content:x.content,vectorScore:Number(x.vector_score||0),textScore:Number(x.text_score||0),hybridScore:Number(x.hybrid_score||0)}));await aiAudit({userId:authUser(req)?.id,action:'hybrid_search',inputText:q,outputText:JSON.stringify(results.map(x=>x.propertyId)),metadata:{results:results.length,vectorWeight:AI_HYBRID_VECTOR_WEIGHT,textWeight:AI_HYBRID_TEXT_WEIGHT}});return json(res,200,{engine:'hybrid-vector-text-v1',provider:AI_EMBEDDING_PROVIDER,results});}
      if(req.method==='GET'&&url.pathname==='/api/ai/personalized-search'){const auth=authUser(req);if(!auth)return json(res,401,{message:'ورود لازم است.'});const q=String(url.searchParams.get('q')||'').trim().slice(0,500);const profile=await pool.query(`SELECT COALESCE(string_agg(x.txt,' '),'') profile FROM (SELECT p.city txt FROM favorites f JOIN properties p ON p.id=f.property_id WHERE f.user_id=$1 ORDER BY f.created_at DESC LIMIT 5) x`,[auth.id]);const combined=[q,profile.rows[0]?.profile||''].filter(Boolean).join(' ');const qv=vectorLiteral((await embedTexts([combined||'ملک'])).vectors[0]);const r=await pool.query(`SELECT e.entity_id,e.content,ROUND((1-(e.embedding <=> $1::vector))::numeric,4) score,p.title,p.city,p.area,p.type,p.deal,p.price,p.meters FROM ai_embeddings e JOIN properties p ON p.id=e.entity_id WHERE e.entity_type='property' AND p.status='published' ORDER BY e.embedding <=> $1::vector LIMIT $2`,[qv,Math.min(12,AI_RAG_TOP_K*2)]);return json(res,200,{query:q,personalization:'favorites-context',results:r.rows.map((x,i)=>({index:i+1,propertyId:x.entity_id,title:x.title,city:x.city,area:x.area,type:x.type,deal:x.deal,price:x.price,meters:x.meters,content:x.content,score:Number(x.score||0)}))});}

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

      if (req.method === 'GET' && url.pathname === '/api/recommendations') {
        const auth = authUser(req);
        const limit = Math.min(12, Math.max(1, Number(url.searchParams.get('limit') || 8)));
        const exclude = String(url.searchParams.get('exclude') || '').split(',').map(x=>x.trim()).filter(Boolean);
        let preferred = { city:null, area:null, type:null, deal:null, minMeters:0, maxMeters:0, budget:0 };
        let interacted = [];
        if (auth) {
          const [fav, views, saved] = await Promise.all([
            pool.query(`SELECT p.city,p.area,p.type,p.deal,p.meters,p.price FROM favorites f JOIN properties p ON p.id=f.property_id WHERE f.user_id=$1 AND p.status='published' ORDER BY f.created_at DESC LIMIT 20`, [auth.id]),
            pool.query(`SELECT p.city,p.area,p.type,p.deal,p.meters,p.price FROM property_visits v JOIN properties p ON p.id=v.property_id WHERE v.user_id=$1 AND p.status='published' ORDER BY v.visited_at DESC LIMIT 30`, [auth.id]),
            pool.query(`SELECT filters FROM saved_searches WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10`, [auth.id])
          ]);
          interacted = [...fav.rows, ...views.rows];
          const poolRows = [...fav.rows, ...views.rows];
          const pick = key => {
            const counts = new Map();
            poolRows.forEach(r=>{ if(r[key]) counts.set(r[key], (counts.get(r[key])||0)+1); });
            return [...counts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0] || null;
          };
          preferred.city = pick('city'); preferred.area = pick('area'); preferred.type = pick('type'); preferred.deal = pick('deal');
          if (poolRows.length) {
            const meters = poolRows.map(r=>Number(r.meters)||0).filter(Boolean);
            const prices = poolRows.map(r=>Number(r.price)||0).filter(Boolean);
            preferred.minMeters = Math.round(Math.min(...meters)*0.8);
            preferred.maxMeters = Math.round(Math.max(...meters)*1.2);
            preferred.budget = Math.round((prices.reduce((a,b)=>a+b,0)/prices.length)*1.35);
          }
          for (const row of saved.rows) {
            const f = row.filters || {};
            if (!preferred.city && f.city) preferred.city=f.city;
            if (!preferred.area && f.area) preferred.area=f.area;
            if (!preferred.type && f.type) preferred.type=f.type;
            if (!preferred.deal && f.deal) preferred.deal=f.deal;
            if (!preferred.budget && Number(f.max||0)) preferred.budget=Number(f.max)*1e9;
          }
        }
        const values=[];
        const conditions=[`p.status='published'`];
        if (exclude.length) { values.push(exclude); conditions.push(`NOT (p.id::text = ANY($${values.length}::text[]))`); }
        const where=`WHERE ${conditions.join(' AND ')}`;
        const rows=await pool.query(`
          SELECT p.id,p.owner_id,p.title,p.city,p.area,p.type,p.deal,p.price,p.meters,p.beds,p.year,p.description,p.status,p.created_at,
            COALESCE(json_agg(json_build_object('id',pi.id,'url',pi.url,'alt',pi.alt_text,'sortOrder',pi.sort_order) ORDER BY pi.sort_order) FILTER (WHERE pi.id IS NOT NULL),'[]') AS images,
            COUNT(DISTINCT v.id)::int AS views,
            COUNT(DISTINCT f.user_id)::int AS favorites
          FROM properties p
          LEFT JOIN property_images pi ON pi.property_id=p.id
          LEFT JOIN property_visits v ON v.property_id=p.id
          LEFT JOIN favorites f ON f.property_id=p.id
          ${where}
          GROUP BY p.id
          ORDER BY p.created_at DESC
          LIMIT 120`, values);
        const interactedIds=new Set(interacted.map(x=>`${x.city}|${x.area}|${x.type}|${x.deal}|${x.meters}|${x.price}`));
        const score=(r)=>{
          let s=Number(r.views)*0.35+Number(r.favorites)*1.5;
          if(auth){
            if(preferred.city && r.city===preferred.city)s+=28;
            if(preferred.area && r.area===preferred.area)s+=24;
            if(preferred.type && r.type===preferred.type)s+=18;
            if(preferred.deal && r.deal===preferred.deal)s+=15;
            if(preferred.minMeters && Number(r.meters)>=preferred.minMeters)s+=7;
            if(preferred.maxMeters && Number(r.meters)<=preferred.maxMeters)s+=7;
            if(preferred.budget && Number(r.price)<=preferred.budget)s+=10;
          } else {
            s += Math.max(0, 20 - Number(r.created_at ? (Date.now()-new Date(r.created_at).getTime())/86400000 : 99));
          }
          return Math.round(s*10)/10;
        };
        const ranked=rows.rows.map(r=>({...propertyDto(r), recommendationScore:score(r)})).sort((a,b)=>b.recommendationScore-a.recommendationScore).slice(0,limit);
        const reasons=auth ? [preferred.city&&`در ${preferred.city} انتخاب‌های زیادی داشته‌اید`,preferred.area&&`به محدوده ${preferred.area} علاقه نشان داده‌اید`,preferred.type&&`نوع ملک ${preferred.type} با رفتار شما همخوان است`,preferred.deal&&`نوع معامله ${preferred.deal} برای شما مرتبط است`].filter(Boolean).slice(0,2) : ['بر اساس محبوبیت، تازگی و تعامل کاربران'];
        return json(res,200,{items:ranked, personalized:Boolean(auth&&interacted.length), preferences:preferred, reasons});
      }

      const similarMatch = url.pathname.match(/^\/api\/public\/properties\/([0-9a-f-]+)\/similar$/i);
      if (req.method === 'GET' && similarMatch) {
        const limit=Math.min(8,Math.max(1,Number(url.searchParams.get('limit')||4)));
        const base=await pool.query(`SELECT id,city,area,type,deal,price,meters FROM properties WHERE id=$1 AND status='published'`,[similarMatch[1]]);
        if(!base.rowCount)return json(res,404,{message:'ملک پیدا نشد.'});
        const b=base.rows[0];
        const rows=await pool.query(`SELECT p.*,COALESCE(json_agg(json_build_object('id',pi.id,'url',pi.url,'alt',pi.alt_text,'sortOrder',pi.sort_order) ORDER BY pi.sort_order) FILTER (WHERE pi.id IS NOT NULL),'[]') AS images FROM properties p LEFT JOIN property_images pi ON pi.property_id=p.id WHERE p.status='published' AND p.id<>$1 GROUP BY p.id`,[b.id]);
        const score=r=>{
          let s=0;
          if(r.city===b.city)s+=30;if(r.area===b.area)s+=25;if(r.type===b.type)s+=20;if(r.deal===b.deal)s+=15;
          const price=Number(b.price)||1, meters=Number(b.meters)||1;
          s+=Math.max(0,10-Math.abs(Number(r.price)-price)/price*10);
          s+=Math.max(0,10-Math.abs(Number(r.meters)-meters)/meters*10);
          return s;
        };
        const items=rows.rows.map(r=>({...propertyDto(r),similarityScore:Math.round(score(r)*10)/10})).sort((a,b)=>b.similarityScore-a.similarityScore).slice(0,limit);
        return json(res,200,{items});
      }

      if (req.method === 'GET' && url.pathname === '/api/public/properties') {
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const limit = Math.min(24, Math.max(1, Number(url.searchParams.get('limit') || 12)));
        const offset = (page - 1) * limit;
        const q = String(url.searchParams.get('q') || '').trim();
        const deal = String(url.searchParams.get('deal') || '').trim();
        const type = String(url.searchParams.get('type') || '').trim();
        const city = String(url.searchParams.get('city') || '').trim();
        const max = Number(url.searchParams.get('max') || 0);
        const sort = String(url.searchParams.get('sort') || 'recommended');
        const values = [];
        const conditions = ["p.status='published'"];
        const add = (value, condition) => { values.push(value); conditions.push(condition.replace('?', `$${values.length}`)); };
        if (q) { values.push(`%${q}%`); const n = values.length; conditions.push(`(p.title ILIKE $${n} OR p.city ILIKE $${n} OR p.area ILIKE $${n})`); }
        if (deal && deal !== 'همه') add(deal, 'p.deal = ?');
        if (type) add(type, 'p.type = ?');
        if (city) add(city, 'p.city = ?');
        if (max > 0) add(max * 1e9, 'p.price <= ?');
        const where = `WHERE ${conditions.join(' AND ')}`;
        const order = sort === 'priceAsc' ? 'p.price ASC' : sort === 'priceDesc' ? 'p.price DESC' : sort === 'metersDesc' ? 'p.meters DESC' : 'p.created_at DESC';
        const count = await pool.query(`SELECT COUNT(*)::int AS count FROM properties p ${where}`, values);
        const pageValues = [...values, limit, offset];
        const rows = await pool.query(`SELECT p.*, COALESCE(json_agg(json_build_object('id',pi.id,'url',pi.url,'alt',pi.alt_text,'sortOrder',pi.sort_order) ORDER BY pi.sort_order) FILTER (WHERE pi.id IS NOT NULL),'[]') AS images FROM properties p LEFT JOIN property_images pi ON pi.property_id=p.id ${where} GROUP BY p.id ORDER BY ${order} LIMIT $${pageValues.length-1} OFFSET $${pageValues.length}`, pageValues);
        return json(res, 200, { items: rows.rows.map(propertyDto), page, limit, total: count.rows[0].count, pages: Math.ceil(count.rows[0].count / limit) });
      }

      const publicPropertyMatch = url.pathname.match(/^\/api\/public\/properties\/([0-9a-f-]+)$/i);
      if (req.method === 'GET' && publicPropertyMatch) {
        const result = await pool.query(`SELECT p.*, COALESCE(json_agg(json_build_object('id',pi.id,'url',pi.url,'alt',pi.alt_text,'sortOrder',pi.sort_order) ORDER BY pi.sort_order) FILTER (WHERE pi.id IS NOT NULL),'[]') AS images, u.name AS owner_name FROM properties p JOIN users u ON u.id=p.owner_id LEFT JOIN property_images pi ON pi.property_id=p.id WHERE p.id=$1 AND p.status='published' GROUP BY p.id,u.name`, [publicPropertyMatch[1]]);
        if (!result.rowCount) return json(res, 404, { message: 'ملک منتشرشده پیدا نشد.' });
        const property = propertyDto(result.rows[0]);
        property.ownerName = result.rows[0].owner_name;
        return json(res, 200, { item: property });
      }

      if (req.method === 'POST' && url.pathname.match(/^\/api\/public\/properties\/[0-9a-f-]+\/view$/i)) {
        const propertyId = url.pathname.split('/')[4];
        const auth = authUser(req);
        const exists = await pool.query("SELECT id FROM properties WHERE id=$1 AND status='published'", [propertyId]);
        if (!exists.rowCount) return json(res, 404, { message: 'ملک منتشرشده پیدا نشد.' });
        await pool.query('INSERT INTO property_visits(user_id,property_id) VALUES($1,$2)', [auth?.id || null, propertyId]);
        return json(res, 201, { ok: true });
      }

      if (req.method === 'POST' && url.pathname.match(/^\/api\/public\/properties\/[0-9a-f-]+\/leads$/i)) {
        const propertyId = url.pathname.split('/')[4];
        const { name, phone, message = '' } = await readBody(req);
        if (!String(name || '').trim() || !String(phone || '').trim()) return json(res, 400, { message: 'نام و شماره تماس الزامی است.' });
        const property = await pool.query("SELECT id,owner_id FROM properties WHERE id=$1 AND status='published'", [propertyId]);
        if (!property.rowCount) return json(res, 404, { message: 'ملک منتشرشده پیدا نشد.' });
        const owner = await pool.query("SELECT id,role FROM users WHERE id=$1", [property.rows[0].owner_id]);
        const agentId = owner.rowCount && owner.rows[0].role === 'agent' ? owner.rows[0].id : null;
        const auth = authUser(req);
        const result = await pool.query('INSERT INTO leads(agent_id,user_id,property_id,name,phone,message) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,status,created_at', [agentId, auth?.id || null, propertyId, String(name).trim(), String(phone).trim(), String(message).trim()]);
        if (auth?.id) await logActivity(auth.id, 'lead.created', 'property', propertyId, { leadId: result.rows[0].id });
        if (agentId) await createNotification(agentId,'lead','Lead جدید دریافت شد',`درخواست جدید برای ملک ${propertyId} ثبت شده است.`,'lead',result.rows[0].id);
        return json(res, 201, { item: result.rows[0] });
      }

      if (req.method === 'GET' && url.pathname === '/api/listings') {
        const auth = requireAuth(req, res); if (!auth) return;
        const page = Math.max(1, Number(url.searchParams.get('page') || 1));
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 12)));
        const offset = (page - 1) * limit;
        const q = String(url.searchParams.get('q') || '').trim();
        const values = [auth.id];
        let where = 'WHERE p.owner_id=$1';
        if (q) { values.push(`%${q}%`); where += ` AND (p.title ILIKE $${values.length} OR p.city ILIKE $${values.length} OR p.area ILIKE $${values.length})`; }
        const count = await pool.query(`SELECT COUNT(*)::int AS count FROM properties p ${where}`, values);
        values.push(limit, offset);
        const rows = await pool.query(`SELECT p.*, COALESCE(json_agg(json_build_object('url',pi.url,'alt',pi.alt_text) ORDER BY pi.sort_order) FILTER (WHERE pi.id IS NOT NULL),'[]') AS images FROM properties p LEFT JOIN property_images pi ON pi.property_id=p.id ${where} GROUP BY p.id ORDER BY p.created_at DESC LIMIT $${values.length-1} OFFSET $${values.length}`, values);
        return json(res, 200, { items: rows.rows.map(propertyDto), page, limit, total: count.rows[0].count });
      }

      if (req.method === 'POST' && url.pathname === '/api/listings') {
        const auth = requireAuth(req, res); if (!auth) return;
        const data = await readBody(req);
        if (!data.title || !data.city || !data.area) return json(res, 400, { message: 'عنوان، شهر و محله الزامی است.' });
        const result = await pool.query(`INSERT INTO properties(owner_id,title,city,area,type,deal,price,meters,beds,year,description) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [auth.id, String(data.title).trim(), String(data.city).trim(), String(data.area).trim(), String(data.type || 'آپارتمان'), String(data.deal || 'خرید'), Number(data.price || 0), Number(data.meters || 0), Number(data.beds || 0), Number(data.year || 0), String(data.description || '')]);
        await logActivity(auth.id, 'property.created', 'property', result.rows[0].id);
        return json(res, 201, { item: propertyDto(result.rows[0]) });
      }

      const listingMatch = url.pathname.match(/^\/api\/listings\/([0-9a-f-]+)$/i);
      if (req.method === 'PUT' && listingMatch) {
        const auth = requireAuth(req, res); if (!auth) return;
        const data = await readBody(req);
        const result = await pool.query(`UPDATE properties SET title=COALESCE($1,title), city=COALESCE($2,city), area=COALESCE($3,area), type=COALESCE($4,type), deal=COALESCE($5,deal), price=COALESCE($6,price), meters=COALESCE($7,meters), beds=COALESCE($8,beds), year=COALESCE($9,year), description=COALESCE($10,description), updated_at=NOW() WHERE id=$11 AND owner_id=$12 RETURNING *`, [data.title,data.city,data.area,data.type,data.deal,data.price,data.meters,data.beds,data.year,data.description,listingMatch[1],auth.id]);
        if (!result.rowCount) return json(res, 404, { message: 'آگهی پیدا نشد یا دسترسی ندارید.' });
        return json(res, 200, { item: propertyDto(result.rows[0]) });
      }

      if (req.method === 'DELETE' && listingMatch) {
        const auth = requireAuth(req, res); if (!auth) return;
        const result = await pool.query('DELETE FROM properties WHERE id=$1 AND owner_id=$2', [listingMatch[1], auth.id]);
        if (!result.rowCount) return json(res, 404, { message: 'آگهی پیدا نشد یا دسترسی ندارید.' });
        return json(res, 200, { ok: true });
      }


      const imageMatch = url.pathname.match(/^\/api\/listings\/([0-9a-f-]+)\/images$/i);
      if (req.method === 'POST' && imageMatch) {
        const auth = requireAuth(req, res); if (!auth) return;
        const propertyId = imageMatch[1];
        const owner = await pool.query('SELECT id FROM properties WHERE id=$1 AND owner_id=$2', [propertyId, auth.id]);
        if (!owner.rowCount) return json(res, 404, {message:'آگهی پیدا نشد یا دسترسی ندارید.'});
        const parsed = await parseMultipart(req);
        if (!parsed.files.length) return json(res, 400, {message:'حداقل یک تصویر معتبر انتخاب کنید.'});
        const current = await pool.query('SELECT COALESCE(MAX(sort_order),-1)::int AS max FROM property_images WHERE property_id=$1',[propertyId]);
        const inserted=[];
        for (let i=0;i<parsed.files.length;i++) {
          const f=parsed.files[i];
          const r=await pool.query('INSERT INTO property_images(property_id,url,alt_text,sort_order) VALUES($1,$2,$3,$4) RETURNING id,url,alt_text,sort_order',[propertyId,`/uploads/${f.filename}`,String(parsed.fields.alt||''),current.rows[0].max+1+i]);
          inserted.push(r.rows[0]);
        }
        await logActivity(auth.id,'property.images_uploaded','property',propertyId,{count:inserted.length});
        return json(res,201,{items:inserted});
      }

      const imageIdMatch = url.pathname.match(/^\/api\/listings\/([0-9a-f-]+)\/images\/([0-9a-f-]+)$/i);
      if (req.method === 'DELETE' && imageIdMatch) {
        const auth = requireAuth(req,res); if (!auth) return;
        const result=await pool.query(`SELECT pi.url FROM property_images pi JOIN properties p ON p.id=pi.property_id WHERE pi.id=$1 AND p.id=$2 AND p.owner_id=$3`,[imageIdMatch[2],imageIdMatch[1],auth.id]);
        if(!result.rowCount) return json(res,404,{message:'تصویر پیدا نشد یا دسترسی ندارید.'});
        await pool.query('DELETE FROM property_images WHERE id=$1',[imageIdMatch[2]]);
        const file=path.basename(result.rows[0].url); await fs.unlink(path.join(UPLOAD_DIR,file)).catch(()=>{});
        return json(res,200,{ok:true});
      }

      if (req.method === 'PUT' && imageIdMatch) {
        const auth=requireAuth(req,res); if(!auth) return;
        const {sortOrder}=await readBody(req);
        const result=await pool.query(`UPDATE property_images pi SET sort_order=$1 FROM properties p WHERE pi.id=$2 AND pi.property_id=p.id AND p.id=$3 AND p.owner_id=$4 RETURNING pi.id,pi.url,pi.alt_text,pi.sort_order`,[Number(sortOrder),imageIdMatch[2],imageIdMatch[1],auth.id]);
        if(!result.rowCount) return json(res,404,{message:'تصویر پیدا نشد یا دسترسی ندارید.'});
        return json(res,200,{item:result.rows[0]});
      }

      if (req.method === 'POST' && url.pathname === '/api/favorites') {
        const auth = requireAuth(req, res); if (!auth) return;
        const { propertyId } = await readBody(req);
        await pool.query('INSERT INTO favorites(user_id,property_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [auth.id, propertyId]);
        return json(res, 201, { ok: true });
      }

      if (req.method === 'DELETE' && url.pathname.startsWith('/api/favorites/')) {
        const auth = requireAuth(req, res); if (!auth) return;
        const propertyId = url.pathname.split('/').pop();
        await pool.query('DELETE FROM favorites WHERE user_id=$1 AND property_id=$2', [auth.id, propertyId]);
        return json(res, 200, { ok: true });
      }

      if (req.method === 'GET' && url.pathname === '/api/favorites') {
        const auth = requireAuth(req, res); if (!auth) return;
        const rows = await pool.query(`SELECT p.* FROM favorites f JOIN properties p ON p.id=f.property_id WHERE f.user_id=$1 ORDER BY f.created_at DESC`, [auth.id]);
        return json(res, 200, { items: rows.rows.map(propertyDto) });
      }

      if (req.method === 'POST' && url.pathname === '/api/saved-searches') {
        const auth = requireAuth(req, res); if (!auth) return;
        const { name, filters } = await readBody(req);
        if (!name) return json(res, 400, { message: 'نام جست‌وجو الزامی است.' });
        const result = await pool.query('INSERT INTO saved_searches(user_id,name,filters) VALUES($1,$2,$3) RETURNING id,name,filters,created_at', [auth.id, name, filters || {}]);
        return json(res, 201, { item: result.rows[0] });
      }

      if (req.method === 'GET' && url.pathname === '/api/saved-searches') {
        const auth = requireAuth(req, res); if (!auth) return;
        const rows = await pool.query('SELECT id,name,filters,created_at FROM saved_searches WHERE user_id=$1 ORDER BY created_at DESC', [auth.id]);
        return json(res, 200, { items: rows.rows });
      }

      if (req.method === 'DELETE' && url.pathname.startsWith('/api/saved-searches/')) {
        const auth = requireAuth(req, res); if (!auth) return;
        const id = url.pathname.split('/').pop();
        await pool.query('DELETE FROM saved_searches WHERE id=$1 AND user_id=$2', [id, auth.id]);
        return json(res, 200, { ok: true });
      }

      return json(res, 404, { message: 'مسیر API پیدا نشد.' });
    } catch (error) {
      requestLog({ type:'error', requestId:rid, message:error.message, stack:error.stack });
      return json(res, error.status || 500, { message: error.status ? error.message : 'خطای داخلی سرور.', requestId:rid, ...(process.env.NODE_ENV !== 'production' ? { detail: error.message } : {}) });
    }
  });
  server.listen(PORT, HOST, () => console.log(`Ashkan Estate API running on http://${HOST}:${PORT}`));
  const workflowScheduler = setInterval(schedulerTick, 60000); workflowScheduler.unref(); schedulerTick();

  const shutdown = async signal => {
    console.log(`Received ${signal}; shutting down gracefully...`);
    server.close(async () => {
      clearInterval(workflowScheduler);
      try { await pool.end(); } finally { process.exit(0); }
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch(error => { console.error('Database startup failed:', error.message); process.exit(1); });
