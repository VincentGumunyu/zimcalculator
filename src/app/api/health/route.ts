import { NextResponse } from 'next/server';

// The health endpoint is used by browser tests, load balancers and hosting
// platforms. It returns no user data and performs no database work.
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json(
    {
      status: 'ok',
      service: 'zimcalculator',
      schemaVersion: 1,
    },
    {
      headers: {
        'Cache-Control': 'no-store, max-age=0',
      },
    },
  );
}
