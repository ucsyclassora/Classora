# i18n keys (Member 4)

The shared catalogs (`src/shared/i18n/messages/*.json`) are protected, so each module ships its own typed catalog:

- `src/modules/files/ui/messages.ts` — prefixes `files.*`, `err.*`
- `src/modules/drive/ui/messages.ts` — prefixes `drive.*`, `derr.*`
- `src/modules/archive/ui/messages.ts` — prefixes `archive.*`, `aerr.*`

Every key exists in `en` and `my`, enforced by the `Record<Key, string>` type of the Burmese catalog (a missing key fails `tsc`).
Server error messages are **safe keys** (`files.quota_exceeded`, `drive.reauth_required`, `archive.scope_changed`, …); the UI maps them.

**Burmese text is a first draft written without a native reviewer and must be reviewed before release.** No Zawgyi is used.
Once Member 1 merges the keys into the shared catalogs the module catalogs can be deleted and `createFilesT` replaced by the shared translator.
