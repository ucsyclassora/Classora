# Security policy

Report vulnerabilities privately to the Owner (use the Telegram or Gmail box on the in-app About page). Do not open a public issue with exploit details.
Never commit secrets: `.env*` is git-ignored and CI runs `npm run check:secrets`. The service-role key is server-only and must never carry a `NEXT_PUBLIC_` prefix.
