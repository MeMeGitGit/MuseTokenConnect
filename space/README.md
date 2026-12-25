# space/ — Muse_Token_Connect Source

Full source of the Muse fullstack Space (React client + server actions +
Drizzle migrations). First open shows an empty list; register your own
connections to get started.

## Platform dependencies (important)

`@hatch/space-sdk` and `lucide-react` are `file:` dependencies in
`package.json`, supplied by the Muse platform when building the Space.
They cannot be installed from npm outside Muse. All other dependencies
are pinned npm versions. `bun.lock` is a reference snapshot; the platform
regenerates it on install.

## Deploy

Hand this repository (or this directory plus `../PROJECT.md`) to your
Muse Agent and follow the deployment checklist in `../PROJECT.md` §8 to
create a fullstack Space with this source. Do not run `bun install` here
outside Muse; the platform `file:` dependencies will fail, as expected.

## Security

Source and migrations contain no token values, fingerprints, or auth
links. Tokens go only into the platform secure vault; the Space stores
metadata and execution records. See `../PROJECT.md` §2 and §9.

## Verification standard and idempotency

Marking a connection "verified" requires all three checks to pass and
the `note` to carry evidence (verification endpoint is not the homepage,
JSON response, identity/permissions match the registration); missing
evidence is rejected server-side. Insufficient evidence downgrades to
"stored, pending verification" without asking the user to re-enter the
token. All sync/mark/report actions are idempotent, and concurrent
state changes are guarded by optimistic locking. See `../PROJECT.md`
for the verification standard and idempotency rules.
