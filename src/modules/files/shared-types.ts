import type { FILE_VISIBILITIES, UPLOAD_STATES } from '@/shared/contracts';

/** Re-exports of shared contract types so module files import contracts from ONE place. */
export type {
  AcademicYearId,
  FileId,
  FilePurpose,
  FolderId,
  Instant,
  UserId,
} from '@/shared/contracts';
export type Visibility = (typeof FILE_VISIBILITIES)[number];
export type UploadStateValue = (typeof UPLOAD_STATES)[number];
