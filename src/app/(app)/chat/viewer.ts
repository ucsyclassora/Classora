import 'server-only';
import { headers } from 'next/headers';
import { getAuthorizationService } from '@/platform/authz/server';

export type ViewerResult =
  | { status: 'ok'; viewer: { userId: string; permissions: string[] } }
  | { status: 'denied' | 'unavailable' };

/**
 * Server-side gate for the three Member 5 pages. It only decides whether to render; every API call the
 * screens make is authorized again on the server. UI gating is never the security boundary.
 */
export async function loadViewer(): Promise<ViewerResult> {
  try {
    const authz = await getAuthorizationService();
    const request = new Request('http://internal', { headers: await headers() });
    const ctx = await authz.getContext(request);
    if (!ctx.ok) return { status: 'denied' };
    if (ctx.value.accountStatus !== 'approved') return { status: 'denied' };
    return {
      status: 'ok',
      viewer: { userId: ctx.value.userId, permissions: [...ctx.value.permissions] },
    };
  } catch {
    return { status: 'unavailable' };
  }
}
