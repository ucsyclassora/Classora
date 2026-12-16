import { err } from '@/shared/contracts';
import { driveNotConfigured } from '../errors';
import type { DriveGateway } from '../types';

/**
 * Used while Google OAuth is not configured (Owner-approved deferral): every call fails closed with a safe
 * SERVICE_UNAVAILABLE so the rest of the module works and nothing pretends to persist bytes.
 */
export function createDisabledDriveGateway(): DriveGateway {
  const fail = () => Promise.resolve(err(driveNotConfigured()));
  return {
    createResumableSession: fail,
    cancelSession: fail,
    findByUploadMarker: fail,
    getObject: fail,
    readHead: fail,
    openStream: fail,
    trashObject: fail,
    copyObject: fail,
  };
}
