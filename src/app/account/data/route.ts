import { exportData } from '@/lib/account';
import { getT } from '@/lib/i18n/server';
import { currentUser } from '@/lib/venue';

export async function GET() {
  const user = await currentUser();
  if (!user) return new Response((await getT())('Sign-in required'), { status: 401 });
  return new Response(JSON.stringify(await exportData(user.id), null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="my-data.json"',
      'Cache-Control': 'no-store',
    },
  });
}
