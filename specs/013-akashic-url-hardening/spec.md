# Feature Specification: Akashic adapter — no credentials in citation links; bounded `list_repos`

**Feature Branch**: `task-19-akashic-url-hardening`

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-19, findings F5 and F18 of the TASK-13 refactor triage
(`docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md`).

1. **F5.** `webBase` in `packages/source-akashic/src/index.ts` keeps a repository URL such as
   `https://user:token@git.example.internal/team/repo.git` as the link base. The link becomes a
   stored citation URL, so a clone credential can reach the answer record, the UI and MCP.
2. **F18.** `repoUrls` calls `list_repos` inside the caller's fetch deadline. A stalled
   `list_repos` uses up that deadline, so a fetch fails although `get_knowledge` answered. A failed
   `list_repos` is not cached, so every following fetch pays the stall again.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A citation link never carries a credential (Priority: P1)

An operator's Akashic indexes a repository whose recorded URL embeds a username and token. A
cited answer links to the file at its commit, and the link holds no username, password, query or
fragment from the repository URL.

**Independent Test**: replay a `list_repos` result whose URL is
`https://user:secret@git.example.internal/team/sample-repo.git?x=1#y`; fetch a code entry of that
repository; the item's `ref.url` starts with `https://git.example.internal/team/sample-repo/blob/`
and contains neither `user`, `secret`, `?` nor the original fragment.

**Acceptance Scenarios**:

1. **Given** a repository URL with `user:password@`, **When** an entry of that repository is
   fetched, **Then** `ref.url` has no userinfo.
2. **Given** a repository URL with only a username (`https://token@host/...`), **Then** `ref.url`
   has no userinfo.
3. **Given** a repository URL that does not parse as a URL, **Then** `ref.url` is `null` (no link,
   as for SSH URLs today).
4. **Given** a plain `https://host/team/repo.git` URL, **Then** the link is unchanged from today.

---

### User Story 2 - A stalled `list_repos` cannot exhaust a fetch (Priority: P1)

Akashic answers `get_knowledge` but `list_repos` stalls or fails. A fetch still returns the item,
without a link, well inside its deadline, and later fetches do not wait on `list_repos` again until
a retry interval passes.

**Independent Test**: with a replay whose `list_repos` stalls longer than the fetch deadline,
`fetch` returns the item with `ref.url === null` before its deadline. A second fetch inside the
retry interval makes no `list_repos` call.

**Acceptance Scenarios**:

1. **Given** `list_repos` stalls, **When** a code entry is fetched with a 3 s deadline, **Then**
   the fetch resolves with the item and `url: null` after about the `list_repos` bound (2 s at
   most), not at the deadline.
2. **Given** `list_repos` failed, **When** another fetch runs within the failure retry interval,
   **Then** no `list_repos` call is made.
3. **Given** the failure retry interval has passed, **When** a fetch runs, **Then** `list_repos` is
   tried again.
4. **Given** several fetches start at once with an empty cache, **Then** one `list_repos` call
   serves all of them.

### Edge Cases

- The fetch deadline is shorter than the `list_repos` bound: `list_repos` uses the fetch deadline.
- A successful `list_repos` keeps today's 5-minute cache.
- `currentVersion` and `search` behaviour are unchanged.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A link base MUST be built with the WHATWG `URL` parser, keep only the protocol, host
  (with port) and path, and drop username, password, query and fragment. A URL that fails to parse
  or is not `http`/`https` MUST give no link.
- **FR-002**: `list_repos` MUST run under its own deadline: the earlier of the caller's deadline and
  now plus 2 s.
- **FR-003**: A failed or timed-out `list_repos` MUST be cached as an empty repository map for a
  failure retry interval of 30 s. A success keeps the existing 5-minute TTL.
- **FR-004**: Concurrent `list_repos` needs MUST share one in-flight call.
- **FR-005**: A `list_repos` failure MUST NOT fail the fetch; the item is returned without a link,
  as today.
- **FR-006**: Tests MUST cover FR-001 (credentialed, username-only, unparsable and plain URLs) and
  FR-002 to FR-004.

### Key Entities

- **SourceRef.url** (core port type): unchanged shape; its value can no longer hold userinfo.

## Success Criteria *(mandatory)*

- **SC-001**: No stored citation URL from the Akashic adapter contains `@` in its authority.
- **SC-002**: A fetch with a stalled `list_repos` completes within the `list_repos` bound plus the
  `get_knowledge` time.
- **SC-003**: `pnpm check` passes.

## Assumptions

- Bounds are constants in the adapter (2 s, 30 s), not configuration; the card asks for a short
  bound, not a tunable one.
- Existing stored answers are not rewritten; only new citations are affected.
