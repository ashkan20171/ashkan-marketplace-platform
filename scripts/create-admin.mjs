import 'dotenv/config';
import pg from 'pg';
import bcrypt from 'bcryptjs';
const { Pool } = pg;
const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const password = String(process.env.ADMIN_PASSWORD || '');
const name = String(process.env.ADMIN_NAME || 'مدیر سیستم').trim();
if (!email || password.length < 8) { console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (min 8 chars).'); process.exit(1); }
const pool = new Pool({ connectionString: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/ashkan_estate' });
try {
  const hash = await bcrypt.hash(password, 12);
  const result = await pool.query(`INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,'admin') ON CONFLICT(email) DO UPDATE SET name=EXCLUDED.name,password_hash=EXCLUDED.password_hash,role='admin',updated_at=NOW() RETURNING id,name,email,role`, [name,email,hash]);
  console.log('Admin ready:', result.rows[0]);
} finally { await pool.end(); }
