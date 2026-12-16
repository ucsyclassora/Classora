-- 0010 — permission catalog: add `announcements.manage` (D-V2-001).
-- Purpose: the Home-feed announcement writes (ops.create_announcement / update / delete, added in a later migration) are gated by this key.
-- Preconditions: 0006 (permission_catalog), 0009. Row-count impact: +1 reference row.
-- Impact: Owner holds every key; Senior Admins hold it through `senior_admin_default`; Admins only via an explicit, delegable grant (D-007).
-- Verification: src/shared/contracts/permission-catalog.parity.test.ts (TS <-> SQL parity) and supabase/tests/database/008_permission_announcements.sql.
-- Forward-recovery: idempotent (ON CONFLICT DO NOTHING); to retire the key add a new migration, never edit this one.

-- (key, module, description, owner_only, senior_admin_default, delegable_to_admin)
insert into public.permission_catalog (key, module, description, owner_only, senior_admin_default, delegable_to_admin) values
('announcements.manage', 'feed', 'Create, edit and delete Home-feed announcements', false, true, true)
on conflict (key) do nothing;
