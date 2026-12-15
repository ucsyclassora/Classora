import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { LocaleProvider } from '@/shared/ui';
import type { Assignment, Lesson, LessonResource, SubmissionVersion } from '@/shared/contracts';
import {
  AssignmentDetailView,
  GradePanel,
  LessonDetailView,
  SubmissionForm,
  VersionHistory,
} from './StudentViews';
import { SubmissionReview } from './StaffViews';
import { PageFailure } from './common';

const render = (node: ReactElement, locale: 'en' | 'my' = 'en') =>
  renderToStaticMarkup(<LocaleProvider initialLocale={locale}>{node}</LocaleProvider>);
const noop = () => Promise.resolve({ ok: true as const, value: null });
const uuid = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${n.toString().padStart(12, '0')}`;

const lesson: Lesson = {
  id: uuid(1) as Lesson['id'],
  academicYearId: uuid(2) as Lesson['academicYearId'],
  subjectId: uuid(3) as Lesson['subjectId'],
  title: 'Fractions',
  body: '<script>alert(1)</script>\nSecond line',
  status: 'published',
  publishedAt: '2026-12-01T00:00:00.000Z',
  createdBy: uuid(4) as Lesson['createdBy'],
};
const resources: LessonResource[] = [
  { kind: 'url', url: 'https://example.org/a', title: 'Khan', position: 0 },
  {
    kind: 'file',
    fileId: uuid(9) as Extract<LessonResource, { kind: 'file' }>['fileId'],
    title: 'Sheet',
    position: 1,
  },
];

describe('learning views: safety', () => {
  it('renders user content as escaped text and external links with rel=noopener noreferrer', () => {
    const html = render(
      <LessonDetailView model={{ lesson, resources }} subjectName="Math" linkedAssignments={[]} />,
    );
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('example.org');
  });

  it('shows the Burmese UI when the locale is my', () => {
    const html = render(
      <LessonDetailView model={{ lesson, resources }} subjectName="Math" linkedAssignments={[]} />,
      'my',
    );
    expect(html).toContain('ရင်းမြစ်များ');
  });
});

describe('submission form states', () => {
  it('shows the reason instead of a form when the assignment is not accepting', () => {
    const html = render(
      <SubmissionForm
        window={{ state: 'not_accepting', reason: 'closed' }}
        submit={() => Promise.reject(new Error('never'))}
      />,
    );
    expect(html).not.toContain('<form');
    expect(html).toContain('Closed');
  });
  it('renders an accessible labelled textarea when open', () => {
    const html = render(
      <SubmissionForm
        window={{ state: 'open' }}
        submit={() => Promise.reject(new Error('never'))}
      />,
    );
    expect(html).toMatch(/<label for="[^"]+">Your answer<\/label>/);
    expect(html).toContain('<textarea');
    expect(html).toContain('disabled=""'); // empty answer cannot be submitted
  });
});

const version = (n: number, over: Partial<SubmissionVersion> = {}): SubmissionVersion => ({
  id: uuid(100 + n) as SubmissionVersion['id'],
  submissionId: uuid(50) as SubmissionVersion['submissionId'],
  versionNo: n,
  body: `answer ${n}`,
  fileIds: [],
  submittedAt: '2026-12-11T08:00:00.000Z',
  isLate: false,
  ...over,
});

describe('version history and grades', () => {
  it('lists versions newest first and flags late ones', () => {
    const html = render(<VersionHistory versions={[version(1), version(2, { isLate: true })]} />);
    expect(html.indexOf('Version 2')).toBeLessThan(html.indexOf('Version 1'));
    expect(html).toContain('Late');
  });
  it('shows the empty state when nothing is submitted', () => {
    expect(render(<VersionHistory versions={[]} />)).toContain('You have not submitted yet.');
  });
  it('shows released grades without grader identity, and the stale warning', () => {
    const html = render(
      <GradePanel
        grades={[
          {
            gradeId: uuid(7),
            versionNo: 1,
            score: 8,
            maxScore: 10,
            feedback: 'Well done',
            isEffective: true,
            isStale: true,
            releasedAt: '2026-12-11T09:00:00.000Z',
          },
        ]}
      />,
    );
    expect(html).toContain('8 / 10');
    expect(html).toContain('Well done');
    expect(html).toContain('You have submitted a newer version since this grade.');
    expect(html).not.toContain('gradedBy');
  });
  it('shows "no grade" before release', () => {
    expect(render(<GradePanel grades={[]} />)).toContain('No grade has been released yet.');
  });
});

describe('assignment detail and review', () => {
  const assignment: Assignment = {
    id: uuid(20) as Assignment['id'],
    academicYearId: lesson.academicYearId,
    subjectId: lesson.subjectId,
    lessonId: null,
    title: 'HW1',
    instructions: 'Do it',
    dueAt: '2026-12-20T00:00:00.000Z',
    maxScore: 10,
    status: 'published',
    latePolicy: 'allow_flagged',
  };
  it('hides the submit form when no submit action is provided (e.g. staff who are not enrolled)', () => {
    const html = render(
      <AssignmentDetailView
        model={{ assignment, window: { state: 'open' } }}
        subjectName="Math"
        lessonLink={null}
        versions={[]}
        grades={[]}
        submit={null}
      />,
    );
    expect(html).not.toContain('<textarea');
    expect(html).toContain('HW1');
  });
  it('review blocks grading of your own work', () => {
    const html = render(
      <SubmissionReview
        studentLabel="Me"
        versions={[version(1)]}
        maxScore={10}
        isOwnWork
        grade={null}
        revisions={[]}
        gradeVersion={noop}
        release={null}
      />,
    );
    expect(html).toContain('You cannot grade your own work.');
    expect(html).not.toContain('Save grade');
  });
  it('review asks for a reason only when revising an existing grade', () => {
    const first = render(
      <SubmissionReview
        studentLabel="S"
        versions={[version(1)]}
        maxScore={10}
        isOwnWork={false}
        grade={null}
        revisions={[]}
        gradeVersion={noop}
        release={noop}
      />,
    );
    expect(first).not.toContain('Reason for the change');
    const revising = render(
      <SubmissionReview
        studentLabel="S"
        versions={[version(1)]}
        maxScore={10}
        isOwnWork={false}
        grade={{
          gradeId: uuid(8),
          released: false,
          revisionNo: 1,
          score: 5,
          feedback: null,
          versionNo: 1,
        }}
        revisions={[]}
        gradeVersion={noop}
        release={noop}
      />,
    );
    expect(revising).toContain('Reason for the change');
    expect(revising).toContain('Release to student');
  });
});

describe('page failure states', () => {
  it('maps codes to the right required state without leaking raw errors', () => {
    expect(render(<PageFailure code="FORBIDDEN" message="auth.forbidden" />)).toContain(
      'role="alert"',
    );
    expect(render(<PageFailure code="SERVICE_UNAVAILABLE" message="x" />)).toContain(
      'not connected',
    );
    expect(render(<PageFailure code="INTERNAL" message="error.internal" />)).toContain(
      'role="alert"',
    );
  });
});
