# Member 2 — security notes

**Authority.** Role, status and permissions come only from the server-resolved `AuthContext` (database-resolved per request). No client field is ever an authority input; controllers pick form fields by name, services use `.strict()` schemas (unknown keys → 422).

**Registration.** Request carries no role/status (`RegisterRequest` is strict); the gateway sends only `display_name` as metadata; the DB trigger fixes `member/pending`. Already-registered addresses get the same success reply (non-enumerating). Rate limited by client address (5/h). _Gap:_ no CAPTCHA widget is rendered (the optional `captchaToken` field is supported end-to-end but the UI does not collect one).

**Sign-in.** Generic error for unknown e-mail and wrong password; `email_not_confirmed` is passed through as a distinct message; this is believed to be returned by Supabase only after a correct password (not verified against a live project). Rate limited (10/min per address+e-mail). Disabled accounts are signed out immediately. `?next=` accepts only same-origin absolute paths and only for approved accounts. Remember-me: session cookie unless ticked — see FOUNDATION_CHANGE_REQUEST F-1 (limit after first refresh). Tokens stay in httpOnly Supabase SSR cookies; nothing in localStorage.

**Password reset / resend.** Same reply whether or not the address exists; rate limited; the audit record contains no e-mail address. The reset page requires the recovery session created by `/auth/callback`.

**Privilege escalation.** Self-actions refused; Owner protected; strict rank rule; Senior Admins cannot create Senior Admins; delegated permissions are bounded (only delegable keys, only keys the grantor holds, Admins only, never owner-only keys). App denials are audited (`authz.denied.*`) and never reach the database. 47 rule tests + service tests cover these.

**Existence oracle.** Callers without `accounts.view` get `NOT_FOUND` for account lookups and mutations.

**Ownership transfer.** Owner only + re-authentication within 10 minutes (from the verified session `amr` claim) + typed phrase + target must be an approved Senior Admin; the database re-checks.

**Data exposure.** Directory returns id/name/avatar only; admin lists show no e-mail address; database error text is never returned (mapped to stable keys); audit metadata for subjects stores names/codes only.

**Injection.** All queries use the PostgREST builder; the only interpolated filter (keyset cursor) is validated to a strict timestamp+uuid shape; `ilike` terms are LIKE-escaped. Tested.

**Archive rule.** Subject/enrollment writes require the _active_ year in the app (and RLS); archived years are read-only; memberships can change in non-archived years.

**Not tested / not verified:** anything against a live Supabase (RLS, grants, triggers, `ops.*` behaviour), CSRF behaviour of Server Actions in a running Next server, cookie attributes in a real browser.
