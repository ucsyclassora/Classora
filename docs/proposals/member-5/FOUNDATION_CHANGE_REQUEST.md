# Foundation change request (nothing was changed)

## 1. Vitest and `.tsx` with `"jsx": "preserve"` (UNVERIFIED)

`tsconfig.json` uses `jsx: preserve` and `vitest.config.ts` has no React plugin. Vitest/Vite may then refuse to
transform `.tsx` files that tests import. I could not install Vitest, so this is **untested**. All Member 5
tests import only `.ts` files (the pure catalogs, rules, services and fakes); the screens are `.tsx` and are not
imported by any repo test. If a component test is wanted, the smallest fix is either `@vitejs/plugin-react` in
`vitest.config.ts` or `esbuild: { jsx: 'automatic' }` there.

## 2. Temporary navigation

`src/modules/communication/ui/SectionShell.tsx` wraps `AppShell` with three links so the pages are usable now.
Delete it when the global navigation lists the routes (see INTEGRATION_NOTES.md). The root layout was not touched.
