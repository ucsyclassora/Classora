# Dependency requests (package files were not edited)

1. **Icon library** (e.g. `lucide-react ^0.4`): the work order asks for the "existing icon library conventions", but
   `package.json` has none, so all Member 5 UI uses text labels only. Needed for nav and action icons.
2. **`@vitejs/plugin-react` (^4)** only if the Vitest JSX issue in FOUNDATION_CHANGE_REQUEST.md is confirmed.
   No other dependency is required.
