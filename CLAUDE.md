# Wisdom Well — working notes for coding agents

A family-wisdom archive: family tree, entries bound to release rules, a
stewardship line of succession, and a voice-interview capture flow. Built in
four phases (see `README.md`). Next.js App Router + TypeScript + Postgres/Prisma
+ Tailwind v4.

## Conventions

- **Pure core, thin DB wrapper.** The hard logic lives in framework-free,
  heavily-tested modules: `lib/relationships/graph.ts`, `lib/release/engine.ts`
  + `visibility.ts`, `lib/succession/logic.ts`. Their `index.ts` siblings load a
  snapshot, call the pure function, and persist the result. Keep it that way —
  don't put rule logic in route handlers or server actions.
- **Lineage rules** (spec §10): `Relationship.parentKind` — BIOLOGICAL +
  ADOPTIVE are always lineage, STEP is opt-out per rule
  (`ReleaseRule.includeStepDescendants`), GUARDIAN is never lineage.
  `Member.status = DEPARTED` and `Relationship.endedAt` (divorce) are handled in
  `buildGraph` / `candidateRecipientIds`. `Family.successionPolicy` drives the
  eldest-descendant fallback in `lib/succession/index.ts`.
- **Storage** (`lib/storage.ts`): local disk by default; set `S3_BUCKET` (+ R2
  creds) to switch to S3-compatible. Files are always served through
  `/api/media/<key>`, which re-checks visibility — never expose the bucket
  publicly.
- **Every entry read goes through `visibleEntriesFor` / `visibleEntry`**
  (`lib/release/index.ts`). No page or route queries the `Entry` table
  directly. A gated entry must be *absent*, not hidden-with-a-placeholder —
  with one exception (decided Dec 2026): **Sealed Letters**
  (`/confirmations`, `lib/release/sealed.ts`) shows each *intended recipient*
  a locked tile with the title, `Entry.openWhenNote` and when it opens, plus a
  countdown or a "Request to open" (`OpenRequest`, 14-day cooldown, approved
  by the living author or else the steward). Never the body or media, and
  nobody outside the rule's recipients sees the tile.
- **`lib/*` modules imported by `scripts/` and `prisma/seed.ts` must not
  `import "server-only"`** — it throws under plain Node. Auth is the exception
  (never imported by scripts). Use a comment noting the module is server-only in
  practice.
- **Prompt library** (`lib/prompts.ts`): buckets → subtopics → questions, the
  reviewed source is `docs/specs/prompt-library-draft.md`. `gentle` buckets
  (Loss) and `optional` ones (Politics) are never suggested unprompted. Wisdom
  records `promptBucket` / `promptSubtopic` / `promptId`; resolve them through
  `resolvePromptContext` in `lib/wisdom.ts` for written and recorded wisdom alike.
- **Auth** is email + password (`lib/password.ts`, scrypt), with emailed links
  kept as a fallback. `MagicLinkToken.purpose` decides where a link lands.
  `requireMember` sends invitees to `/welcome` until `detailsConfirmedAt`.
- **Tree edits are steward-only** (`requireStewardMember` in
  `app/family/actions.ts`). `CUSTOM` relationships are labels only — never
  lineage; `buildGraph` ignores them.
- **Recordings**: `rawAudioUrl` holds the voice *or* video recording
  (`raw-audio/` vs `raw-video/` keys); `mediaUrl` is an attachment rendered by
  file type. With S3 set, uploads are direct (signed PUT) and `/api/media`
  redirects to a signed GET after the visibility check.
- The dashboard, Wisdom page and family well must never reveal that someone
  added wisdom the viewer can't see — family news is people, dates, and family
  prompts only. Sealed-letter tiles live only on the Sealed Letters page.
- "Your well" has no levels or targets (no gamified incentives, Dec 2026).
- Tests: `npm test` is pure and needs no DB. `npm run e2e` drives the real
  engines against a throwaway Postgres (`embedded-postgres`).
- Secrets (`ASSEMBLYAI_API_KEY`, `ANTHROPIC_API_KEY`, SMTP, S3) are proxied
  through server routes and never reach the browser.

## AssemblyAI

Before writing or changing AssemblyAI code, fetch
`https://www.assemblyai.com/docs/llms.txt` (narrow with `?lang=typescript`) —
the API has changed; do not rely on memorized parameter names. Current usage
lives in `lib/transcription/assemblyai.ts`: the `assemblyai` Node SDK,
`transcripts.submit()` (non-blocking) + `transcripts.get()` (poll),
`speech_models: ["universal-3-5-pro", "universal-2"]`, `speaker_labels: true`,
raw key in the `Authorization` header (no `Bearer`). `submitTranscription`
takes bytes or an https URL (signed R2 link) — the SDK sends a URL string as
`audio_url`.

## Anthropic

Reconciliation (`lib/transcription/reconcile.ts`) uses `@anthropic-ai/sdk`,
`new Anthropic()` (resolves the key from the environment), model
`claude-opus-5`, adaptive thinking. It degrades to a mechanical cleanup when no
credential is present. Question generation (`lib/prompt-generation.ts`) uses
`claude-opus-5-5` at low effort with structured output and server-side
refusal fallbacks (`fallbacks: "default"`), and falls back to the sample list.
See the `claude-api` skill before changing either.
