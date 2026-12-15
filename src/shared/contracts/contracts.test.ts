import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_STATUSES,
  AuditEventInput,
  AUDIT_ACTIONS,
  AUDIT_ACTION_PATTERN,
  ChangeRoleRequest,
  CreateReminder,
  ERROR_CODES,
  HTTP_STATUS_BY_ERROR_CODE,
  LessonResource,
  PageQuery,
  RegisterRequest,
  ROLES,
  ROLE_RANK,
  SendMessageRequest,
  SetAccountStatusRequest,
  SetAdminPermissionRequest,
  SetGrade,
  UpdateOwnProfile,
  UserId,
  FileId,
  appError,
  err,
  ok,
} from './index';

const sql = (file: string): string =>
  readFileSync(join(process.cwd(), 'supabase', 'migrations', file), 'utf8');

describe('enum parity with the database', () => {
  const enums = sql('20261210000002_enums.sql');
  const values = (name: string): string[] => {
    const m = new RegExp(`create type public\\.${name} as enum \\(([^)]*)\\)`).exec(enums);
    return [...(m?.[1] ?? '').matchAll(/'([a-z_]+)'/g)].map((x) => x[1] ?? '');
  };
  it('app_role equals ROLES', () => expect(values('app_role')).toEqual([...ROLES]));
  it('account_status equals ACCOUNT_STATUSES', () =>
    expect(values('account_status')).toEqual([...ACCOUNT_STATUSES]));
  it('ROLE_RANK is strictly ordered owner > senior_admin > admin > member', () => {
    expect(ROLE_RANK.owner).toBeGreaterThan(ROLE_RANK.senior_admin);
    expect(ROLE_RANK.senior_admin).toBeGreaterThan(ROLE_RANK.admin);
    expect(ROLE_RANK.admin).toBeGreaterThan(ROLE_RANK.member);
  });
});

describe('branded ids', () => {
  it('accepts UUIDs and rejects everything else', () => {
    expect(UserId.safeParse('00000000-0000-4000-8000-000000000001').success).toBe(true);
    expect(UserId.safeParse('not-a-uuid').success).toBe(false);
    expect(FileId.safeParse(42).success).toBe(false);
  });
});

describe('mass-assignment protection (strict write schemas)', () => {
  it('registration has no role/status/permission fields and rejects them', () => {
    const base = { email: 'a@example.test', password: 'a-long-password', displayName: 'A' };
    expect(RegisterRequest.safeParse(base).success).toBe(true);
    expect(RegisterRequest.safeParse({ ...base, role: 'owner' }).success).toBe(false);
    expect(RegisterRequest.safeParse({ ...base, accountStatus: 'approved' }).success).toBe(false);
    expect(RegisterRequest.safeParse({ ...base, password: 'short' }).success).toBe(false);
  });
  it('own-profile updates reject role and accountStatus', () => {
    expect(UpdateOwnProfile.safeParse({ displayName: 'New' }).success).toBe(true);
    expect(UpdateOwnProfile.safeParse({ role: 'owner' }).success).toBe(false);
    expect(UpdateOwnProfile.safeParse({ accountStatus: 'approved' }).success).toBe(false);
  });
  it("role changes can never target 'owner'", () => {
    expect(ChangeRoleRequest.safeParse({ to: 'owner' }).success).toBe(false);
    expect(ChangeRoleRequest.safeParse({ to: 'admin' }).success).toBe(true);
  });
  it("status changes cannot target 'pending'", () => {
    expect(SetAccountStatusRequest.safeParse({ to: 'pending' }).success).toBe(false);
    expect(SetAccountStatusRequest.safeParse({ to: 'suspended', reason: 'x' }).success).toBe(true);
  });
  it('permission requests only accept catalog keys', () => {
    expect(
      SetAdminPermissionRequest.safeParse({ permission: 'lessons.manage', granted: true }).success,
    ).toBe(true);
    expect(
      SetAdminPermissionRequest.safeParse({ permission: 'made.up', granted: true }).success,
    ).toBe(false);
  });
  it('grades never accept a client-supplied max score', () => {
    expect(SetGrade.safeParse({ score: 5, maxScoreSnapshot: 100 }).success).toBe(false);
  });
  it('messages enforce limits and unknown keys', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    expect(SendMessageRequest.safeParse({ clientMessageId: id, body: 'hi' }).success).toBe(true);
    expect(SendMessageRequest.safeParse({ clientMessageId: id, body: '' }).success).toBe(false);
    expect(
      SendMessageRequest.safeParse({ clientMessageId: id, body: 'x'.repeat(4001) }).success,
    ).toBe(false);
    expect(
      SendMessageRequest.safeParse({ clientMessageId: id, body: 'hi', senderId: id }).success,
    ).toBe(false);
  });
});

describe('other contract rules', () => {
  it('lesson URL resources must be https', () => {
    const base = { kind: 'url', title: 't', position: 0 } as const;
    expect(LessonResource.safeParse({ ...base, url: 'https://example.test/x' }).success).toBe(true);
    expect(LessonResource.safeParse({ ...base, url: 'http://example.test/x' }).success).toBe(false);
  });
  it('reminders need exactly one target', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    const remindAt = '2026-12-10T08:46:00.000Z';
    expect(CreateReminder.safeParse({ eventId: id, remindAt }).success).toBe(true);
    expect(CreateReminder.safeParse({ remindAt }).success).toBe(false);
    expect(CreateReminder.safeParse({ eventId: id, assignmentId: id, remindAt }).success).toBe(
      false,
    );
  });
  it('page queries default to 30 and cap at 100', () => {
    expect(PageQuery.parse({}).limit).toBe(30);
    expect(PageQuery.safeParse({ limit: '101' }).success).toBe(false);
  });
  it('every error code has an HTTP status and statuses follow API_CONTRACTS.md', () => {
    for (const code of ERROR_CODES) expect(HTTP_STATUS_BY_ERROR_CODE[code]).toBeGreaterThan(399);
    expect(HTTP_STATUS_BY_ERROR_CODE.UNAUTHENTICATED).toBe(401);
    expect(HTTP_STATUS_BY_ERROR_CODE.NOT_FOUND).toBe(404);
    expect(HTTP_STATUS_BY_ERROR_CODE.ARCHIVE_READ_ONLY).toBe(409);
    expect(HTTP_STATUS_BY_ERROR_CODE.VALIDATION_FAILED).toBe(422);
    expect(HTTP_STATUS_BY_ERROR_CODE.RATE_LIMITED).toBe(429);
  });
  it('result helpers', () => {
    expect(ok(1)).toEqual({ ok: true, value: 1 });
    expect(err(appError('NOT_FOUND', 'x'))).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'x' },
    });
  });
  it('audit actions in the catalog all satisfy the action pattern and are unique', () => {
    for (const a of AUDIT_ACTIONS) expect(AUDIT_ACTION_PATTERN.test(a)).toBe(true);
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
    expect(AuditEventInput.safeParse({ action: 'Bad Action' }).success).toBe(false);
    expect(AuditEventInput.parse({ action: 'year.created' }).outcome).toBe('success');
  });
});
