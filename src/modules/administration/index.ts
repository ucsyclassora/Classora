/**
 * Public entry of `src/modules/administration` (required by the boundary rule that `src/app` imports only a module's
 * `index.ts`). Member 3 owns only the `learning/` sub-folder; this barrel exists solely to expose it and is flagged for
 * Member 1 confirmation in docs/proposals/member-3/OPEN_ITEMS.md (U-07).
 */
export * from './learning';
