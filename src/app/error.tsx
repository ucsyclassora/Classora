'use client';
import { PageError } from '@/shared/ui';

export default function ErrorPage(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <PageError digest={props.error.digest} onRetry={props.reset} />;
}
