# B — Phase 0 baseline

**Candidate:** Classora-Integration-Merge-Candidate-v0.1.1 (`package.json` version `0.1.1-foundation`).

## Nothing lost from the member ZIPs

About 120 B-owned paths (`ui/` folders and `src/app`) found in the member ZIPs are all present in the candidate and byte-identical.

## Brand assets

- Source: the Owner's 1024×1024 JPG (the upload arrived under another file name and was used as `1000038859.jpg`).
- `tools/make_brand_assets.py` ran and reported background colour (255, 255, 255).
- `public/brand/logo-original.jpg` is byte-identical (`cmp`) to the supplied JPG.
- Every other asset is a resize; `og-image.png` centres the logo on the logo's own background. Nothing was recoloured, cropped or redrawn.

## State of the candidate before B's changes

| Check                                                                                     | Result on the untouched candidate                                                                   |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Partial type check (stand-in React/Next types, not `tsc --noEmit` with the real packages) | 1 error, `src/modules/learning/testing/in-memory.ts(305)`; most likely caused by the stand-in types |
| Selected existing UI/identity tests (stand-in runner)                                     | 29 passed                                                                                           |
| `check:bundle`                                                                            | cannot run without a build                                                                          |

`npm ci` could not run: the sandbox has no access to a package registry.
