# muse-token-connect

Connect services to Muse with an API token instead of OAuth full-account authorization. Enter the token once; the agent executes safely and never sees the token value.

[中文说明](README.zh-CN.md)

![Screenshot](docs/screenshot.png)

*Top section cropped; connection cards with personal data are not shown.*

## Why

Official Connect uses OAuth / app preset permissions that users cannot configure per service or per repository. Many services offer API tokens (GitHub fine-grained tokens, OpenRouter keys, self-hosted `X-API-Key` backends) with scoped, expiring, revocable permissions. What is missing is a management UI and a reliable flow.

## How it works

Three steps, enter the token once:

1. **Register** — create a connection in the Muse_Token_Connect Space: name, service, target, token placement (Bearer / X-API-Key / custom header / query parameter), permission note. No token yet.
2. **Authenticate** — open the platform auth page from the card and enter the full token. It is stored sealed in the platform credential vault; the Space stores no token.
3. **Verify** — the agent makes a real test call with the stored token. Success marks the connection verified and writes an execution record; failure records the real error.

```mermaid
flowchart LR
  A["1 Register<br/>(no token)"] --> B["2 Agent syncs auth link"]
  B --> C["3 Enter token once<br/>(platform vault)"]
  C --> D{"Agent live verification"}
  D -->|"all criteria + evidence"| E["Verified<br/>agent executes directly"]
  D -->|"insufficient evidence"| F["Stored · awaiting verification<br/>(do not re-enter)"]
  D -->|"token invalid"| G["Failed<br/>new link, re-enter once"]
  F --> D
  G --> B
  E -->|"health check invalid"| H["Paused · replace token"]
  H --> B
```

**Verification standard (enforced server-side):** marking verified requires
(1) calling the preset verification endpoint, not the website homepage;
(2) a JSON API response, not HTML (a homepage 200 is not success);
(3) identity/permissions matching the registration — with all evidence
written into the note, or the mark is rejected. Insufficient evidence
downgrades to "Stored · awaiting verification"; the user is never asked to
re-enter the token. See `PROJECT.md`.

After that, just assign tasks in chat. The agent calls the API directly and syncs results to the Space.

## Features

- Connection list with search and status filters; creation time badge at the title's top right
- Three-step progress on each card: Register → Authenticate → Agent verify
- Read-only preview, delete with confirmation and three-place cleanup guidance, execution timeline
- Official connections shown read-only with an "Official" badge; only successfully connected ones are listed
- Auto refresh on focus and every 15 seconds, plus manual refresh
- Black-and-white shadcn style, blurred modal backdrops, concise copy
- English-first UI with EN / 中文 language switching; the choice is remembered
- Multi-repo snapshots: one token covering several repositories gets an independent file-list snapshot per repo, with a tab switcher in the Repo files dialog (no switcher when only one repo is synced)
- Automatic verification queue: pending connections show "Waiting for Agent verification" with waiting time; verification closes the queue item automatically
- Token health check: healthy/invalid/unknown with last-checked time; an invalid token is downgraded (execution paused) with a replace prompt
- Service presets when adding a connection (GitHub / OpenRouter / Notion / Stripe / self-hosted X-API-Key / custom) with per-platform required headers, permission-granularity hints, and suggested verification endpoints
- Idempotent syncs: repeated registration, link/snapshot/official syncs, marks, and reports never create duplicate records or queue items; concurrent state changes are guarded by optimistic locking
- Testing checklist and CI: see [TESTING.md](TESTING.md)

## Security

- Tokens live only in the platform credential vault, injected at call time; neither the agent nor the Space sees the value
- No token storage, no fingerprint display (the vault returns no fragments)
- Verified connections are locked read-only; name, permission note, and remark can be updated
- Replacing a token returns the connection to pending authentication
- Deleting requires three-place cleanup: Space record, platform settings unlink, and revoking the token at the provider
- Use least-privilege tokens: scoped, minimal permissions, with expiry

## Verified case

GitHub (2026-12-25): a fine-grained token scoped to a single private repository, Bearer placement, `api.github.com`. All three steps completed; the agent verified account and repository calls, marked the connection verified, and synced the repository snapshot. The token cannot see other repositories and cannot create new ones.

## Deploy

Full specification, data model, actions, and agent deployment checklist: [PROJECT.md](PROJECT.md). Hand it to your Muse agent to build the same Space. Source is in [`space/`](space/).

## FAQ

### Where is my token stored, and can the agent see it?

Only in the platform credential vault. The Space stores no token, and the agent never sees the value: the system injects it at call time, only on approved requests to the registered host.

### How do I rotate or replace a token?

Use the replace flow on the connection card. The connection returns to pending authentication; enter the new token once on the platform auth page, and the agent re-verifies it with a real API call before execution resumes. Revoke the old token at the provider. If a health check finds the token invalid, execution is paused and the card prompts you to replace it.

### How do I tell connections apart if no fingerprint is shown?

The vault returns no token fragments, so the Space shows no first/last fingerprint. Identify a connection by its name, service, target, and permission note instead; give each connection a distinct name (for example `GitHub-repo-readonly`) so it is easy to recognise.

## Notes

A lightweight template and flow reference; no long-term maintenance promised. Forks welcome. MIT License.
