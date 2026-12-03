import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;
const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = __dirname;
const sandbox = process.env.SANDBOX_MODE !== 'false';
if (!process.env.DATABASE_URL || !process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('Set DATABASE_URL and a JWT_SECRET of at least 32 characters.'); process.exit(1);
}
if (!sandbox) { console.error('Live-money mode is intentionally unsupported by this starter.'); process.exit(1); }
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: true } : false });
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc:["'self'"], styleSrc:["'self'","'unsafe-inline'"], scriptSrc:["'self'"], imgSrc:["'self'","data:"], connectSrc:["'self'"] } } }));
app.use(cors({ origin: process.env.ALLOWED_ORIGIN || 'http://localhost:3000' }));
app.use(express.json({ limit:'20kb' }));
app.use('/api/', rateLimit({ windowMs: 15*60*1000, limit: 120, standardHeaders:true, legacyHeaders:false }));
app.get('/', (req,res)=>
  res.sendFile(path.join(root,'index.html'))
);

app.get(
  ['/app.js','/style.css','/sw.js','/manifest.webmanifest'],
  (req,res)=>res.sendFile(path.join(root,path.basename(req.path)))
);
const authLimit = rateLimit({ windowMs:15*60*1000, limit:8, message:{error:'Too many attempts. Try again later.'} });
const phoneOk = v => /^\+?8801[3-9]\d{8}$/.test(String(v||'').replace(/[\s-]/g,''));
const tokenFor = user => jwt.sign({ sub:String(user.id) }, process.env.JWT_SECRET, { expiresIn:'2h', issuer:'takaflow', audience:'takaflow-user' });
async function auth(req,res,next){ try { const raw=(req.headers.authorization||'').replace(/^Bearer\s+/i,''); const p=jwt.verify(raw,process.env.JWT_SECRET,{issuer:'takaflow',audience:'takaflow-user'}); const q=await pool.query('SELECT id,full_name,phone,email FROM users WHERE id=$1',[p.sub]); if(!q.rowCount) return res.status(401).json({error:'Account not found'}); req.user=q.rows[0]; next(); } catch { res.status(401).json({error:'Please sign in again'}); } }
async function audit(userId,event,ip){ await pool.query('INSERT INTO audit_logs(user_id,event,ip_address) VALUES($1,$2,$3)',[userId,event,ip||null]).catch(()=>{}); }
app.get('/api/health',(req,res)=>res.json({ok:true,mode:'sandbox',livePayments:false}));
app.post('/api/auth/register',authLimit,async(req,res)=>{
 try { const {name,phone,email,password}=req.body||{}; const normalized=String(phone||'').replace(/[\s-]/g,'');
  if(!name||String(name).trim().length<2||String(name).length>100||!phoneOk(normalized)||!password||String(password).length<10||String(password).length>72) return res.status(400).json({error:'Enter a name, valid Bangladesh mobile number and password (10–72 characters).'});
  const hash=await bcrypt.hash(password,12); const c=await pool.connect();
  try { await c.query('BEGIN'); const u=await c.query('INSERT INTO users(full_name,phone,email,password_hash) VALUES($1,$2,$3,$4) RETURNING id,full_name,phone,email',[String(name).trim(),normalized,email?String(email).trim().toLowerCase():null,hash]); await c.query('INSERT INTO wallets(user_id,balance_paisa) VALUES($1,0)',[u.rows[0].id]); await c.query('COMMIT'); await audit(u.rows[0].id,'account.registered',req.ip); res.status(201).json({token:tokenFor(u.rows[0]),user:u.rows[0],sandbox:true}); }
  catch(e){await c.query('ROLLBACK'); if(e.code==='23505') return res.status(409).json({error:'This phone number or email is already registered.'}); throw e;} finally{c.release();}
 } catch(e){console.error(e);res.status(500).json({error:'Could not create account'});}
});
app.post('/api/auth/login',authLimit,async(req,res)=>{ try { const {phone,password}=req.body||{}; const q=await pool.query('SELECT * FROM users WHERE phone=$1',[String(phone||'').replace(/[\s-]/g,'')]); if(!q.rowCount||!await bcrypt.compare(String(password||''),q.rows[0].password_hash)){await audit(q.rows[0]?.id||null,'auth.login_failed',req.ip);return res.status(401).json({error:'Incorrect phone number or password'});} await audit(q.rows[0].id,'auth.login',req.ip); const u=q.rows[0]; res.json({token:tokenFor(u),user:{id:u.id,full_name:u.full_name,phone:u.phone,email:u.email},sandbox:true}); }catch(e){console.error(e);res.status(500).json({error:'Login unavailable'});} });
app.get('/api/me',auth,async(req,res)=>res.json({user:req.user,sandbox:true}));
app.get('/api/wallet',auth,async(req,res)=>{const q=await pool.query('SELECT currency,balance_paisa FROM wallets WHERE user_id=$1',[req.user.id]);res.json({...q.rows[0],balance_bdt:(Number(q.rows[0].balance_paisa)/100).toFixed(2),sandbox:true});});
app.get('/api/transactions',auth,async(req,res)=>{const q=await pool.query('SELECT reference,transaction_type,direction,amount_paisa,status,description,created_at FROM transactions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50',[req.user.id]);res.json({transactions:q.rows,sandbox:true});});
// Simulated ledger operation only. Credits are fake test funds; debits never reach a real recipient.
app.post('/api/sandbox/transactions',auth,async(req,res)=>{const {type,amount,description}=req.body||{};const allowed=['sandbox_credit','sandbox_debit'];const paisa=Math.round(Number(amount)*100);if(!sandbox||!allowed.includes(type)||!Number.isSafeInteger(paisa)||paisa<100||paisa>10000000)return res.status(400).json({error:'Invalid sandbox transaction. Amount must be ৳1–৳100,000.'});const c=await pool.connect();try{await c.query('BEGIN');const w=await c.query('SELECT balance_paisa FROM wallets WHERE user_id=$1 FOR UPDATE',[req.user.id]);const current=Number(w.rows[0].balance_paisa);if(type==='sandbox_debit'&&current<paisa){await c.query('ROLLBACK');return res.status(400).json({error:'Insufficient demo balance'});}const next=current+(type==='sandbox_credit'?paisa:-paisa);await c.query('UPDATE wallets SET balance_paisa=$1 WHERE user_id=$2',[next,req.user.id]);const ref='TF'+crypto.randomBytes(7).toString('hex').toUpperCase();const tx=await c.query('INSERT INTO transactions(user_id,reference,transaction_type,direction,amount_paisa,description) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[req.user.id,ref,type,type==='sandbox_credit'?'credit':'debit',paisa,String(description||'Sandbox test transaction').slice(0,180)]);await c.query('COMMIT');await audit(req.user.id,'sandbox.transaction',req.ip);res.status(201).json({transaction:tx.rows[0],balance_paisa:next,sandbox:true});}catch(e){await c.query('ROLLBACK');console.error(e);res.status(500).json({error:'Sandbox transaction failed'});}finally{c.release();}});
app.get('*',(req,res)=>res.sendFile(path.join(root,'index.html')));
const port=Number(process.env.PORT||3000);app.listen(port,()=>console.log(`TakaFlow sandbox running on http://localhost:${port}`));
