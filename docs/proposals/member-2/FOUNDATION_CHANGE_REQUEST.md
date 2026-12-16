# Member 2 — Foundation change requests (protected files were NOT edited)

## F-1 "Remember me" is lost on the first token refresh (security-relevant)

- **Files:** `src/platform/supabase/update-session.ts` (line 15–18 `setAll` writes `options` verbatim) and `src/platform/supabase/server-client.ts` (`setAll` likewise).
- **Evidence:** Member 2 sets session-only cookies at sign-in (no `Max-Age`/`Expires`) when "Remember me" is unticked (`identity/server.ts`, tested in `adapters/session-policy.test.ts`). The next refresh performed by middleware or by `createServerSupabaseClient` re-issues the Supabase cookies with the library's default persistent options, silently turning a shared-device session into a ~400-day cookie.
- **Smallest change:** when the request carries the cookie `classora-session-mode=session` (set by Member 2 at login), strip `maxAge` and `expires` from the options in both `setAll` implementations. A helper `applySessionPolicy(options, persistent)` already exists in `src/modules/identity/adapters/session-policy.ts` and can be moved to `src/platform/supabase/`.
- Until then: "Remember me off" is honoured only until the first refresh. Not verified in a browser.

## F-2 No process-wide `EventBus` / `RateLimiter` accessors

- **Evidence:** `platform/events` exports only `createInMemoryEventBus`; `platform/rate-limit` only `createInMemoryRateLimiter`.
- **Interim:** `identity/server.ts` keeps `globalThis.__classoraEventBus` / `__classoraIdentityRateLimiter`. Without a shared bus, `account.status_changed` has no subscribers in other modules; the in-memory limiter is per server instance (a documented platform limit).
- **Smallest change:** `getEventBus()` and `getRateLimiter()` in a platform server entry, then delete the `globalThis` fallbacks.

## F-3 Root page and navigation

- `src/app/page.tsx` still shows the Foundation placeholder ("Identity replaces this"). Needs a server redirect: signed-out → `/auth/login`, approved → `/classroom`, otherwise `/accounts/status`. Not edited (outside Member 2's route folders).
- Navigation items for `AppShell` and the authenticated layout are Member 1's (see INTEGRATION_NOTES).

## F-4 Shared i18n catalogs cannot be extended by modules

`MessageKey = keyof typeof en` in `shared/i18n/translate.ts`. Module catalogs (`identity/ui/messages.ts`, `classroom/ui/messages.ts`) wrap the shared translator instead. If Member 1 prefers one catalog, merge them in and delete the wrappers.

No other protected-file problem was found.
