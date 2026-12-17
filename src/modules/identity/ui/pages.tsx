import { redirect } from 'next/navigation';
import { permissionLabel } from './permissionLabels';
import {
  ACCOUNT_STATUSES,
  type AccountStatus,
  type AppError,
  type AuthContext,
  type Result,
  type Role,
  type UserId,
} from '@/shared/contracts';
import { formatInstant } from '@/shared/i18n';
import {
  BrandLogo,
  ClearNotepadOnSubmit,
  EmptyState,
  ErrorState,
  PermissionDenied,
} from '@/shared/ui';
import type { FormAction } from '../action-result';
import { evaluateRoleChange, evaluateStatusChange } from '../domain/account-rules';
import { ROUTES } from '../domain/routes';
import { AccountListQuery } from '../domain/schemas';
import type { AccountRecord } from '../domain/types';
import type { IdentityRuntime } from '../runtime-types';
import { getIdentityRuntime } from '../server';
import { ActionForm } from './ActionForm';
import { ApprovalWatcher } from './ApprovalWatcher';
import { errorMessageKey, type IdentityKey, type IdentityTranslator } from './messages';
import { getServerT } from './server-locale';
import { AuthCard, Badge, PageSection, identityStyles as s } from './ui';

type Search = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined): string | undefined =>
  Array.isArray(v) ? v[0] : v;

/** Where an unauthenticated visitor is sent; `next` is re-validated on login. */
const loginUrl = (next: string): string => `${ROUTES.login}?next=${encodeURIComponent(next)}`;

async function requireSignedIn(rt: IdentityRuntime, here: string): Promise<AuthContext> {
  const ctx = await rt.onboardingContext();
  if (ctx.ok) return ctx.value;
  redirect(loginUrl(here));
}

const unwrap = <T,>(r: Result<T, AppError>): { value: T } | { error: AppError } =>
  r.ok ? { value: r.value } : { error: r.error };

// ----------------------------------------------------------------------------------------------- public auth pages

export async function LoginPage(props: { login: FormAction; searchParams: Search }) {
  const { t } = await getServerT();
  const notice = first(props.searchParams.notice);
  return (
    <AuthCard title={t('auth.login.title')}>
      {notice === 'reset' ? (
        <p role="status" className={s.success}>
          {t('auth.reset.done')}
        </p>
      ) : null}
      {notice === 'link_invalid' ? (
        <p role="alert" className={s.error}>
          {t('auth.link_invalid')}
        </p>
      ) : null}
      <ActionForm
        action={props.login}
        submitLabel={t('auth.login.submit')}
        fields={[
          {
            name: 'email',
            label: t('auth.email'),
            type: 'email',
            required: true,
            autoComplete: 'email',
            maxLength: 254,
          },
          {
            name: 'password',
            label: t('auth.password'),
            type: 'password',
            required: true,
            autoComplete: 'current-password',
            maxLength: 128,
          },
          { name: 'rememberMe', label: t('auth.login.remember'), type: 'checkbox' },
        ]}
      />
      <div className={s.authLinks}>
        <a className={s.authLink} href={ROUTES.forgotPassword}>
          {t('auth.login.forgot')}
        </a>
        <a className={s.authLink} href={ROUTES.register}>
          {t('auth.login.create')}
        </a>
      </div>
    </AuthCard>
  );
}

export async function RegisterPage(props: { register: FormAction }) {
  const { t } = await getServerT();
  return (
    <AuthCard title={t('auth.register.title')}>
      <p className={s.muted}>{t('auth.register.note')}</p>
      <ActionForm
        action={props.register}
        submitLabel={t('auth.register.submit')}
        fields={[
          {
            name: 'displayName',
            label: t('auth.display_name'),
            type: 'text',
            required: true,
            autoComplete: 'name',
            maxLength: 80,
          },
          {
            name: 'email',
            label: t('auth.email'),
            type: 'email',
            required: true,
            autoComplete: 'email',
            maxLength: 254,
          },
          {
            name: 'password',
            label: t('auth.password'),
            type: 'password',
            required: true,
            autoComplete: 'new-password',
            minLength: 10,
            maxLength: 128,
            hint: t('auth.password_hint'),
          },
        ]}
      />
      <a className={s.authLink} href={ROUTES.login}>
        {t('auth.register.have_account')}
      </a>
    </AuthCard>
  );
}

export async function CheckEmailPage(props: { resend: FormAction }) {
  const { t } = await getServerT();
  return (
    <AuthCard title={t('auth.check_email.title')}>
      <p>{t('auth.check_email.body')}</p>
      <ActionForm
        action={props.resend}
        submitLabel={t('auth.check_email.resend')}
        fields={[
          {
            name: 'email',
            label: t('auth.email'),
            type: 'email',
            required: true,
            autoComplete: 'email',
            maxLength: 254,
          },
        ]}
      />
      <a className={s.authLink} href={ROUTES.login}>
        {t('auth.back_to_login')}
      </a>
    </AuthCard>
  );
}

export async function ForgotPasswordPage(props: { forgot: FormAction }) {
  const { t } = await getServerT();
  return (
    <AuthCard title={t('auth.forgot.title')}>
      <p className={s.muted}>{t('auth.forgot.body')}</p>
      <ActionForm
        action={props.forgot}
        submitLabel={t('auth.forgot.submit')}
        fields={[
          {
            name: 'email',
            label: t('auth.email'),
            type: 'email',
            required: true,
            autoComplete: 'email',
            maxLength: 254,
          },
        ]}
      />
      <a className={s.authLink} href={ROUTES.login}>
        {t('auth.back_to_login')}
      </a>
    </AuthCard>
  );
}

export async function ResetPasswordPage(props: { reset: FormAction }) {
  const { t } = await getServerT();
  const rt = await getIdentityRuntime();
  const session = await rt.onboardingContext();
  // The reset link signs the user in through /auth/callback; without that session the link was invalid or expired.
  if (!session.ok) {
    return (
      <AuthCard title={t('auth.reset.title')}>
        <p role="alert" className={s.error}>
          {t('auth.link_invalid')}
        </p>
        <a className={s.authLink} href={ROUTES.forgotPassword}>
          {t('auth.forgot.submit')}
        </a>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={t('auth.reset.title')}>
      <ActionForm
        action={props.reset}
        submitLabel={t('auth.reset.submit')}
        fields={[
          {
            name: 'password',
            label: t('auth.password'),
            type: 'password',
            required: true,
            autoComplete: 'new-password',
            minLength: 10,
            maxLength: 128,
            hint: t('auth.password_hint'),
          },
        ]}
      />
    </AuthCard>
  );
}

// ------------------------------------------------------------------------------------------- own account pages

function ProfileForm(props: {
  account: { displayName: string; preferredLocale: string; themePreference: string };
  pending: boolean;
  update: FormAction;
  t: IdentityTranslator;
}) {
  const { t, account } = props;
  return (
    <ActionForm
      action={props.update}
      submitLabel={t('me.save')}
      fields={[
        {
          name: 'displayName',
          label: t('me.display_name'),
          type: 'text',
          required: true,
          maxLength: 80,
          defaultValue: account.displayName,
        },
        ...(props.pending
          ? []
          : ([
              {
                name: 'preferredLocale',
                label: t('me.language'),
                type: 'select',
                defaultValue: account.preferredLocale,
                options: [
                  { value: 'en', label: t('locale.en') },
                  { value: 'my', label: t('locale.my') },
                ],
              },
              {
                name: 'themePreference',
                label: t('me.theme'),
                type: 'select',
                defaultValue: account.themePreference,
                options: [
                  { value: 'system', label: t('theme.system') },
                  { value: 'light', label: t('theme.light') },
                  { value: 'dark', label: t('theme.dark') },
                ],
              },
            ] as const)),
      ]}
      footer={
        props.pending ? <span className={s.hint}>{t('me.pending_edit_note')}</span> : undefined
      }
    />
  );
}
/** Onboarding page for pending / rejected / suspended accounts. Approved users are sent to the home page. */
export async function AccountStatusPage(props: { updateProfile: FormAction; logout: FormAction }) {
  const { t, locale } = await getServerT();
  const rt = await getIdentityRuntime();
  const ctx = await requireSignedIn(rt, ROUTES.accountStatus);
  if (ctx.accountStatus === 'approved') redirect('/');
  const me = await rt.service.getMe(ctx);
  if (!me.ok) return <ErrorState message={t(errorMessageKey(me.error))} />;
  const key =
    ctx.accountStatus === 'rejected'
      ? 'rejected'
      : ctx.accountStatus === 'suspended'
        ? 'suspended'
        : 'pending';
  return (
    <main id="main-content" className={s.authWrap} tabIndex={-1}>
      <section className={`${s.card} ${s.authCard}`} aria-labelledby="status-title">
        <BrandLogo variant="hero" />
        <h1 id="status-title">{t(`onboarding.${key}.title`)}</h1>
        <p>{t(`onboarding.${key}.body`)}</p>
        <p>
          <Badge>{t(`status.${ctx.accountStatus}`)}</Badge>
        </p>
        {key === 'pending' ? <ApprovalWatcher /> : null}
        {key === 'pending' ? (
          <PageSection title={t('me.title')}>
            <ProfileForm account={me.value.profile} pending update={props.updateProfile} t={t} />
          </PageSection>
        ) : null}
        <p className={s.hint}>
          {formatInstant(me.value.profile.createdAt, locale, { timeStyle: 'short' })}
        </p>
        <ClearNotepadOnSubmit>
          <ActionForm action={props.logout} submitLabel={t('me.logout')} fields={[]} />
        </ClearNotepadOnSubmit>
      </section>
    </main>
  );
}

export async function MyAccountPage(props: {
  updateProfile: FormAction;
  logout: FormAction;
  logoutAll: FormAction;
}) {
  const { t, locale } = await getServerT();
  const rt = await getIdentityRuntime();
  const ctx = await requireSignedIn(rt, ROUTES.myAccount);
  const me = await rt.service.getMe(ctx);
  if (!me.ok) return <ErrorState message={t(errorMessageKey(me.error))} />;
  const { profile, permissions } = me.value;
  return (
    <div className={s.page}>
      <h1>{t('me.title')}</h1>
      <PageSection title={t('me.display_name')}>
        <p className={s.row}>
          <Badge>{t(`role.${profile.role}`)}</Badge>
          <Badge>{t(`status.${profile.accountStatus}`)}</Badge>
          <span className={s.muted}>
            {formatInstant(profile.createdAt, locale, { timeStyle: 'short' })}
          </span>
        </p>
        <ProfileForm
          account={profile}
          pending={profile.accountStatus === 'pending'}
          update={props.updateProfile}
          t={t}
        />
      </PageSection>
      <PageSection title={t('me.permissions')}>
        {permissions.length === 0 ? (
          <p className={s.muted}>{t('me.permissions_none')}</p>
        ) : (
          <details className={s.disclosure}>
            <summary>
              <span>{`${t('me.permissions_show')} (${permissions.length})`}</span>
            </summary>
            <ul className={s.row} aria-label={t('me.permissions')}>
              {permissions.map((p) => (
                <li key={p} style={{ listStyle: 'none' }}>
                  <Badge>{permissionLabel(p, locale)}</Badge>
                </li>
              ))}
            </ul>
          </details>
        )}
      </PageSection>
      <PageSection title={t('me.sessions')}>
        <ClearNotepadOnSubmit>
          <div className={s.row}>
            <ActionForm action={props.logout} submitLabel={t('me.logout')} fields={[]} />
            <ActionForm
              action={props.logoutAll}
              submitLabel={t('me.logout_all')}
              confirmText={t('me.logout_all')}
              fields={[]}
            />
          </div>
        </ClearNotepadOnSubmit>
      </PageSection>
    </div>
  );
}

// --------------------------------------------------------------------------------------- administration pages

const STATUS_ACTION_KEYS: Record<string, IdentityKey> = {
  'pending>approved': 'admin.account.approve',
  'pending>rejected': 'admin.account.reject',
  'approved>suspended': 'admin.account.suspend',
  'suspended>approved': 'admin.account.reactivate',
  'approved>disabled': 'admin.account.disable',
  'suspended>disabled': 'admin.account.disable',
  'disabled>approved': 'admin.account.enable',
};
const CONFIRM_KEYS: Partial<Record<AccountStatus, IdentityKey>> = {
  suspended: 'admin.account.confirm_suspend',
  disabled: 'admin.account.confirm_disable',
  rejected: 'admin.account.confirm_reject',
};

export async function AdminAccountsPage(props: { searchParams: Search }) {
  const { t, locale } = await getServerT();
  const rt = await getIdentityRuntime();
  const ctx = await requireSignedIn(rt, ROUTES.adminAccounts);
  if (ctx.accountStatus !== 'approved' || !ctx.permissions.has('accounts.view'))
    return <PermissionDenied />;

  const q = {
    status: first(props.searchParams.status) || undefined,
    role: first(props.searchParams.role) || undefined,
    q: first(props.searchParams.q) || undefined,
    cursor: first(props.searchParams.cursor) || undefined,
  };
  const parsed = AccountListQuery.safeParse(
    Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined)),
  );
  const list = parsed.success ? await rt.service.listAccounts(ctx, parsed.data) : null;

  const nextHref = (cursor: string): string => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && k !== 'cursor') u.set(k, v);
    u.set('cursor', cursor);
    return `${ROUTES.adminAccounts}?${u.toString()}`;
  };

  return (
    <div className={s.page}>
      <h1>{t('admin.accounts.title')}</h1>
      <form method="get" className={s.filters} role="search">
        <div className={s.field}>
          <label className={s.label} htmlFor="f-q">
            {t('admin.accounts.search')}
          </label>
          <input id="f-q" name="q" className={s.input} defaultValue={q.q ?? ''} maxLength={80} />
        </div>
        <div className={s.field}>
          <label className={s.label} htmlFor="f-status">
            {t('admin.accounts.filter_status')}
          </label>
          <select id="f-status" name="status" className={s.select} defaultValue={q.status ?? ''}>
            <option value="">{t('admin.accounts.all')}</option>
            {ACCOUNT_STATUSES.map((x) => (
              <option key={x} value={x}>
                {t(`status.${x}`)}
              </option>
            ))}
          </select>
        </div>
        <div className={s.field}>
          <label className={s.label} htmlFor="f-role">
            {t('admin.accounts.filter_role')}
          </label>
          <select id="f-role" name="role" className={s.select} defaultValue={q.role ?? ''}>
            <option value="">{t('admin.accounts.all')}</option>
            {(['owner', 'senior_admin', 'admin', 'member'] as const).map((x) => (
              <option key={x} value={x}>
                {t(`role.${x}`)}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="cl-btn">
          {t('admin.accounts.apply')}
        </button>
      </form>

      {list === null ? (
        <ErrorState message={t('code.VALIDATION_FAILED')} />
      ) : !list.ok ? (
        <ErrorState message={t(errorMessageKey(list.error))} />
      ) : list.value.items.length === 0 ? (
        <EmptyState title={t('admin.accounts.empty')} />
      ) : (
        <>
          <ul className={s.list} aria-label={t('admin.accounts.title')}>
            {list.value.items.map((a) => (
              <li key={a.id} className={s.item}>
                <div className={s.itemHead}>
                  <strong>{a.displayName}</strong>
                  <span className={s.row}>
                    <Badge>{t(`role.${a.role}`)}</Badge>
                    <Badge>{t(`status.${a.accountStatus}`)}</Badge>
                  </span>
                </div>
                <span className={s.hint}>
                  {t('admin.accounts.col_joined')}:{' '}
                  {formatInstant(a.createdAt, locale, { timeStyle: 'short' })}
                </span>
                <a className={s.link} href={`${ROUTES.adminAccounts}/${a.id}`}>
                  {t('admin.accounts.open')}
                </a>
              </li>
            ))}
          </ul>
          {list.value.nextCursor !== null ? (
            <a className="cl-btn cl-btn--ghost" href={nextHref(list.value.nextCursor)}>
              {t('admin.accounts.more')}
            </a>
          ) : null}
        </>
      )}
    </div>
  );
}

export async function AdminAccountDetailPage(props: {
  userId: string;
  setStatus: (userId: string, form: FormData) => ReturnType<FormAction>;
  changeRole: (userId: string, form: FormData) => ReturnType<FormAction>;
  setPermission: (adminId: string, form: FormData) => ReturnType<FormAction>;
}) {
  const { t, locale } = await getServerT();
  const rt = await getIdentityRuntime();
  const here = `${ROUTES.adminAccounts}/${props.userId}`;
  const ctx = await requireSignedIn(rt, here);
  if (ctx.accountStatus !== 'approved') return <PermissionDenied />;
  const found = unwrap(await rt.service.getAccount(ctx, props.userId as UserId));
  if ('error' in found) {
    return found.error.code === 'FORBIDDEN' ? (
      <PermissionDenied />
    ) : (
      <ErrorState message={t(errorMessageKey(found.error))} />
    );
  }
  const account: AccountRecord = found.value;
  const target = { id: account.id, role: account.role, accountStatus: account.accountStatus };

  // UX only: the services and the database re-check every one of these.
  const statusActions = ACCOUNT_STATUSES.filter(
    (to) => to !== account.accountStatus && evaluateStatusChange(ctx, target, to).allowed,
  );
  const roleOptions = (['member', 'admin', 'senior_admin'] as const).filter(
    (r): r is Exclude<Role, 'owner'> =>
      r !== account.role && evaluateRoleChange(ctx, target, r).allowed,
  );
  const perms =
    ctx.permissions.has('admins.manage_permissions') && account.role === 'admin'
      ? unwrap(await rt.service.getAdminPermissions(ctx, account.id))
      : null;

  return (
    <div className={s.page}>
      <a className={`${s.link} cl-back`} href={ROUTES.adminAccounts}>
        {t('admin.account.back')}
      </a>
      <h1>{account.displayName}</h1>
      <p className={s.row}>
        <Badge>{t(`role.${account.role}`)}</Badge>
        <Badge>{t(`status.${account.accountStatus}`)}</Badge>
        <span className={s.muted}>
          {formatInstant(account.createdAt, locale, { timeStyle: 'short' })}
        </span>
      </p>
      {account.statusReason ? (
        <p className={s.muted}>
          {t('onboarding.reason')}: {account.statusReason}
        </p>
      ) : null}

      <PageSection title={t('admin.account.title')}>
        {statusActions.length === 0 ? (
          <p className={s.muted}>{t('admin.account.no_actions')}</p>
        ) : (
          statusActions.map((to) => (
            <ActionForm
              key={to}
              action={props.setStatus.bind(null, account.id)}
              submitLabel={t(
                STATUS_ACTION_KEYS[`${account.accountStatus}>${to}`] ?? 'admin.account.approve',
              )}
              destructive={to === 'suspended' || to === 'disabled' || to === 'rejected'}
              {...(CONFIRM_KEYS[to] ? { confirmText: t(CONFIRM_KEYS[to]) } : {})}
              fields={[
                { name: 'to', label: '', type: 'hidden', defaultValue: to },
                {
                  name: 'reason',
                  label: t('admin.account.reason'),
                  type: 'textarea',
                  maxLength: 500,
                },
              ]}
            />
          ))
        )}
      </PageSection>

      {roleOptions.length > 0 ? (
        <PageSection title={t('admin.account.role_title')}>
          <ActionForm
            action={props.changeRole.bind(null, account.id)}
            submitLabel={t('admin.account.role_submit')}
            fields={[
              {
                name: 'to',
                label: t('admin.account.role_to'),
                type: 'select',
                required: true,
                options: roleOptions.map((r) => ({ value: r, label: t(`role.${r}`) })),
              },
            ]}
          />
        </PageSection>
      ) : null}

      {perms !== null ? (
        <PageSection title={t('admin.account.permissions_title')}>
          <p className={s.muted}>{t('admin.account.permissions_note')}</p>
          {'error' in perms ? (
            <ErrorState message={t(errorMessageKey(perms.error))} />
          ) : (
            <ul className={s.list}>
              {perms.value.permissions.map((p) => (
                <li key={p.key} className={s.item}>
                  <div className={s.itemHead}>
                    <strong>{permissionLabel(p.key, locale)}</strong>
                    <Badge>
                      {p.granted ? t('admin.account.granted') : t('admin.account.not_granted')}
                    </Badge>
                  </div>
                  <span className={s.hint}>{p.description}</span>
                  {p.grantableByCaller || p.granted ? (
                    <ActionForm
                      action={props.setPermission.bind(null, account.id)}
                      submitLabel={p.granted ? t('admin.account.revoke') : t('admin.account.grant')}
                      compact
                      fields={[
                        { name: 'permission', label: '', type: 'hidden', defaultValue: p.key },
                        {
                          name: 'granted',
                          label: '',
                          type: 'hidden',
                          defaultValue: p.granted ? 'false' : 'true',
                        },
                      ]}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </PageSection>
      ) : null}
    </div>
  );
}

export async function OwnershipPage(props: { transfer: FormAction }) {
  const { t } = await getServerT();
  const rt = await getIdentityRuntime();
  const ctx = await requireSignedIn(rt, ROUTES.adminOwnership);
  if (ctx.accountStatus !== 'approved' || ctx.role !== 'owner') return <PermissionDenied />;
  const candidates = await rt.service.listAccounts(ctx, {
    role: 'senior_admin',
    status: 'approved',
    limit: 100,
  });
  return (
    <div className={s.page}>
      <h1>{t('ownership.title')}</h1>
      <p className={s.muted}>{t('ownership.warning')}</p>
      {!candidates.ok ? (
        <ErrorState message={t(errorMessageKey(candidates.error))} />
      ) : candidates.value.items.length === 0 ? (
        <EmptyState title={t('ownership.no_candidates')} />
      ) : (
        <ActionForm
          action={props.transfer}
          submitLabel={t('ownership.submit')}
          destructive
          confirmText={t('ownership.title')}
          fields={[
            {
              name: 'newOwnerId',
              label: t('ownership.new_owner'),
              type: 'select',
              required: true,
              options: candidates.value.items.map((a) => ({ value: a.id, label: a.displayName })),
            },
            {
              name: 'confirmation',
              label: t('ownership.confirmation'),
              type: 'text',
              required: true,
              autoComplete: 'off',
            },
          ]}
        />
      )}
    </div>
  );
}
