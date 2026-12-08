import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

const url = process.env.MIGRATE_URL;
if (!url) {
    console.error('Set MIGRATE_URL first.');
    process.exit(1);
}
const u = new URL(url);
console.log('Target:', u.hostname + u.pathname);

const pool = new pg.Pool({ connectionString: url, max: 1, ssl: false });
try {
    const hist = await pool.query(
        "SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations"
    ).catch(() => ({ rows: [{ n: 'no history table' }] }));
    console.log('History rows before:', hist.rows[0].n);
    await migrate(drizzle(pool), { migrationsFolder: './drizzle' });
    console.log('Migrations finished');
} catch (error) {
    console.error('MIGRATION ERROR:', error);
    process.exitCode = 1;
} finally {
    await pool.end();
}