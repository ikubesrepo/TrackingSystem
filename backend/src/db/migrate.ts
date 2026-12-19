import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from './index';
import * as dotenv from 'dotenv';
dotenv.config();
async function runMigrations() {
  console.log('Running migrations...');
  for (const v of ['open','claimed','ready_for_retest','retest_pass','closed','reopened','parked','blocked','closed_not_a_defect']) {
    await pool.query(`ALTER TYPE "public"."ticket_status" ADD VALUE IF NOT EXISTS '${v}'`);
  }
  await migrate(db, { migrationsFolder: './src/db/migrations' });
  console.log('Migrations complete.');
  await pool.end();
}
runMigrations().catch((err) => { console.error('Migration failed:', err); process.exit(1); });
