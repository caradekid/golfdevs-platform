import { sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { configProblems } from './env';

/** Venue isolation depends on the app not using a database user that can bypass it. */
export async function unsafeDbUser() {
  const { rows } = await db.execute<{ unsafe: boolean }>(sql`
    select exists (select 1 from pg_roles where (rolsuper or rolbypassrls) and pg_has_role(current_user, oid, 'member'))
      or exists (select 1 from pg_tables where schemaname = 'public' and pg_has_role(current_user, tableowner, 'member')) as unsafe`);
  return rows[0].unsafe;
}

export async function startupProblems() {
  const problems = configProblems(process.env);
  if (!problems.length && (await unsafeDbUser())) {
    problems.push('DATABASE_URL uses a user that bypasses venue isolation: use the application user (golf_app)');
  }
  return problems;
}
