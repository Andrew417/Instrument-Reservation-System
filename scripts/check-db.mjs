import fs from 'node:fs';
import dotenv from 'dotenv';
import pg from 'pg';

const sources = [];
for (const file of ['.env', '.env.local']) {
    if (fs.existsSync(file)) {
        const parsed = dotenv.parse(fs.readFileSync(file));
        for (const key of ['DATABASE_URL', 'DATABASE_URL_DIRECT']) {
            if (parsed[key]) sources.push({ label: `${file} ${key}`, url: parsed[key] });
        }
    }
}
for (const key of ['DATABASE_URL', 'DATABASE_URL_DIRECT']) {
    if (process.env[key]) sources.push({ label: `shell ${key}`, url: process.env[key] });
}

for (const { label, url } of sources) {
    const u = new URL(url);
    const pool = new pg.Pool({
        connectionString: url,
        max: 1,
        ssl: u.hostname === 'localhost' ? false : { rejectUnauthorized: false },
    });
    try {
        const r = await pool.query(
            `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'reservations'
       AND column_name IN ('door_opener_admin_id','door_closer_admin_id')`
        );
        console.log(`${label} -> ${u.hostname}${u.pathname} -> new columns found: ${r.rowCount}/2`);
    } catch (e) {
        console.log(`${label} -> ${u.hostname}${u.pathname} -> ERROR: ${e.message}`);
    } finally {
        await pool.end();
    }
}