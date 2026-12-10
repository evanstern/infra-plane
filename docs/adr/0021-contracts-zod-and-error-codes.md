---

number: 0021
title: One contract package: zod schemas and shared error codes
date: 2026-12-10
status: Accepted
tags: [architecture, contracts]
---

# ADR-0021: One contract package: zod schemas and shared error codes

## Context

zod 4 is used in `core`, `server` and `source-akashic`, but the web app re-declares core types
by hand (`apps/web/app/lib/qa-stream.ts`, with comments such as "mirrors core's
`Level3Reason`"). Spec 015 (contract catch-up) exists because the copies drifted.

Error vocabularies are also split in three that do not know about each other: `PortErrorCode`
in the core (`Unreachable`, `NotFound`, `Forbidden`, and so on), the Q&A stream's `error`
event (`model-unavailable`, `internal`), and the HTTP API's status codes with free-text
messages, wrapped by the web's `ApiError`.

The operator proposed zod for schema validation throughout and shared error codes.

## Decision

1. **One package, `packages/contracts`,** holds the zod schemas, the inferred types and the
   error codes for every wire surface. It depends on zod and nothing else. Every app and the
   core may import it.
2. **zod schemas are the single definition of every shape that crosses a trust boundary.**
   Types are inferred from them and never written twice.

   | Boundary                                  | Rule                                                                                                 |
   | ----------------------------------------- | ---------------------------------------------------------------------------------------------------- |
   | HTTP request bodies, params and queries   | Parsed in the API before any operation runs                                                          |
   | HTTP responses and stream chunks          | Built from contract schemas; the web client parses them (`useChat` data-part schemas for the stream) |
   | MCP tool inputs and outputs               | The same contract schemas the API uses                                                               |
   | Environment configuration                 | Parsed once at start-up, as today                                                                    |
   | Responses from external systems           | Parsed in the adapter before they reach the core                                                     |
   | Calls between packages inside the process | Typed, not re-parsed                                                                                 |

   "Throughout" means every boundary, not every function call.
3. **One public error-code registry:** a zod enum of stable kebab-case codes. Each code has an
   HTTP status, a retryable flag and a default operator-facing message.
4. **One error envelope** for HTTP responses: `{ error: { code, message, details? } }`. The
   same code appears in the stream's `error` chunk and in MCP tool errors.
5. **`PortErrorCode` stays internal** as the vocabulary of the ports (constitution Principle
   II). The API and MCP apps map port errors to public codes in one place each.
6. Abstain reasons and level-3 reasons are outcomes, not errors. They move to the contract
   package as their own enums and stay out of the error registry.
7. Error messages follow ADR-0002: no host names, addresses or other site data in an error
   body.

## Consequences

- The web app stops mirroring core types, which removes a known source of drift.
- Clients can act on a stable code instead of parsing free text.
- The API and MCP apps each carry one mapping from port errors to public codes, which needs
  tests.
- The core imports `contracts`, so a breaking change to a schema reaches the core and every
  app in one build.

## References

- ADR-0002 (no site data), ADR-0005 (ports and adapters), ADR-0012 (TypeScript stack),
  ADR-0018 (chat client), ADR-0020 (workspace layout).
- `docs/decisions/task-30-chat-stack-and-monorepo.md`, decisions D5 and D6.
- specs/015-contract-catch-up.
