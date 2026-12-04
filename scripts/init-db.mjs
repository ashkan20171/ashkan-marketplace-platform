import 'dotenv/config';
import fs from 'node:fs/promises';
import pg from 'pg';
const {Pool}=pg;
const pool=new Pool({connectionString:process.env.DATABASE_URL||'postgresql://ashkan:ashkan_dev_password@localhost:5432/ashkan_estate'});
await pool.query(await fs.readFile(new URL('../server/schema.sql',import.meta.url),'utf8'));
await pool.end();
console.log('Ashkan Estate database schema initialized.');
