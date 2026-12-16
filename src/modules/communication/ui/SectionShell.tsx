'use client';
import type { ReactNode } from 'react';
import './member5.css';

/**
 * The app shell and navigation come from the authenticated layout now. This stays as the place that loads the
 * styles of the three Member 5 pages.
 */
export function SectionShell(props: {
  currentPath: '/chat' | '/calendar' | '/notifications';
  children: ReactNode;
}) {
  return <>{props.children}</>;
}
