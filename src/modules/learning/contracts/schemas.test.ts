import { describe, expect, it } from 'vitest';
import { CreateSubmissionVersion, SetGrade } from '@/shared/contracts';
import {
  AssignmentCreate,
  AssignmentUpdate,
  LessonCreate,
  LessonUpdate,
  ResourceInput,
} from './schemas';

const uuid = (n: number) => `55555555-5555-4555-8555-${n.toString().padStart(12, '0')}`;

describe('strict write schemas (mass-assignment guard)', () => {
  it('LessonCreate rejects client-controlled identity and status fields', () => {
    const base = { academicYearId: uuid(1), subjectId: uuid(2), title: 'T' };
    expect(LessonCreate.safeParse(base).success).toBe(true);
    for (const extra of [
      { createdBy: uuid(3) },
      { status: 'published' },
      { publishedAt: '2026-01-01T00:00:00.000Z' },
    ]) {
      expect(LessonCreate.safeParse({ ...base, ...extra }).success).toBe(false);
    }
  });
  it('AssignmentCreate defaults to flagged-late (D-014) and rejects status / isLate', () => {
    const base = { academicYearId: uuid(1), subjectId: uuid(2), title: 'A', maxScore: 10 };
    const parsed = AssignmentCreate.parse(base);
    expect(parsed.latePolicy).toBe('allow_flagged');
    expect(AssignmentCreate.safeParse({ ...base, status: 'published' }).success).toBe(false);
    expect(AssignmentCreate.safeParse({ ...base, maxScore: 0 }).success).toBe(false);
    expect(AssignmentCreate.safeParse({ ...base, maxScore: 10.005 }).success).toBe(false);
    expect(AssignmentCreate.safeParse({ ...base, maxScore: 100_000 }).success).toBe(false);
  });
  it('patch schemas reject empty bodies', () => {
    expect(LessonUpdate.safeParse({}).success).toBe(false);
    expect(AssignmentUpdate.safeParse({}).success).toBe(false);
    expect(LessonUpdate.safeParse({ title: 'x' }).success).toBe(true);
  });
  it('shared submission and grade schemas stay strict', () => {
    expect(CreateSubmissionVersion.safeParse({ body: 'hi', studentId: uuid(9) }).success).toBe(
      false,
    );
    expect(CreateSubmissionVersion.safeParse({ body: 'hi', isLate: false }).success).toBe(false);
    expect(SetGrade.safeParse({ score: 5, gradedBy: uuid(9) }).success).toBe(false);
    expect(SetGrade.safeParse({ score: 5, maxScore: 1000 }).success).toBe(false);
  });
  it('text fields reject control characters and over-long values', () => {
    expect(
      LessonCreate.safeParse({ academicYearId: uuid(1), subjectId: uuid(2), title: 'a\u0000b' })
        .success,
    ).toBe(false);
    expect(
      LessonCreate.safeParse({
        academicYearId: uuid(1),
        subjectId: uuid(2),
        title: 'x'.repeat(201),
      }).success,
    ).toBe(false);
    expect(
      LessonCreate.safeParse({ academicYearId: uuid(1), subjectId: uuid(2), title: 'မြန်မာ' })
        .success,
    ).toBe(true);
  });
  it('ResourceInput is a strict discriminated union', () => {
    expect(
      ResourceInput.safeParse({ kind: 'url', url: 'https://example.org', title: 't' }).success,
    ).toBe(true);
    expect(ResourceInput.safeParse({ kind: 'file', fileId: uuid(7), title: 't' }).success).toBe(
      true,
    );
    expect(
      ResourceInput.safeParse({ kind: 'file', fileId: uuid(7), title: 't', url: 'https://x.org' })
        .success,
    ).toBe(false);
    expect(ResourceInput.safeParse({ kind: 'ftp', url: 'x', title: 't' }).success).toBe(false);
  });
});
