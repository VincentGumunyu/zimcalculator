import type { NextRequest } from 'next/server';
import { createSupportAssistantRouteHandlers } from '@/server/caimex/routeHandler';

export const dynamic = 'force-dynamic';

const handlers = createSupportAssistantRouteHandlers();

export function GET() {
  return handlers.handleGet();
}

export async function POST(request: NextRequest) {
  return handlers.handlePost(request);
}
