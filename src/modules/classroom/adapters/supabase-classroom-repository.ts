import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  ACADEMIC_YEAR_STATUSES,
  AcademicYearId,
  Locale,
  MembershipId,
  SubjectId,
  UserId,
  appError,
  err,
  ok,
  type AcademicYear,
  type AppError,
  type Classroom,
  type Result,
  type SubjectEnrollment,
} from '@/shared/contracts';
import { mapDbError } from '@/platform/supabase';
import type {
  CreateSubjectRequest,
  UpdateClassroomRequest,
  UpdateSubjectRequest,
} from '../domain/schemas';
import type { MembershipView, SubjectView } from '../domain/types';
import type { ClassroomRepository } from '../ports';

const iso = (v: string): string => new Date(v).toISOString();
const internal = (): AppError => appError('INTERNAL', 'error.internal');
const dbErr = (e: { message: string; code?: string | undefined }): AppError => mapDbError(e);

const ClassroomRow = z.object({
  name: z.string(),
  description: z.string().nullable(),
  default_timezone: z.string(),
  default_locale: Locale,
});
const YearRow = z.object({
  id: AcademicYearId,
  label: z.string(),
  starts_on: z.string(),
  ends_on: z.string(),
  status: z.enum(ACADEMIC_YEAR_STATUSES),
  archived_at: z.string().nullable(),
});
const SubjectRow = z.object({
  id: SubjectId,
  academic_year_id: AcademicYearId,
  name: z.string(),
  code: z.string().nullable(),
  description: z.string().nullable(),
  is_active: z.boolean(),
});
const MembershipRow = z.object({
  id: MembershipId,
  academic_year_id: AcademicYearId,
  user_id: UserId,
  joined_at: z.string(),
  ended_at: z.string().nullable(),
});
const EnrollmentRow = z.object({
  subject_id: SubjectId,
  academic_year_id: AcademicYearId,
  user_id: UserId,
  membership_id: MembershipId,
  ended_at: z.string().nullable(),
});
const SummaryRow = z.object({ id: UserId, display_name: z.string() });

const CLASSROOM_COLS = 'name,description,default_timezone,default_locale';
const YEAR_COLS = 'id,label,starts_on,ends_on,status,archived_at';
const SUBJECT_COLS = 'id,academic_year_id,name,code,description,is_active';
const MEMBERSHIP_COLS = 'id,academic_year_id,user_id,joined_at,ended_at';

const toClassroom = (r: z.infer<typeof ClassroomRow>): Classroom => ({
  name: r.name,
  description: r.description,
  defaultTimezone: r.default_timezone,
  defaultLocale: r.default_locale,
});
const toYear = (r: z.infer<typeof YearRow>): AcademicYear => ({
  id: r.id,
  label: r.label,
  startsOn: r.starts_on,
  endsOn: r.ends_on,
  status: r.status,
  archivedAt: r.archived_at === null ? null : iso(r.archived_at),
});
const toSubject = (r: z.infer<typeof SubjectRow>): SubjectView => ({
  id: r.id,
  academicYearId: r.academic_year_id,
  name: r.name,
  code: r.code,
  description: r.description,
  isActive: r.is_active,
});

/**
 * Supabase adapter over tables that EXIST in migrations 001–008. USER-SCOPED client: RLS applies to all of it.
 * NOT exercised against a live database in this delivery (no Supabase available) — see the handoff report.
 */
export function createSupabaseClassroomRepository(supabase: SupabaseClient): ClassroomRepository {
  async function one<S extends z.ZodTypeAny, T>(
    run: PromiseLike<{
      data: unknown;
      error: { message: string; code?: string | undefined } | null;
    }>,
    schema: S,
    map: (row: z.infer<S>) => T,
  ): Promise<Result<T, AppError>> {
    const { data, error } = await run;
    if (error !== null) return err(dbErr(error));
    const row = schema.safeParse(data);
    return row.success ? ok(map(row.data as z.infer<S>)) : err(internal());
  }
  async function maybeOne<S extends z.ZodTypeAny, T>(
    run: PromiseLike<{
      data: unknown;
      error: { message: string; code?: string | undefined } | null;
    }>,
    schema: S,
    map: (row: z.infer<S>) => T,
  ): Promise<Result<T | null, AppError>> {
    const { data, error } = await run;
    if (error !== null) return err(dbErr(error));
    if (data === null) return ok(null);
    const row = schema.safeParse(data);
    return row.success ? ok(map(row.data as z.infer<S>)) : err(internal());
  }
  async function many<S extends z.ZodTypeAny, T>(
    run: PromiseLike<{
      data: unknown;
      error: { message: string; code?: string | undefined } | null;
    }>,
    schema: S,
    map: (row: z.infer<S>) => T,
  ): Promise<Result<T[], AppError>> {
    const { data, error } = await run;
    if (error !== null) return err(dbErr(error));
    const rows = z.array(schema).safeParse(data);
    return rows.success ? ok((rows.data as z.infer<S>[]).map(map)) : err(internal());
  }
  async function exists(
    run: PromiseLike<{
      data: unknown;
      error: { message: string; code?: string | undefined } | null;
    }>,
  ): Promise<Result<boolean, AppError>> {
    const { data, error } = await run;
    if (error !== null) return err(dbErr(error));
    return ok(Array.isArray(data) && data.length > 0);
  }

  async function namesFor(ids: readonly string[]): Promise<Result<Map<string, string>, AppError>> {
    const names = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 200) {
      // get_profile_summaries caps at 200 ids per call and returns safe fields only; anonymized => 'Former member'.
      const res = await supabase.rpc('get_profile_summaries', { p_ids: ids.slice(i, i + 200) });
      if (res.error !== null) return err(dbErr(res.error));
      const rows = z.array(SummaryRow).safeParse(res.data as unknown);
      if (!rows.success) return err(internal());
      for (const r of rows.data) names.set(r.id, r.display_name);
    }
    return ok(names);
  }
  const withNames = async (
    rows: z.infer<typeof MembershipRow>[],
  ): Promise<Result<MembershipView[], AppError>> => {
    const names = await namesFor([...new Set(rows.map((r) => r.user_id))]);
    if (!names.ok) return names;
    return ok(
      rows.map((r) => ({
        id: r.id,
        academicYearId: r.academic_year_id,
        userId: r.user_id,
        joinedAt: iso(r.joined_at),
        endedAt: r.ended_at === null ? null : iso(r.ended_at),
        displayName: names.value.get(r.user_id) ?? 'Former member',
      })),
    );
  };

  return {
    getClassroom: () =>
      one(
        supabase.from('classroom').select(CLASSROOM_COLS).eq('id', 1).single(),
        ClassroomRow,
        toClassroom,
      ),

    updateClassroom(patch: UpdateClassroomRequest) {
      const cols: Record<string, string | null> = {};
      if (patch.name !== undefined) cols.name = patch.name;
      if (patch.description !== undefined) cols.description = patch.description;
      if (patch.defaultTimezone !== undefined) cols.default_timezone = patch.defaultTimezone;
      if (patch.defaultLocale !== undefined) cols.default_locale = patch.defaultLocale;
      return one(
        supabase.from('classroom').update(cols).eq('id', 1).select(CLASSROOM_COLS).single(),
        ClassroomRow,
        toClassroom,
      );
    },

    listYears: () =>
      many(
        supabase.from('academic_years').select(YEAR_COLS).order('starts_on', { ascending: false }),
        YearRow,
        toYear,
      ),
    getYear: (id) =>
      maybeOne(
        supabase.from('academic_years').select(YEAR_COLS).eq('id', id).maybeSingle(),
        YearRow,
        toYear,
      ),
    getActiveYear: () =>
      maybeOne(
        supabase.from('academic_years').select(YEAR_COLS).eq('status', 'active').maybeSingle(),
        YearRow,
        toYear,
      ),

    async listYearsOfMember(userId) {
      const memberships = await many(
        supabase.from('academic_year_memberships').select('academic_year_id').eq('user_id', userId),
        z.object({ academic_year_id: AcademicYearId }),
        (r) => r.academic_year_id,
      );
      if (!memberships.ok) return memberships;
      const ids = [...new Set(memberships.value)];
      if (ids.length === 0) return ok([]);
      return many(
        supabase
          .from('academic_years')
          .select(YEAR_COLS)
          .in('id', ids)
          .order('starts_on', { ascending: false }),
        YearRow,
        toYear,
      );
    },

    async listMemberships(year) {
      const rows = await many(
        supabase
          .from('academic_year_memberships')
          .select(MEMBERSHIP_COLS)
          .eq('academic_year_id', year)
          .order('joined_at', { ascending: true })
          .limit(1000),
        MembershipRow,
        (r) => r,
      );
      return rows.ok ? withNames(rows.value) : rows;
    },

    async getMembership(id) {
      const row = await maybeOne(
        supabase
          .from('academic_year_memberships')
          .select(MEMBERSHIP_COLS)
          .eq('id', id)
          .maybeSingle(),
        MembershipRow,
        (r) => r,
      );
      if (!row.ok || row.value === null) return row.ok ? ok(null) : row;
      const named = await withNames([row.value]);
      return named.ok ? ok(named.value[0] ?? null) : named;
    },

    listSubjects: (year) =>
      many(
        supabase
          .from('subjects')
          .select(SUBJECT_COLS)
          .eq('academic_year_id', year)
          .order('name', { ascending: true }),
        SubjectRow,
        toSubject,
      ),
    getSubject: (id) =>
      maybeOne(
        supabase.from('subjects').select(SUBJECT_COLS).eq('id', id).maybeSingle(),
        SubjectRow,
        toSubject,
      ),

    createSubject(year, input: CreateSubjectRequest, createdBy) {
      return one(
        supabase
          .from('subjects')
          .insert({
            academic_year_id: year,
            name: input.name,
            code: input.code ?? null,
            description: input.description ?? null,
            is_active: input.isActive,
            created_by: createdBy,
          })
          .select(SUBJECT_COLS)
          .single(),
        SubjectRow,
        toSubject,
      );
    },

    updateSubject(id, patch: UpdateSubjectRequest) {
      const cols: Record<string, string | boolean | null> = {};
      if (patch.name !== undefined) cols.name = patch.name;
      if (patch.code !== undefined) cols.code = patch.code;
      if (patch.description !== undefined) cols.description = patch.description;
      if (patch.isActive !== undefined) cols.is_active = patch.isActive;
      return one(
        supabase.from('subjects').update(cols).eq('id', id).select(SUBJECT_COLS).single(),
        SubjectRow,
        toSubject,
      );
    },

    listActiveEnrollments: (subject) =>
      many(
        supabase
          .from('subject_enrollments')
          .select('subject_id,academic_year_id,user_id,membership_id,ended_at')
          .eq('subject_id', subject)
          .is('ended_at', null),
        EnrollmentRow,
        (r): SubjectEnrollment => ({
          subjectId: r.subject_id,
          academicYearId: r.academic_year_id,
          userId: r.user_id,
          membershipId: r.membership_id,
          endedAt: r.ended_at === null ? null : iso(r.ended_at),
        }),
      ),

    async enroll({ subject, membershipId, userId, createdBy }) {
      const { error } = await supabase.from('subject_enrollments').insert({
        academic_year_id: subject.academicYearId,
        subject_id: subject.id,
        membership_id: membershipId,
        user_id: userId,
        created_by: createdBy,
      });
      return error === null ? ok(undefined) : err(dbErr(error));
    },

    async endEnrollment(subject, userId) {
      const { error } = await supabase
        .from('subject_enrollments')
        .update({ ended_at: new Date().toISOString() })
        .eq('subject_id', subject)
        .eq('user_id', userId)
        .is('ended_at', null);
      return error === null ? ok(undefined) : err(dbErr(error));
    },

    hasCurrentMembership: (userId, year) =>
      exists(
        supabase
          .from('academic_year_memberships')
          .select('id')
          .eq('user_id', userId)
          .eq('academic_year_id', year)
          .is('ended_at', null)
          .limit(1),
      ),
    hasAnyMembership: (userId, year) =>
      exists(
        supabase
          .from('academic_year_memberships')
          .select('id')
          .eq('user_id', userId)
          .eq('academic_year_id', year)
          .limit(1),
      ),
    isEnrolled: (userId, subject) =>
      exists(
        supabase
          .from('subject_enrollments')
          .select('id')
          .eq('user_id', userId)
          .eq('subject_id', subject)
          .is('ended_at', null)
          .limit(1),
      ),
  };
}
