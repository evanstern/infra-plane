// LLM provider port (specs/007-cited-qa/contracts/llm-provider-port.md, ADR-0006).
// The core calls models only through this port; it imports no vendor SDK.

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

/** How a stream ended. `length`: the model stopped at `maxTokens`, so the text is cut off. */
export interface LlmStreamEnd {
  readonly stopReason: "stop" | "length" | "other";
}

export interface LlmProviderPort {
  capabilities(): LlmCapabilities;
  /**
   * Yields text deltas in order. Ends normally only after the provider's end-of-stream, and
   * then returns how the model stopped (FR-033).
   */
  stream(req: CompletionRequest): AsyncGenerator<string, LlmStreamEnd, void>;
  /** One complete reply, for short calls such as the level-3 judge. */
  complete(req: CompletionRequest): Promise<string>;
}
