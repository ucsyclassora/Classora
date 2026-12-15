# Owner next steps

The merge of all member code bases into one project is **approved by the Owner** (integration spec §0). The old multi-account
hand-off ("send each coding prompt to Accounts 1–5, one branch per module, Owner approves each merge") is retired.

## Now

1. Take the latest `Classora-A-Result.zip` (backend) and `Classora-B-Result.zip` (frontend) and give them to the Final Merge step
   together with the `.patch` files; the merge resolves overlaps (see `docs/integration/A_TO_B_NOTES.md`, `B_TO_A_REQUESTS.md`).
2. On a networked machine with Docker + the Supabase CLI (**local stack only**), run the commands in `docs/integration/A_HANDOFF.md`
   (gate table G1–G10) and send back any failing output. Nothing counts as green until it has run there or in CI.
3. Do the Owner-only set-up: Google Cloud OAuth client and redirect URIs (`docs/runbooks/google-drive-setup.md`), secrets in the
   hosting environment (never in git), then deploy by following the runbooks.

## GitHub rules

- Work on a feature/integration branch and open a PR; require CI (`npm run check`) before merge.
- `.github/CODEOWNERS` lists review ownership by area; replace the placeholder handle with the real GitHub handle.
- Never commit `.env.local`, service-role keys, OAuth client secrets, token-encryption keys, cron secrets, private keys or real user data.

## Supabase rules

- Do not run generated SQL on the existing live Supabase project until the migrations and the pgTAP suite have run green on a
  **local** Supabase stack and the result has been reviewed (ADR-012). Deployment is always performed by the Owner, never by an AI.
