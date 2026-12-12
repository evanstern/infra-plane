# Feature Specification: Typed log streams

**Feature Branch**: `claude/project-thread-moenit` (task TASK-37)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-37 (found in TASK-32). ADR-0021 says stream chunks are built from contract
schemas and parsed by the web client. The plan task-log stream (`/api/plans/:id/log`) is still
hand-typed and cast on both sides. It is in lane A of wave 2.

## Context

A survey of the server-sent event streams on main shows that the inventory, backups and
Q&A streams and the workload log `line` frames are already built from schemas and parsed
with `safeParse`. Two places are not:

- The plan task-log stream: its `line`, `truncated` and `end` frames. The page reads them in
  `apps/web/app/routes/plans.$id.tsx` with `JSON.parse` and a cast.
- The workload log stream's `end` frame, which `stack-logs.tsx` reads with a cast.

## Decisions

- **D1.** `packages/contracts` gains a schema for each of these frames: the plan log `line`,
  `truncated` and `end` frames, and the workload log `end` frame. Each schema matches what the
  server sends today, so the wire is unchanged.
- **D2.** The server builds each frame from its schema's type. A test parses every frame a
  stream sends against its schema.
- **D3.** The web client parses each frame with `safeParse`, as the other streams do.
  - A frame that is not JSON is skipped and the stream goes on.
  - A frame that does not match its schema is also skipped, as on the inventory stream.
  - An `end` frame that does not parse still ends the stream, with no reason shown.
- **D4.** No user-visible change, and no new screen. The plan page's task log behaves as
  before.

## Requirements

- **FR-001** Contract schemas for the four frame kinds, exported from the package index and
  tested with good and bad frames.
- **FR-002** The server emits frames typed from those schemas, and a test proves it for the plan
  log (line, truncated, end) and the workload log (end).
- **FR-003** The plan page and the stack logs parse frames with the schemas, with no casts left
  on stream data in either file. Web tests cover a malformed frame, which is skipped, and an
  `end` frame.

## Success Criteria

- **SC-001** No `as {` cast of SSE frame data remains in `apps/web/app` (a grep in the test,
  or a lint rule if one fits).
- **SC-002** The plan e2e (apply with the task log) passes unchanged in CI.
