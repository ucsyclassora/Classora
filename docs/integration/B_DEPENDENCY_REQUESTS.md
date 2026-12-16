# B — dependency requests

B added **no** npm packages and did not edit `package.json`.

| Package (dev)            | Why                                                                        |
| ------------------------ | -------------------------------------------------------------------------- |
| `@testing-library/react` | existing `*.test.tsx` files import it, but `package.json` does not list it |
| `jsdom`                  | same                                                                       |

This predates B's work. Until it is added, those tests cannot run and `tsc --noEmit` is likely to report missing modules.

Note: the version shown on `/about` comes from `NEXT_PUBLIC_APP_VERSION`, falling back to the string `0.1.1-foundation` in `src/shared/app-info`.
