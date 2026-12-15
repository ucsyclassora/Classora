/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useViewer } from '@/shared/ui/viewer';
import { FilesPage, type FilesPageProps } from './FilesPage';

/** Route-level screen. The shell and navigation come from the authenticated layout. */
export function FilesScreen(props: FilesPageProps) {
  const manages = useViewer()?.permissions.includes('files.manage_library') ?? false;
  return <FilesPage canManageLibrary={manages} {...props} />;
}
