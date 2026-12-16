import 'server-only';
import { z } from 'zod';
import { UserId } from '@/shared/contracts';
import { getServiceClient } from '@/platform/supabase/service-client';
import type {
  DriveConnectionRecord,
  DriveConnectionStatus,
  DriveConnectionStore,
  PersonalDriveRecord,
  PersonalDriveStore,
} from '@/modules/drive';

/**
 * Service-role half of the drive module (IR-6: allow-listed `ops-*.ts` file). Every call is an `ops.drive_*` /
 * `ops.personal_drive_*` function of migration 0017. Errors carry only the function name and SQLSTATE — never rows,
 * ciphertext, tokens or Drive ids. Ciphertext leaves this file only inside the connection records handed to the
 * token provider / disconnect flow, which decrypt it in memory.
 */
export class DriveStoreError extends Error {
  readonly fn: string;
  readonly sqlState: string | null;
  constructor(fn: string, sqlState: string | null) {
    super(`drive store call failed: ${fn}${sqlState === null ? '' : ` (${sqlState})`}`);
    this.name = 'DriveStoreError';
    this.fn = fn;
    this.sqlState = sqlState;
  }
}

const rpc = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
  const res = await getServiceClient().schema('ops').rpc(fn, args);
  if (res.error !== null)
    throw new DriveStoreError(fn, res.error.code === '' ? null : res.error.code);
  return res.data as unknown;
};

const Status = z.enum(['active', 'revoked', 'error']);
const iso = (v: string): string => new Date(v).toISOString();

export const OwnerRow = z.object({
  id: z.string().uuid(),
  account_label: z.string(),
  root_folder_drive_id: z.string(),
  scopes: z.array(z.string()),
  refresh_token_ciphertext: z.string().nullable(),
  key_id: z.string(),
  status: Status,
  connected_by: z.string().uuid(),
  connected_at: z.string(),
  revoked_at: z.string().nullable(),
});

export const PersonalRow = z.object({
  user_id: z.string().uuid(),
  account_label: z.string(),
  root_folder_drive_id: z.string().nullable(),
  scopes: z.array(z.string()),
  refresh_token_ciphertext: z.string().nullable(),
  key_id: z.string(),
  status: Status,
  connected_at: z.string(),
  revoked_at: z.string().nullable(),
});

export const SummaryRow = z.object({
  status: Status,
  account_label: z.string(),
  connected_at: z.string(),
});

export interface DriveSummary {
  readonly status: DriveConnectionStatus;
  readonly accountLabel: string;
  readonly connectedAt: string;
}

export const toOwnerRecord = (r: z.infer<typeof OwnerRow>): DriveConnectionRecord => ({
  id: r.id,
  provider: 'google_drive',
  accountLabel: r.account_label,
  rootFolderDriveId: r.root_folder_drive_id,
  scopes: r.scopes,
  // `active` and `error` rows always carry ciphertext (table constraints); '' only fails closed at decrypt.
  refreshTokenCiphertext: r.refresh_token_ciphertext ?? '',
  keyId: r.key_id,
  status: r.status,
  connectedBy: UserId.parse(r.connected_by),
  connectedAt: iso(r.connected_at),
  revokedAt: r.revoked_at === null ? null : iso(r.revoked_at),
});

export const toPersonalRecord = (r: z.infer<typeof PersonalRow>): PersonalDriveRecord => ({
  userId: UserId.parse(r.user_id),
  accountLabel: r.account_label,
  rootFolderDriveId: r.root_folder_drive_id,
  scopes: r.scopes,
  refreshTokenCiphertext: r.refresh_token_ciphertext,
  keyId: r.key_id,
  status: r.status,
  connectedAt: iso(r.connected_at),
  revokedAt: r.revoked_at === null ? null : iso(r.revoked_at),
});

const toSummary = (r: z.infer<typeof SummaryRow>): DriveSummary => ({
  status: r.status,
  accountLabel: r.account_label,
  connectedAt: iso(r.connected_at),
});

const nullable = <T>(data: unknown, parse: (v: unknown) => T): T | null =>
  data === null || data === undefined ? null : parse(data);

export function createSupabaseDriveConnectionStore(): DriveConnectionStore {
  return {
    async getActive() {
      return nullable(await rpc('drive_get_connection', {}), (v) =>
        toOwnerRecord(OwnerRow.parse(v)),
      );
    },
    async saveActive(record) {
      await rpc('drive_save_connection', {
        p: {
          id: record.id,
          account_label: record.accountLabel,
          root_folder_drive_id: record.rootFolderDriveId,
          scopes: [...record.scopes],
          refresh_token_ciphertext: record.refreshTokenCiphertext,
          key_id: record.keyId,
          connected_by: record.connectedBy,
          connected_at: record.connectedAt,
        },
      });
    },
    async setStatus(id, status, at) {
      await rpc('drive_set_connection_status', { p_id: id, p_status: status, p_at: at });
    },
  };
}

export function createSupabasePersonalDriveStore(): PersonalDriveStore {
  return {
    async get(userId) {
      return nullable(await rpc('personal_drive_get', { p_user: userId }), (v) =>
        toPersonalRecord(PersonalRow.parse(v)),
      );
    },
    async save(record) {
      await rpc('personal_drive_save', {
        p: {
          user_id: record.userId,
          account_label: record.accountLabel,
          root_folder_drive_id: record.rootFolderDriveId,
          scopes: [...record.scopes],
          refresh_token_ciphertext: record.refreshTokenCiphertext,
          key_id: record.keyId,
          connected_at: record.connectedAt,
        },
      });
    },
    async setStatus(userId, status, at) {
      await rpc('personal_drive_set_status', { p_user: userId, p_status: status, p_at: at });
    },
  };
}

/** Status-only read of the Owner connection (no ciphertext leaves the database). */
export async function getOwnerDriveSummary(): Promise<DriveSummary | null> {
  return nullable(await rpc('drive_connection_summary', {}), (v) => toSummary(SummaryRow.parse(v)));
}
