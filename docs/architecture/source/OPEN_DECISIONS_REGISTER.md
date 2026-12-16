# OPEN_DECISIONS_REGISTER.md

> **DRAFT — REQUIRES PROJECT OWNER APPROVAL**
> Suggested paths — Drive: `Classora/02-Architecture/OPEN_DECISIONS_REGISTER.md` · Git: `docs/architecture/OPEN_DECISIONS_REGISTER.md`
> Version 0.1 · 2026-12-10

**How to read.** Every entry has: ID · question · options · recommended option · advantages/disadvantages · security/cost/operational impact · whether Owner approval is required. **Status of all entries: PENDING OWNER APPROVAL.** Recommendations are safe defaults, not decisions.

**Priority tags:** **B1** = must be decided before schema/migration approval and before Members 2–5 start · **B2** = must be decided before the named module reaches that feature · **N** = non-blocking, safe default applies until decided.

**Externally verified facts used below** (checked against vendor documentation during this review, December 2026; re-verify before relying on them for spending decisions): Vercel Hobby is restricted to non-commercial personal use and its cron jobs run at most once per day (Pro: per-minute); Supabase Free projects pause after about one week of low activity, have no automatic backups and backups are not downloadable on Free, Pro has 7-day daily backups; Supabase's default auth-email sending is heavily limited and custom SMTP is recommended for production (with a default limit of 30 new users/hour when using custom SMTP, configurable); standalone Google service accounts have no personal Drive storage (a 403 occurs saving to My Drive) — a Shared Drive (Workspace) or domain-wide delegation is needed for service-account storage; Drive API usage-based charges are announced to begin after daily allowances from 1 April 2027. Items I could **not** verify (marked *verify*): Google OAuth refresh-token lifetime for apps in "Testing" status, GitHub branch-protection availability on private repos by plan, Supabase Realtime private-channel/broadcast-from-database availability and current default grants, Supabase MFA availability on the chosen plan.

---
### Group A — Identity, ownership, access

**D-001 · Initial Owner bootstrap and Owner recovery · B1**
- *Question:* How is the single Owner created safely, and how is access recovered if the Owner loses the account?
- *Options:* **A** Operator-run one-time `ops.bootstrap_owner(user)` after the intended Owner registers and confirms email; runbook, not in Git; flag in `system_state` makes it non-repeatable. **B** Owner email allow-listed in an env var and auto-promoted at signup. **C** First registered user becomes Owner. **D** One-time setup token (hash stored in DB) consumed on a `/setup` page.
- *Recommended:* **A**, plus recovery = (1) normal Supabase password reset, (2) enroll MFA + recovery codes (D-008), (3) **break-glass runbook**: project infrastructure administrator verifies identity offline and updates the Owner's auth email/credentials via the Auth admin interface, recording a manual log entry; (4) voluntary Owner transfer (D-008).
- *Pros/cons:* A has no identity in code or env, no signup race, tiny attack surface; needs a documented manual step and a trusted operator. B leaks the Owner's identity into config and relies on email-squat protection. C is raceable/hijackable. D adds a public endpoint to defend.
- *Impact:* Security high (root of trust) · Cost none · Ops: one runbook + test; the break-glass actor is a trusted root by nature (database superuser/dashboard admin can always override app rules — stated residual risk).
- *Owner approval:* **Yes.**

**D-005 · Email confirmation, SMTP, registration abuse, account recovery · B2 (identity)**
- *Question:* How do we deliver confirmation/reset emails reliably and resist bot registration under open registration?
- *Options:* **A** Supabase default mailer only. **B** Custom SMTP provider + CAPTCHA (Cloudflare Turnstile or hCaptcha) + Supabase Auth rate limits + per-IP route limits. **C** B plus approval-queue throttling (cap pending accounts).
- *Recommended:* **B**, with email confirmation kept on (already enabled) and non-enumerating forgot-password responses.
- *Pros/cons:* B protects deliverability and the approval queue from spam; requires an email provider/domain (DNS records) and a CAPTCHA vendor account. A is not suitable for production.
- *Impact:* Security medium · Cost: SMTP/CAPTCHA free tiers likely sufficient *(verify volumes)* · Ops: DNS (SPF/DKIM), monitoring bounces.
- *Owner approval:* Yes (vendor/domain choice).

**D-006 · Who may appoint Admins? · B1**
- *Question:* The documents say the Owner appoints Senior Admins but do not say who promotes a member to Admin.
- *Options:* **A** Owner only. **B** Owner and all Senior Admins. **C** Owner, plus Senior Admins holding `roles.appoint_admin` (default on for Senior Admins).
- *Recommended:* **C** (equals B by default, but revocable).
- *Pros/cons:* Reduces Owner bottleneck without letting any Senior Admin touch Owner/Senior-Admin ranks; A is safest but slower.
- *Impact:* Security medium · Cost none · Ops low.
- *Owner approval:* **Yes.**

**D-007 · Definition of "bounded authority" for Admin permissions · B1**
- *Question:* What is the concrete permission catalog and the bound on delegating it?
- *Options:* **A** Catalog in `PERMISSION_MATRIX.md` §3; delegable subset; grantor must hold the key (no amplification); Admins can never delegate. **B** Fixed admin permission bundles only the Owner edits. **C** Subject-scoped admin permissions (per-subject grants).
- *Recommended:* **A** for v1; C as a later extension (adds a scope column to grants).
- *Pros/cons:* A is simple and testable; C gives finer control but multiplies RLS cases and tests.
- *Impact:* Security high (escalation surface) · Cost none · Ops low.
- *Owner approval:* **Yes.**

**D-008 · MFA for privileged roles and Owner transfer · B2 (identity)**
- *Question:* Should Owner/Senior Admins be required to use MFA, and may the Owner transfer ownership?
- *Options:* **A** Require TOTP MFA for Owner and Senior Admin (enforced in the authorization gate for admin actions), Owner-initiated transfer to an approved Senior Admin with re-auth. **B** MFA optional. **C** No transfer ever.
- *Recommended:* **A** *(verify MFA availability/plan)*.
- *Pros/cons:* Strongly reduces takeover risk of the root account; adds enrollment friction and a lockout recovery process (recovery codes + D-001 break-glass). C makes succession impossible without break-glass.
- *Impact:* Security high · Cost none expected · Ops: recovery-code handling.
- *Owner approval:* **Yes.**

**D-029 · Retention of rejected, suspended, disabled, and deleted accounts · B2 (identity)**
- *Question:* How long is data kept per status, and what does "delete my account" mean given shared history?
- *Options:* **A** Rejected: keep 90 days then purge profile/auth user; suspended/disabled: keep indefinitely; deletion request = anonymize (name → "Former member", remove avatar/email, keep grades/messages as history). **B** Keep everything indefinitely. **C** Hard delete on request.
- *Recommended:* **A**; hard delete only by explicit Owner-approved design.
- *Pros/cons:* A balances privacy and integrity of other students' history; B conflicts with privacy expectations; C breaks grades/chat history and archive consistency.
- *Impact:* Security/privacy medium · Cost none · Ops: purge job (not a year deletion) + runbook.
- *Owner approval:* **Yes** (privacy policy implication; see D-035).

**D-026 · Member directory visibility · B2**
- *Options:* **A** Approved members see display name + avatar of other approved members; email only for `accounts.view`. **B** Everyone sees email. **C** Opt-in visibility.
- *Recommended:* **A.** *Pros/cons:* minimizes exposure; slightly less convenient. *Impact:* privacy medium · none · none. *Owner approval:* Yes.

**D-037 · Abuse reporting and private-chat privacy · N (safe default = none)**
- *Question:* With no admin access to private chats (REQ-033), how are harassment reports handled?
- *Options:* **A** No path. **B** User-initiated "report" copies only the reported message(s) plus minimal context into an admin queue (the reporter consents by acting). **C** Owner-approved emergency access procedure with audit.
- *Recommended:* **B.** *Pros/cons:* respects confidentiality while allowing safety response; needs a small report table later. *Impact:* privacy/safety medium · none · moderation workload. *Owner approval:* Yes (product policy).

---
### Group B — Hosting, platform, operations

**D-011 · Hosting plan and environments · B2 (deployment)**
- *Options:* **A** Vercel Hobby. **B** Vercel Pro. **C** Another host/self-host.
- *Recommended:* Owner determines whether use is "commercial" under Vercel's terms; **B for production** (per-minute cron, production suitability), Hobby only for personal development/staging if eligible.
- *Pros/cons:* Hobby is free but non-commercial-only with daily cron (insufficient for reminders); Pro is paid; C adds ops burden.
- *Impact:* Cost recurring · Ops: separate dev/staging/prod projects · Security: secrets in provider store.
- *Owner approval:* **Yes** (spend + terms).

**D-004 · Background jobs and scheduler · B2 (communication, archive)**
- *Question:* What runs reminders, notification fan-out, cleanup, upload-session expiry, and backup orchestration?
- *Options:* **A** Vercel Cron → `/api/internal/jobs/run`. **B** Supabase `pg_cron` for in-database jobs (+ `pg_net` to trigger the app endpoint when Drive access is needed) *(verify availability/limits)*. **C** External scheduler (e.g., GitHub Actions schedule — coarse, best-effort). **D** Queue service.
- *Recommended:* **B for DB-internal work (cleanup, reminder → notification fan-out)** and **A (Pro) or B+pg_net for jobs that need Drive**; all jobs go through the idempotent `background_jobs` ledger (unique `dedupe_key`, `SKIP LOCKED`, retries with backoff, dead-letter + audit).
- *Pros/cons:* Keeps latency/precision independent of hosting tier; two moving parts. Long backups must be chunked to fit serverless time limits.
- *Impact:* Security: endpoint protected by `CRON_SECRET` · Cost low · Ops: monitoring of dead letters.
- *Owner approval:* Yes.

**D-012 · Rate-limit mechanism · B2**
- *Options:* **A** Postgres counters. **B** Managed Redis (e.g., Upstash). **C** Host WAF. **D** Supabase Auth limits only.
- *Recommended:* Supabase Auth limits + CAPTCHA for auth; **B** (or A if avoiding new vendors) for API routes. *Pros/cons:* B is fast and standard but a new vendor; A is vendor-free but adds DB load. *Impact:* security medium · low · low. *Owner approval:* Yes (vendor).

**D-009 · Backup destination and Supabase plan · B2 (archive)**
- *Question:* Where do database exports and Drive-file copies live, and on which Supabase plan?
- *Options:* **A** Supabase Pro daily backups + logical export stored in the same Drive. **B** Logical export (encrypted) to **independent** object storage + Drive files copied to a **second** Drive location/account; restore tested into a scratch Supabase project. **C** Same account only.
- *Recommended:* **B.** Note: on Supabase Free there are no automatic backups and none are downloadable, and projects can pause; a Free project cannot satisfy the backup requirement without our own exports.
- *Pros/cons:* B gives genuinely independent copies and a meaningful restore test; costs storage and a second project (Free allows two active projects *(verified)*). A/C do not protect against loss of the account itself.
- *Impact:* Security: encrypt exports, restrict access · Cost: storage + possible Pro · Ops: quarterly drill.
- *Owner approval:* **Yes.**

**D-010 · Deletion execution style · B2 (archive)**
- *Options:* **A** Single step after approval. **B** Two steps: tombstone (hidden, recoverable) for 7–14 days, then purge. 
- *Recommended:* **B.** *Pros/cons:* recovery window for mistakes; slower finality. *Impact:* data-loss risk reduced · none · one more job. *Owner approval:* Yes.

**D-033 · Retention definitions · B2 (archive)**
- *Options:* "2 months" = **A** two calendar months in UTC from `started_at`; **B** 60 days. If a later re-verification fails after the clock started: **hold** vs **ignore**. Audit retention: indefinite vs fixed years.
- *Recommended:* **A**, **hold** the clock on later failure (state `held`; Owner decides), audit retained indefinitely. *Pros/cons:* conservative against premature deletion. *Impact:* data-loss risk reduced · none · none. *Owner approval:* Yes.

**D-034 · Audit extras · N**
- *Options:* hash chain on/off; log reads of `admin_only` files; log audit-log views.
- *Recommended:* hash chain **on** (cheap), log `admin_only` reads **on**, audit views **off** initially. *Impact:* tamper evidence · minimal · periodic verification job. *Owner approval:* Yes.

**D-036 · Supabase configuration verification (exposure, defaults, Realtime, Auth) · B1 (spike S-1/S-2)**
- *Question:* What are the project's actual Data-API exposed schemas, default table/function privileges, Realtime authorization capability, and Auth settings (JWT expiry, refresh rotation, anonymous sign-ins, MFA)?
- *Options:* verify in a security spike before approving RLS design; adjust design if capabilities differ.
- *Recommended:* run spike S-1…S-4 using the Owner's Supabase dashboard (no keys shared). *Impact:* prevents building on wrong assumptions · none · half a day. *Owner approval:* Yes (spike scope).

**D-030 · GitHub access, branch protection, merge rights · B1**
- *Question:* Who gets which repo role; is `main` protected; who merges?
- *Options:* **A** Members 2–5 = Write, Member 1 = Admin; `main` protected via branch rules/rulesets: PR required, ≥ 1 review with Member 1 required by CODEOWNERS on `supabase/`, `src/platform/`, `src/shared/`, `docs/architecture/`; required checks; no force-push; squash merge by Member 1 only; secret scanning + push protection; Dependabot. **B** Convention only. **C** Move repo to a GitHub organization/team plan.
- *Recommended:* **A**; if branch protection is unavailable on the repo's current plan *(verify)*, choose C (plan upgrade) rather than B. Define who reviews Member 1's own PRs.
- *Pros/cons:* A enforces the rule that nobody commits to `main` directly; may need paid plan. *Impact:* Security high · possible cost · low. *Owner approval:* **Yes.**

**D-031 · Tooling and dependency versions · N**
- *Recommended:* pin Next.js, React, Zod, `@supabase/ssr`, ESLint boundaries tool, Vitest, Playwright to current stable after reviewing advisories; Node LTS; pnpm; automated dependency updates with review. *Owner approval:* Yes (stack-change rule REQ-004 applies only to replacing stack items).

**D-032 · Icon library, i18n library, Myanmar font · N**
- *Options:* icons: lucide-react / Phosphor / Heroicons; i18n: next-intl / custom; font: Noto Sans Myanmar (Unicode) vs other.
- *Recommended:* lucide-react, next-intl, Noto Sans Myanmar; **no Zawgyi support**. *Impact:* UX · none · none. *Owner approval:* Yes (one-time).

**D-035 · Minors, privacy law and policy documents · B2 (before launch)**
- *Question:* Are students minors; which jurisdiction/privacy rules apply; is parental consent needed; where may data be stored?
- *Recommended:* Owner obtains local legal guidance; provide Privacy Policy/Terms; data-subject request procedure aligned with D-029. This review does not give legal advice and does not know the jurisdiction. *Owner approval:* **Yes.**

---
### Group C — Files and Drive

**D-002 · Google Drive connection model · B2 (files)**
- *Options:* **A** Project-owned Google account, OAuth user consent, encrypted refresh token on the server (`drive.file`-style narrow scope if sufficient). **B** Service account + **Shared Drive** (requires Google Workspace). **C** Service account + domain-wide delegation (Workspace admin). **D** Service account writing into a personal My Drive (not viable: no storage, 403 *(verified)*).
- *Recommended:* **A** if the project owns a normal Google account; **B** if a Workspace exists. Confirm OAuth consent-screen publishing status, because refresh tokens of apps left in "Testing" may expire quickly *(verify)*. Store the token ciphertext in a server-only table with an app-level key (rotatable), or in the host's secret store.
- *Pros/cons:* A is simplest; token revocation/expiry needs monitoring; one account's storage quota is the capacity ceiling. B is cleaner for organizations but costs Workspace seats.
- *Impact:* Security high (token) · Cost: storage plan; Drive API paid tier announced for April 2027 beyond allowances (small class unlikely to reach) · Ops: token-health check job.
- *Owner approval:* **Yes** (which Google account; who administers).

**D-003 · Private-file delivery model · B2 (files)**
- *Options:* **A** Authenticated app route streams bytes from Drive with server credentials; **B** app-issued short-lived signed link (≤ 60 s) to the same route; **C** public/"anyone with link" Drive URLs (**rejected**); **D** copy into Supabase Storage with signed URLs.
- *Recommended:* **A** (+ **B** only if clients cannot send cookies, e.g. some mobile download paths). Always `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, forced download for non-image/PDF types, no inline SVG/HTML; range requests supported; re-authorize on every request (immediate revocation).
- *Pros/cons:* Drive URLs never leave the server; every download consumes host bandwidth/time (check hosting limits for streaming and function duration) and is bounded by serverless time limits for very large files.
- *Impact:* Security high · Cost: egress bandwidth · Ops: monitor Drive quota/rate errors.
- *Owner approval:* Yes.

**C-02 resolution request (browser-visible upload URI)** — Member 4's prompt says to protect upload session URIs server-side, but direct browser upload requires giving the browser the resumable session URL. **Recommended reading:** the URL is a short-lived bearer capability issued only to the authenticated uploader over TLS, never logged, stored encrypted server-side for verification/cleanup, and invalidated on completion/cancel/expiry. *Owner approval:* **Yes** (please confirm this interpretation).

**D-013 · Upload limits and malware handling · B2 (files)**
- *Options:* allow-list of MIME types/extensions (documents, images, audio, video, ZIP); per-file size cap (proposal 100 MB — Owner to set), per-user quota; magic-byte sniff on verification; malware scanning: **A** none beyond Drive's own protections, **B** third-party scan API (uploads leave your control), **C** self-hosted scanner worker.
- *Recommended:* allow-list + sniff + `quarantined` state; **A** in v1 with explicit risk acceptance; serve non-image files as attachments only. *Impact:* security medium · low · low. *Owner approval:* Yes.

**D-018 · File versioning · B1 (schema)**
- *Options:* **A** New upload to an existing file = new version, old versions kept until year deletion; **B** overwrite; **C** versions only for library files. Submissions are never file-versioned (they use immutable `submission_versions`).
- *Recommended:* **A** for library/lesson resources. *Pros/cons:* history and rollback at the cost of storage. *Impact:* integrity · storage · low. *Owner approval:* Yes.

**D-019 · Folder permission inheritance · B1 (schema)**
- *Options:* **A** Shares on a folder apply to descendants with `inherit_permissions=true`; a `private` file is never reachable through a folder share (owner must share it explicitly); **B** no inheritance; **C** full inheritance including private files.
- *Recommended:* **A.** *Pros/cons:* convenient yet safe by default; slightly more complex policy. *Impact:* private-data leakage risk reduced · none · none. *Owner approval:* Yes.

---
### Group D — Classroom, learning, communication, notifications

**D-020 · Are subjects per academic year or global? · B1 (schema)**
- *Options:* **A** Per year (`subjects.academic_year_id`); next year copies subjects. **B** Global catalog + per-year offering table.
- *Recommended:* **A.** *Pros/cons:* simplest, strongest same-year integrity via composite FKs; subject identity across years only via optional `code`. *Impact:* none/none/low. *Owner approval:* **Yes.**

**D-021 · Subject enrollment · B1 (schema)**
- *Options:* **A** Explicit `subject_enrollments` (with "enroll all year members" bulk action); **B** every member belongs to every subject.
- *Recommended:* **A** (subject chat membership and subject-limited content need it). *Pros/cons:* flexibility vs. extra admin work. *Impact:* access scope · none · admin effort. *Owner approval:* **Yes.**

**D-022 · Private conversation scope · B1 (schema)**
- *Options:* **A** One private conversation per pair **per academic year**. **B** One persistent conversation across years.
- *Recommended:* **A** (consistent with archive/read-only/retention per year). *Pros/cons:* history splits by year; B complicates archive and deletion. *Impact:* privacy/archive consistency · none · none. *Owner approval:* **Yes.**

**D-014 · Submission deadlines, late work, resubmission · B1 (schema)**
- *Options:* **A** Block after due date. **B** Allow, flag `is_late`. **C** Per-student extensions.
- *Recommended:* **B** via assignment `late_policy`; resubmission allowed while assignment is open; after a grade is *released*, a new version requires the assignment to be reopened; per-student extensions deferred. *Impact:* integrity · none · none. *Owner approval:* **Yes.**

**D-015 · Grade cardinality, revisions, visibility, grader · B1 (schema)**
- *Options:* **A** One grade per submission **version** with append-only revisions; release flag; **B** one grade per submission pointing at a version.
- *Recommended:* **A**; the "effective grade" is the grade on the latest graded version [Owner to confirm rule]; students see grades only after release; graders are holders of `grades.manage` (since there is no teacher role). *Pros/cons:* complete history vs. need to define "effective grade". *Impact:* integrity/privacy · none · none. *Owner approval:* **Yes.**

**D-016 · Notes sharing · B1 (schema)**
- *Options:* **A** Single owner; `private`/`shared` (read-only to named users)/`class` (read-only to year members); edit-sharing deferred; revoke on visibility change. **B** Co-editing.
- *Recommended:* **A.** *Impact:* privacy preserved (no admin clause) · none · none. *Owner approval:* Yes.

**D-017 · Message edit/delete policy · B1 (schema)**
- *Options:* **A** None. **B** Sender may edit for 15 minutes (revisions kept server-only) and soft-delete anytime (tombstone); moderators may delete in class/subject chats only. **C** Unlimited edit.
- *Recommended:* **B.** *Pros/cons:* user-friendly with accountability; revisions store sensitive text → server-only, no admin read of private chats. *Impact:* privacy · none · none. *Owner approval:* **Yes.**

**D-023 · "Close" vs "archive", and who archives · B1 (schema)**
- *Options:* **A** One transition `active → archived` that freezes everything (Owner-only). **B** Two phases (closed-but-limited, then archived). **C** Senior Admin may archive.
- *Recommended:* **A**; Senior Admins may *operate* backup/verification (`archive.operate`) but not archive or approve deletion. *Impact:* data integrity · none · none. *Owner approval:* **Yes.**

**D-028 · Membership changes mid-year and archive access · B1 (schema)**
- *Options:* **A** Users who left/were removed keep read access to their **own** content from that year; no access to class content created after they left; admins see archive **metadata** only. **B** Strictly while a member. **C** Admins may read class-visible archive content.
- *Recommended:* **A** (see `RLS_POLICY_DESIGN.md` §4). *Open sub-question:* should accounts *removed for misconduct* lose historical access? Owner to decide. *Impact:* privacy · none · none. *Owner approval:* **Yes.**

**D-024 · Notification channels and preferences · B2 (notifications)**
- *Options:* **A** In-app only (v1). **B** + email. **C** + web push.
- *Recommended:* **A**; per-user category preferences stored but only `in_app` active; privacy rule: no private content in any notification; purge read notifications after ~90 days. *Pros/cons:* simplest and privacy-safe; users must open the app. Email needs SMTP quota/consent; push needs service worker and privacy on lock screens. *Impact:* privacy · none/low · low. *Owner approval:* Yes.

**D-025 · Time zone policy · B1 (schema)**
- *Options:* **A** Store UTC; display in the classroom time zone (proposal `Asia/Yangon`, UTC+06:30, no DST) for everyone. **B** Per-user time zone. 
- *Recommended:* **A** now, per-user override later. *Impact:* correctness of due dates/reminders · none · none. *Owner approval:* **Yes** (confirm the zone).

**D-027 · Event recurrence · N** — **A** none in v1 (recommended); **B** RRULE. Impact: complexity/tests. Owner approval: Yes (scope).
