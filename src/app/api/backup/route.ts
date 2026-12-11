import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { audit } from '@/lib/server/db';
import { exportAll } from '@/lib/server/backup';

export const GET = handler(async (_req, user) => {
  const data = await exportAll();
  await audit(user.email, 'backup.download', null, null);
  return new NextResponse(JSON.stringify(data, null, 1), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="desk-backup-${data.exportedAt.slice(0, 10)}.json"`,
      'Cache-Control': 'no-store',
    },
  });
});
