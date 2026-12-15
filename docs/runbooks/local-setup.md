# Runbook — fresh local setup

Prerequisites: Node 22 (`nvm use`), npm, Docker, the Supabase CLI.

```bash
npm install                      # first time: commit the generated package-lock.json
npm run db:start                 # local Supabase (prints URL + keys)
cp .env.example .env.local       # fill the 3 NEXT_PUBLIC_* / SERVICE_ROLE values from `supabase status`
npm run db:reset                 # applies supabase/migrations
npm run db:test                  # pgTAP suite
npm run dev                      # http://localhost:3000   (health: /api/v1/health)
npm run check                    # lint + typecheck + unit tests + boundary/migration/secret checks
npm run test:e2e                 # needs `npx playwright install` once
```

Never paste real keys into Git, issues or chat. Do not point `.env.local` at a hosted/production project.
