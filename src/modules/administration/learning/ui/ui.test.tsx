import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { LocaleProvider } from '@/shared/ui';
import { GradingQueueView, LearningDashboardView } from './AdminViews';
import type { LearningDashboard } from '../services/types';

const render = (node: ReactElement, locale: 'en' | 'my' = 'en') =>
  renderToStaticMarkup(<LocaleProvider initialLocale={locale}>{node}</LocaleProvider>);
const year = {
  id: '22222222-2222-4222-8222-000000000001',
  label: '2026-27',
  startsOn: '2026-06-01',
  endsOn: '2027-03-31',
  status: 'active',
  archivedAt: null,
} as LearningDashboard['year'];

describe('learning dashboard view', () => {
  it('renders cards the caller may see and a notice for hidden ones; never student content', () => {
    const dashboard: LearningDashboard = {
      year,
      readOnly: false,
      lessons: null,
      assignments: null,
      progress: null,
      grading: { ungraded: 4, unreleased: 2, stale: 1 },
    };
    const html = render(<LearningDashboardView dashboard={dashboard} titles={{}} canOpenQueue />);
    expect(html).toContain('Waiting for a grade');
    expect(html).toContain('You do not have access to this section.');
    expect(html).toContain('Totals only');
    expect(html).toContain('/admin/learning/grading-queue');
  });
  it('flags archived years as read only and renders Burmese', () => {
    const dashboard: LearningDashboard = {
      year,
      readOnly: true,
      lessons: { draft: 1, published: 2 },
      assignments: { draft: 0, published: 1, closed: 1 },
      progress: [],
      grading: null,
    };
    expect(
      render(<LearningDashboardView dashboard={dashboard} titles={{}} canOpenQueue={false} />),
    ).toContain('Archived year');
    expect(
      render(
        <LearningDashboardView dashboard={dashboard} titles={{}} canOpenQueue={false} />,
        'my',
      ),
    ).toContain('သင်ကြားရေး အနှစ်ချုပ်');
  });
});

describe('grading queue view', () => {
  it('shows the empty state and a row with a review link', () => {
    expect(
      render(<GradingQueueView rows={[]} studentLabels={{}} titles={{}} nextHref={null} />),
    ).toContain('Nothing is waiting to be graded.');
    const html = render(
      <GradingQueueView
        rows={[
          {
            assignmentId: 'a1' as never,
            submissionVersionId: 'v1' as never,
            studentId: 's1' as never,
            versionNo: 2,
            submittedAt: '2026-12-11T08:00:00.000Z',
            isLate: true,
            state: 'ungraded',
          },
        ]}
        studentLabels={{ s1: 'Student One' }}
        titles={{ a1: 'HW1' }}
        nextHref="/admin/learning/grading-queue?cursor=x"
      />,
    );
    expect(html).toContain('Student One');
    expect(html).toContain('/admin/learning/assignments/a1/submissions?student=s1');
    expect(html).toContain('Load more');
  });
});
