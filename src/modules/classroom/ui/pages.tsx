import { redirect } from 'next/navigation';
import type { AcademicYear, AppError, AuthContext, Locale, UserId } from '@/shared/contracts';
import { CLASSROOM_TIMEZONE } from '@/shared/contracts';
import { EmptyState, ErrorState, PermissionDenied, Segment } from '@/shared/ui';
import { getIdentityRuntime } from '@/modules/identity';
import type { FormAction } from '../action-result';
import type { ClassroomRuntime } from '../runtime-types';
import { getClassroomRuntime } from '../server';
import { ActionForm } from './ActionForm';
import { errorMessageKey, type ClassroomTranslator } from './messages';
import { getServerT } from './server-locale';
import { Badge, PageSection, classroomStyles as s } from './ui';

const ROUTES = {
  login: '/auth/login',
  subjects: '/classroom/subjects',
  years: '/academic-years',
  classroom: '/classroom',
} as const;

/** Subjects and academic years are tabs of the Classroom page, not separate destinations. */
export type ClassroomTab = 'overview' | 'subjects' | 'years';
const TAB_HREF: Record<ClassroomTab, string> = {
  overview: ROUTES.classroom,
  subjects: `${ROUTES.classroom}?tab=subjects`,
  years: `${ROUTES.classroom}?tab=years`,
};
export const parseClassroomTab = (value: string | undefined): ClassroomTab =>
  value === 'subjects' || value === 'years' ? value : 'overview';

/** Page guard: only APPROVED accounts reach classroom pages; others are sent where they belong. */
async function requireApproved(rt: ClassroomRuntime, here: string): Promise<AuthContext> {
  const ctx = await rt.authContext();
  if (ctx.ok) return ctx.value;
  if (ctx.error.code === 'UNAUTHENTICATED' || ctx.error.code === 'ACCOUNT_DISABLED')
    redirect(`${ROUTES.login}?next=${encodeURIComponent(here)}`);
  redirect('/accounts/status');
}

const failed = (t: ClassroomTranslator, e: AppError) => (
  <ErrorState message={t(errorMessageKey(e))} />
);
const yearStatusLabel = (t: ClassroomTranslator, y: AcademicYear) => t(`cr.status.${y.status}`);
/** Calendar dates have no time zone: format them as UTC so they never shift by a day. */
const formatDate = (d: string, locale: Locale): string =>
  new Intl.DateTimeFormat(locale === 'my' ? 'my-MM' : 'en-GB', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(`${d}T00:00:00Z`));
const dates = (y: AcademicYear, locale: Locale) =>
  `${formatDate(y.startsOn, locale)} – ${formatDate(y.endsOn, locale)}`;

type Bound = (id: string, form: FormData) => ReturnType<FormAction>;

// ------------------------------------------------------------------------------------------------ overview

export async function ClassroomPage(props: {
  updateClassroom: FormAction;
  createYear: FormAction;
  createSubject: Bound;
  tab: ClassroomTab;
}) {
  const { t, locale } = await getServerT();
  const rt = await getClassroomRuntime();
  const here = TAB_HREF[props.tab];
  const ctx = await requireApproved(rt, here);
  const [room, years] = await Promise.all([
    rt.service.getClassroom(ctx),
    rt.service.listYears(ctx),
  ]);
  if (!room.ok) return failed(t, room.error);
  const active = years.ok ? years.value.find((y) => y.status === 'active') : undefined;
  const tabs: readonly { id: ClassroomTab; label: string }[] = [
    { id: 'overview', label: t('cr.tab.overview') },
    { id: 'subjects', label: t('cr.overview.subjects_link') },
    { id: 'years', label: t('cr.overview.years_link') },
  ];
  return (
    <div className="cl-page">
      <Segment tone="page" level={1} title={room.value.name}>
        {room.value.description ? <p className={s.muted}>{room.value.description}</p> : undefined}
      </Segment>
      <nav className="cl-tabs" aria-label={t('cr.overview.title')}>
        {tabs.map((tab) => (
          <a
            key={tab.id}
            href={TAB_HREF[tab.id]}
            className="cl-tabs__tab"
            aria-current={tab.id === props.tab ? 'page' : undefined}
          >
            {tab.label}
          </a>
        ))}
      </nav>
      {props.tab === 'overview' ? (
        <>
          <PageSection title={t('cr.overview.active_year')}>
            {active ? (
              <p className={s.row}>
                <strong>{active.label}</strong>
                <Badge>{yearStatusLabel(t, active)}</Badge>
                <span className={s.muted}>{dates(active, locale)}</span>
              </p>
            ) : (
              <p className={s.muted}>{t('cr.overview.no_active_year')}</p>
            )}
          </PageSection>
          {ctx.permissions.has('classroom.manage') ? (
            <PageSection title={t('cr.overview.settings')}>
              <ActionForm
                action={props.updateClassroom}
                submitLabel={t('cr.save')}
                fields={[
                  {
                    name: 'name',
                    label: t('cr.overview.name'),
                    type: 'text',
                    required: true,
                    maxLength: 120,
                    defaultValue: room.value.name,
                  },
                  {
                    name: 'description',
                    label: t('cr.overview.description'),
                    type: 'textarea',
                    maxLength: 2000,
                    defaultValue: room.value.description ?? '',
                  },
                  {
                    name: 'defaultTimezone',
                    label: t('cr.overview.timezone'),
                    type: 'text',
                    required: true,
                    maxLength: 64,
                    defaultValue: room.value.defaultTimezone,
                    hint: CLASSROOM_TIMEZONE,
                  },
                  {
                    name: 'defaultLocale',
                    label: t('cr.overview.locale'),
                    type: 'select',
                    defaultValue: room.value.defaultLocale,
                    options: [
                      { value: 'en', label: t('locale.en') },
                      { value: 'my', label: t('locale.my') },
                    ],
                  },
                ]}
              />
            </PageSection>
          ) : null}
        </>
      ) : null}
      {props.tab === 'subjects' ? (
        <SubjectsTab rt={rt} ctx={ctx} years={years} createSubject={props.createSubject} />
      ) : null}
      {props.tab === 'years' ? <YearsTab rt={rt} ctx={ctx} createYear={props.createYear} /> : null}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ academic years

async function YearsTab(props: { rt: ClassroomRuntime; ctx: AuthContext; createYear: FormAction }) {
  const { t, locale } = await getServerT();
  const { rt, ctx } = props;
  const [all, mine] = await Promise.all([rt.service.listYears(ctx), rt.service.listMyYears(ctx)]);
  const item = (y: AcademicYear) => (
    <li key={y.id} className={s.item}>
      <div className={s.itemHead}>
        <strong>{y.label}</strong>
        <Badge>{yearStatusLabel(t, y)}</Badge>
      </div>
      <span className={s.hint}>{dates(y, locale)}</span>
      <a className={s.link} href={`${ROUTES.years}/${y.id}`}>
        {t('cr.years.open')}
      </a>
    </li>
  );
  return (
    <>
      <PageSection title={t('cr.years.mine')}>
        {!mine.ok ? (
          failed(t, mine.error)
        ) : mine.value.length === 0 ? (
          <EmptyState title={t('cr.years.mine_empty')} />
        ) : (
          <ul className={s.list}>{mine.value.map(item)}</ul>
        )}
      </PageSection>
      <PageSection title={t('cr.years.all')}>
        {!all.ok ? failed(t, all.error) : <ul className={s.list}>{all.value.map(item)}</ul>}
      </PageSection>
      {ctx.permissions.has('years.manage') ? (
        <PageSection title={t('cr.years.create')}>
          <ActionForm
            action={props.createYear}
            submitLabel={t('cr.years.create')}
            resetOnSuccess
            fields={[
              {
                name: 'label',
                label: t('cr.years.label'),
                type: 'text',
                required: true,
                maxLength: 60,
              },
              { name: 'startsOn', label: t('cr.years.starts'), type: 'date', required: true },
              { name: 'endsOn', label: t('cr.years.ends'), type: 'date', required: true },
            ]}
          />
        </PageSection>
      ) : null}
    </>
  );
}

export async function AcademicYearDetailPage(props: {
  yearId: string;
  updateYear: Bound;
  activateYear: Bound;
  addMembership: Bound;
  endMembership: Bound;
}) {
  const { t, locale } = await getServerT();
  const rt = await getClassroomRuntime();
  const here = `${ROUTES.years}/${props.yearId}`;
  const ctx = await requireApproved(rt, here);
  const year = await rt.service.getYear(ctx, props.yearId);
  if (!year.ok)
    return year.error.code === 'NOT_FOUND' ? (
      <EmptyState title={t('code.NOT_FOUND')} />
    ) : (
      failed(t, year.error)
    );
  const y = year.value;
  const canYears = ctx.permissions.has('years.manage');
  const canMembers = ctx.permissions.has('memberships.manage');
  const roster = canMembers ? await rt.service.listMemberships(ctx, y.id) : null;

  let candidates: { value: string; label: string }[] = [];
  if (canMembers && roster?.ok && y.status !== 'archived') {
    const identity = await getIdentityRuntime();
    const directory = await identity.service.listDirectory(ctx, { limit: 200 });
    const current = new Set<UserId>(
      roster.value.filter((m) => m.endedAt === null).map((m) => m.userId),
    );
    if (directory.ok)
      candidates = directory.value
        .filter((p) => !current.has(p.id))
        .map((p) => ({ value: p.id, label: p.displayName }));
  }

  return (
    <div className="cl-page">
      <Segment
        tone="page"
        level={1}
        title={y.label}
        tools={
          <a className={`${s.link} cl-back`} href={TAB_HREF.years}>
            {t('cr.back')}
          </a>
        }
      >
        <p className={s.row}>
          <Badge>{yearStatusLabel(t, y)}</Badge>
          <span className={s.muted}>{dates(y, locale)}</span>
        </p>
      </Segment>

      {canYears ? (
        <PageSection title={t('cr.edit')}>
          {y.status === 'planned' ? (
            <>
              <ActionForm
                action={props.updateYear.bind(null, y.id)}
                submitLabel={t('cr.save')}
                fields={[
                  {
                    name: 'label',
                    label: t('cr.years.label'),
                    type: 'text',
                    required: true,
                    maxLength: 60,
                    defaultValue: y.label,
                  },
                  {
                    name: 'startsOn',
                    label: t('cr.years.starts'),
                    type: 'date',
                    required: true,
                    defaultValue: y.startsOn,
                  },
                  {
                    name: 'endsOn',
                    label: t('cr.years.ends'),
                    type: 'date',
                    required: true,
                    defaultValue: y.endsOn,
                  },
                ]}
              />
              <ActionForm
                action={props.activateYear.bind(null, y.id)}
                submitLabel={t('cr.years.activate')}
                confirmText={t('cr.years.activate_confirm')}
                fields={[]}
              />
            </>
          ) : (
            <p className={s.muted}>{t('cr.years.edit_planned_only')}</p>
          )}
          <p className={s.hint}>{t('cr.years.archive_note')}</p>
        </PageSection>
      ) : null}

      {roster !== null ? (
        <PageSection title={t('cr.members.title')}>
          {!roster.ok ? (
            failed(t, roster.error)
          ) : roster.value.length === 0 ? (
            <EmptyState title={t('cr.members.empty')} />
          ) : (
            <ul className={s.list}>
              {roster.value.map((m) => (
                <li key={m.id} className={s.item}>
                  <div className={s.itemHead}>
                    <strong>{m.displayName}</strong>
                    <Badge>
                      {m.endedAt === null ? t('cr.members.current') : t('cr.members.former')}
                    </Badge>
                  </div>
                  {m.endedAt === null && y.status !== 'archived' ? (
                    <ActionForm
                      action={props.endMembership.bind(null, m.id)}
                      submitLabel={t('cr.members.end')}
                      confirmText={t('cr.members.end_confirm')}
                      destructive
                      compact
                      fields={[
                        {
                          name: 'reason',
                          label: t('cr.members.reason'),
                          type: 'text',
                          maxLength: 500,
                        },
                      ]}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {y.status !== 'archived' ? (
            candidates.length === 0 ? (
              <p className={s.muted}>{t('cr.members.no_candidates')}</p>
            ) : (
              <ActionForm
                action={props.addMembership.bind(null, y.id)}
                submitLabel={t('cr.members.add')}
                resetOnSuccess
                fields={[
                  {
                    name: 'userId',
                    label: t('cr.members.pick'),
                    type: 'select',
                    required: true,
                    options: candidates,
                  },
                ]}
              />
            )
          ) : null}
        </PageSection>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ subjects

async function SubjectsTab(props: {
  rt: ClassroomRuntime;
  ctx: AuthContext;
  years: Awaited<ReturnType<ClassroomRuntime['service']['listYears']>>;
  createSubject: Bound;
}) {
  const { t } = await getServerT();
  const { rt, ctx, years } = props;
  if (!years.ok) return failed(t, years.error);
  const active = years.value.find((y) => y.status === 'active');
  if (!active) return <EmptyState title={t('cr.overview.no_active_year')} />;
  const subjects = await rt.service.listSubjects(ctx, active.id);
  const canManage = ctx.permissions.has('subjects.manage');
  return (
    <>
      <PageSection title={`${t('cr.subjects.title')} · ${active.label}`}>
        {!subjects.ok ? (
          subjects.error.code === 'NOT_FOUND' ? (
            <PermissionDenied />
          ) : (
            failed(t, subjects.error)
          )
        ) : subjects.value.length === 0 ? (
          <EmptyState title={t('cr.subjects.empty')} />
        ) : (
          <ul className={s.list}>
            {subjects.value.map((sub) => (
              <li key={sub.id} className={s.item}>
                <div className={s.itemHead}>
                  <strong>
                    {sub.name}
                    {sub.code ? ` (${sub.code})` : ''}
                  </strong>
                  <Badge>
                    {sub.isActive ? t('cr.subjects.active') : t('cr.subjects.inactive')}
                  </Badge>
                </div>
                {sub.description ? <span className={s.muted}>{sub.description}</span> : null}
                {canManage || ctx.permissions.has('enrollments.manage') ? (
                  <a className={s.link} href={`${ROUTES.subjects}/${sub.id}`}>
                    {t('cr.subjects.manage')}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </PageSection>
      {canManage ? (
        <PageSection title={t('cr.subjects.create')}>
          <ActionForm
            action={props.createSubject.bind(null, active.id)}
            submitLabel={t('cr.subjects.create')}
            resetOnSuccess
            fields={[
              {
                name: 'name',
                label: t('cr.subjects.name'),
                type: 'text',
                required: true,
                maxLength: 120,
              },
              { name: 'code', label: t('cr.subjects.code'), type: 'text', maxLength: 30 },
              {
                name: 'description',
                label: t('cr.subjects.description'),
                type: 'textarea',
                maxLength: 2000,
              },
            ]}
          />
        </PageSection>
      ) : null}
    </>
  );
}

export async function SubjectDetailPage(props: {
  subjectId: string;
  updateSubject: Bound;
  setEnrollments: Bound;
  enrollAll: Bound;
}) {
  const { t } = await getServerT();
  const rt = await getClassroomRuntime();
  const here = `${ROUTES.subjects}/${props.subjectId}`;
  const ctx = await requireApproved(rt, here);
  const canSubjects = ctx.permissions.has('subjects.manage');
  const canEnroll = ctx.permissions.has('enrollments.manage');
  if (!canSubjects && !canEnroll) return <PermissionDenied />;

  const enrollments = canEnroll ? await rt.service.listEnrollments(ctx, props.subjectId) : null;
  // The subject row itself comes from the year listing the caller may see (keeps one read path, RLS-checked).
  const years = await rt.service.listYears(ctx);
  const active = years.ok ? years.value.find((y) => y.status === 'active') : undefined;
  const list = active ? await rt.service.listSubjects(ctx, active.id) : null;
  const subject = list?.ok ? list.value.find((x) => x.id === props.subjectId) : undefined;
  if (!subject) return <EmptyState title={t('code.NOT_FOUND')} />;

  const roster = canEnroll && active ? await rt.service.listMemberships(ctx, active.id) : null;
  const enrolled = new Set<UserId>(enrollments?.ok ? enrollments.value.map((e) => e.userId) : []);
  const members = roster?.ok ? roster.value.filter((m) => m.endedAt === null) : [];

  return (
    <div className="cl-page">
      <Segment
        tone="page"
        level={1}
        title={subject.name}
        tools={
          <a className={`${s.link} cl-back`} href={TAB_HREF.subjects}>
            {t('cr.back')}
          </a>
        }
      />
      {canSubjects ? (
        <PageSection title={t('cr.edit')}>
          <ActionForm
            action={props.updateSubject.bind(null, subject.id)}
            submitLabel={t('cr.save')}
            fields={[
              {
                name: 'name',
                label: t('cr.subjects.name'),
                type: 'text',
                required: true,
                maxLength: 120,
                defaultValue: subject.name,
              },
              {
                name: 'code',
                label: t('cr.subjects.code'),
                type: 'text',
                maxLength: 30,
                defaultValue: subject.code ?? '',
              },
              {
                name: 'description',
                label: t('cr.subjects.description'),
                type: 'textarea',
                maxLength: 2000,
                defaultValue: subject.description ?? '',
              },
              { name: 'isActiveSubmitted', label: '', type: 'hidden', defaultValue: '1' },
              {
                name: 'isActive',
                label: t('cr.subjects.is_active'),
                type: 'checkbox',
                defaultChecked: subject.isActive,
              },
            ]}
          />
        </PageSection>
      ) : null}
      {canEnroll ? (
        <PageSection title={t('cr.enrollments.title')}>
          {members.length === 0 ? (
            <EmptyState title={t('cr.enrollments.empty')} />
          ) : (
            <ActionForm
              action={props.setEnrollments.bind(null, subject.id)}
              submitLabel={t('cr.enrollments.save')}
              fields={[
                {
                  name: 'userIds',
                  label: t('cr.enrollments.title'),
                  type: 'checkboxgroup',
                  options: members.map((m) => ({
                    value: m.userId,
                    label: m.displayName,
                    checked: enrolled.has(m.userId),
                  })),
                },
              ]}
            />
          )}
          <ActionForm
            action={props.enrollAll.bind(null, subject.id)}
            submitLabel={t('cr.enrollments.all')}
            confirmText={t('cr.enrollments.all_confirm')}
            fields={[]}
          />
        </PageSection>
      ) : null}
    </div>
  );
}
