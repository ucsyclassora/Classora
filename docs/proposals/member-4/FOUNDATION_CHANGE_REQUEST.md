# Foundation change requests (Member 4)

No protected file was modified. Each item gives the exact path, the evidence and the smallest change.

## 1. Vitest cannot render any `.tsx` (blocks real component tests)

- Path: `vitest.config.ts`
- Evidence: with `tsconfig.json` `"jsx": "preserve"` and no `esbuild.jsx` setting, Vitest compiles JSX with the classic runtime; rendering
  `src/shared/ui/ThemeProvider.tsx` throws `ReferenceError: React is not defined`. There are no existing `.test.tsx` files in the Foundation.
- Smallest change: add `esbuild: { jsx: 'automatic' }` to the Vitest config.
- Workaround used: my `.tsx` files start with `/** @jsxRuntime automatic @jsxImportSource react */` and component tests replace `@/shared/ui`
  with a test double (`src/modules/*/testing/ui-double.ts`). **The real shared providers/states were therefore not exercised by my component tests.**

## 2. `tsc` and `next build` fail on two pre-existing errors

- Paths: `src/platform/supabase/server-client.ts:16`, `src/platform/supabase/update-session.ts:15`
- Evidence (identical before and after my changes): `TS7006: Parameter 'cookiesToSet' implicitly has an 'any' type.` `npm install` resolved a
  `@supabase/ssr` version whose `setAll` parameter is not contextually typed.
- Smallest change: annotate the parameter (e.g. `CookieOptionsWithName`/explicit `{ name: string; value: string; options: CookieOptions }[]`) or pin the package.
- Consequence: `next build` compiles all my pages ("Compiled successfully") and then stops at this type error, so a full production build could not be completed.

## 3. `next build` rewrites `tsconfig.json`

Running `next build` added `.next/types/**/*.ts` to `include`. I reverted it. Consider committing that include so the build is idempotent.

## 4. Pre-existing lint errors (not mine)

`npx eslint .` reports 18 errors in 10 Foundation files before my work (list in `HANDOFF_REPORT.md`). My paths lint clean.

## 5. Environment variable names

The Member 4 analysis used `GOOGLE_OAUTH_CLIENT_ID/SECRET`; the Foundation `env.ts` uses `GOOGLE_CLIENT_ID/SECRET`, `GOOGLE_TOKEN_ENCRYPTION_KEY`,
`GOOGLE_DRIVE_ROOT_FOLDER_ID`. The code follows the Foundation. A backup-destination folder variable (e.g. `GOOGLE_DRIVE_BACKUP_FOLDER_ID`) and optional
`FILES_MAX_UPLOAD_BYTES` / `FILES_USER_QUOTA_BYTES` are needed in `env.ts` + `.env.example` (placeholders only) — I did not add them.
