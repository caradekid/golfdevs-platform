import { sql } from 'drizzle-orm';
import { db } from '@/db/client';

export const dynamic = 'force-dynamic';

/** For an external monitor: does the site respond and reach the database? */
export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true });
  } catch (error) {
    console.error('health', error);
    return Response.json({ ok: false }, { status: 503 });
  }
}
