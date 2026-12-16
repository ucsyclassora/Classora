'use client';
import { ErrorState, PermissionDenied } from '@/shared/ui';

export function Unavailable(props: { kind: 'denied' | 'unavailable' }) {
  return props.kind === 'denied' ? <PermissionDenied /> : <ErrorState />;
}
