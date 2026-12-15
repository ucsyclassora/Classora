# `notes` module (Member 3)

Personal notes with three visibilities (D-016): `private` (owner only), `shared` (named current members, read-only),
`class` (all members of the year, read-only). Public API: `@/modules/notes`.

- **No admin path.** Owner/admins/senior admins get `NOT_FOUND` on other people's private notes; the repository has no
  listing by anything other than owner, named recipient or class scope.
- Owner comes from the session; leaving `shared` clears the recipient list; recipients must be current year members; ≤ 50.
- Archived years: owner can read, nothing can be changed. Audit actions: `note.shared`, `note.share_revoked`,
  `note.visibility_changed` (counts/enums only, never content).
- UI: list with tabs (mine / shared with me / class), editor with visibility and sharing; EN + MY.
- Seam: `registerNotesDeps(factory)`; HTTP adapters for N-1…N-3 in `http/handlers.ts` (not mounted).
- Not implemented: Supabase adapter (no tables), moderation (no permission key — U-08), recipient picker data until a member
  directory exists (U-11).
