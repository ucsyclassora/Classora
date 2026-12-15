import type { NextRequest } from 'next/server';
import { updateSession } from '@/platform/supabase/update-session';

/** Session refresh only. Authorization is enforced in services and the database, never here. */
export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|manifest.webmanifest|sw.js|brand/|api/v1/health).*)',
  ],
};
