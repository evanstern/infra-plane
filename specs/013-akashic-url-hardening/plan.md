# Implementation Plan: Akashic adapter — no credentials in citation links; bounded `list_repos`

**Branch**: `task-19-akashic-url-hardening` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/013-akashic-url-hardening/spec.md`

## Summary

Two changes in `packages/source-akashic/src/index.ts`: rebuild `webBase` on the `URL` parser so
the link base drops userinfo, query and fragment; and give `repoUrls` its own short deadline, a
cached failure and a shared in-flight call. Tests in `packages/source-akashic/test/akashic.test.ts`
with small replay-server seams.

## Technical Context

**Language/Version**: TypeScript, Node 26 (ADR-0012)

**Primary Dependencies**: none new (`@modelcontextprotocol/client` unchanged)

**Storage**: none; in-process cache only

**Testing**: vitest with the in-process MCP replay (`test/server.ts`) and the injected `clock`

**Project Type**: adapter package in the monorepo

**Constraints**: the port contract (`specs/007-cited-qa/contracts/context-source-port.md`) is
unchanged; `pnpm check` green

**Scale/Scope**: one source file, one test file, the replay helper, one fixture at most

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. Strengthened: a site credential can no longer
  reach a stored record. Fixtures use `example.internal` and dummy credentials.
- **II. Ports and adapters**: PASS. Adapter-internal change; port shape unchanged.
- **III. Gate every write at the tool**: N/A (read-only source).
- **IV. Cite or abstain**: PASS. Citations keep their locator and version; only the link changes.
- **V. Vertical slices, done in full**: PASS.
- **ADRs**: ADR-0015 (Akashic source) unaffected; ADR-0010 unaffected.

Post-design re-check: PASS.

## Design

### Link base (FR-001)

```ts
const webBase = (raw: string | null): string | null => {
  if (!raw) return null;
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const path = u.pathname.replace(/\.git$/i, "").replace(/\/+$/, "");
  return `${u.protocol}//${u.host}${path}`;
};
```

`u.host` holds host and port only, never userinfo. Query and hash are not used.

### Bounded, cached `list_repos` (FR-002 to FR-005)

- Constants: `REPO_TTL_MS = 5 * 60_000` (existing), `REPO_FAIL_TTL_MS = 30_000`,
  `LIST_REPOS_MS = 2_000`.
- Cache state becomes `{ at: number; ttl: number; byName: Map<string, RepoInfo> } | null`, plus
  `let reposLoading: Promise<Map<string, RepoInfo>> | null`.
- `repoUrls(deadline)`:
  1. If the cache is fresh (`clock() - at < ttl`), return it.
  2. If `reposLoading` is set, return it.
  3. Otherwise start the load with
     `own = new Date(Math.min(deadline.getTime(), clock() + LIST_REPOS_MS))` and `call("list_repos",
     {}, own)`. On success cache with `REPO_TTL_MS`; on any error cache an empty map with
     `REPO_FAIL_TTL_MS`. Clear `reposLoading` in `finally`. Never reject.
- `call` already aborts at its deadline, so the stalled `list_repos` is abandoned after the bound
  and the fetch continues with the remaining time.

### Test seams

- `test/server.ts`: add a way to make only `list_repos` stall or fail (for example
  `setListRepos(mode: "ok" | "stall" | "fail")`) and to override the `list_repos` payload (for the
  credentialed-URL case), keeping existing behaviour by default.
- Use the injected `clock` option where a test needs to pass the failure retry interval, or a
  small real wait if the replay's stall is time-based; keep each test under 5 s.

## Project Structure

```text
packages/source-akashic/src/index.ts      (webBase, repoUrls)
packages/source-akashic/test/akashic.test.ts
packages/source-akashic/test/server.ts    (list_repos seams)
```

## Complexity Tracking

None.
