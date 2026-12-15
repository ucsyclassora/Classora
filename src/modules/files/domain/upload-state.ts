import type { UploadStateValue } from '../shared-types';
import type { UploadSessionState } from '../types';

/** Version upload-state transitions (shared UPLOAD_STATES vocabulary). Terminal states never change. */
const VERSION_TRANSITIONS: Readonly<Record<UploadStateValue, readonly UploadStateValue[]>> = {
  pending: ['uploading', 'verifying', 'failed'],
  uploading: ['uploading', 'verifying', 'failed'],
  verifying: ['complete', 'failed', 'quarantined'],
  complete: [],
  failed: [],
  quarantined: [],
};

export const canTransitionVersion = (from: UploadStateValue, to: UploadStateValue): boolean =>
  VERSION_TRANSITIONS[from].includes(to);

const SESSION_TRANSITIONS: Readonly<Record<UploadSessionState, readonly UploadSessionState[]>> = {
  open: ['completed', 'cancelled', 'expired', 'failed'],
  completed: [],
  cancelled: [],
  expired: [],
  failed: [],
};

export const canTransitionSession = (from: UploadSessionState, to: UploadSessionState): boolean =>
  SESSION_TRANSITIONS[from].includes(to);

/** A version in one of these states can never be downloaded by anyone. */
export const isServable = (state: UploadStateValue): boolean => state === 'complete';
