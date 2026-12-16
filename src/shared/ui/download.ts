/** The only download gate (spec §6). Links are built from the file id so no other URL can ever be rendered. */
export const downloadHref = (fileId: string): string =>
  `/api/v1/files/${encodeURIComponent(fileId)}/download`;
