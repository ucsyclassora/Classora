/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { ArchivePage, type ArchivePageProps } from './ArchivePage';

/** Staff screen (the API enforces `archive.view`/`archive.operate`/`archive.approve_deletion`). The shell comes from the layout. */
export function ArchiveScreen(props: ArchivePageProps) {
  return <ArchivePage {...props} />;
}
