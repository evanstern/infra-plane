# Contract: LLM provider port

**Decision**: ADR-0006 | **Spec**: FR-003–FR-007 | **Research**: R1, R7

The core calls models only through this port. The core imports no vendor SDK and no HTTP client
for model calls.

```ts
export interface ChatMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface CompletionRequest {
  /** "answer" or "judge"; the adapter maps each to a configured model name. */
  readonly purpose: "answer" | "judge";
  readonly messages: readonly ChatMessage[];
  readonly maxTokens: number;
  /** Absolute deadline; the adapter aborts the request when it passes. */
  readonly deadline: Date;
}

export interface LlmCapabilities {
  readonly streaming: boolean;
  /** Optional vendor features (ADR-0006). This slice reads none; adapters declare false. */
  readonly nativeCitations: boolean;
}

export interface LlmProviderPort {
  capabilities(): LlmCapabilities;
  /** Yields text deltas in order. Ends normally only after the provider's end-of-stream. */
  stream(req: CompletionRequest): AsyncIterable<string>;
  /** One complete reply, for short calls such as the level-3 judge. */
  complete(req: CompletionRequest): Promise<string>;
}
```

## Rules

1. `stream` and `complete` throw only `PortError` with code `Unreachable` (no connection, deadline
   passed, a non-2xx status) or `Invalid` (malformed response, stream ended without the
   end-of-stream signal).
2. An adapter never retries a streamed call after the first delta. It may retry a connect failure
   once, inside the deadline.
3. An adapter never logs or returns the credential, and never logs prompt or reply text.
4. The core never sends a vendor-specific option. `nativeCitations` is false in every adapter in
   this slice (operator decision, 2026-12-09).

> **Amended 2026-12-10 by spec 011 (TASK-16):** a reply whose content is `null` or missing is an empty reply (`""`), not a malformed
> response. `Invalid` stays for a response with no choice.

## Contract suite (`packages/core/test/contract/llm-provider.ts`)

- Streams deltas in order and ends.
- `complete` returns the whole reply.
- Deadline passing raises `Unreachable` within 500 ms of the deadline.
- A truncated stream raises `Invalid`.

A separate slice-2 test in `apps/server` asserts that every configured adapter declares
`nativeCitations: false`. It is not part of the reusable suite, so a later adapter that offers
native citations can still pass the contract.

Adapters: `llm-openai` (real), `llm-fake` (scripted).
