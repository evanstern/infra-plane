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
  /**
   * True when the adapter implements `completeWithTools` (ADR-0023). Optional: an adapter that
   * leaves it out has no tool calling, the same as false.
   */
  readonly toolCalling?: boolean;
}

/** A tool the model may call: `inputSchema` is a JSON Schema object. */
export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}

/** One call the model asked for. `arguments` is whatever the model produced, not yet validated. */
export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: unknown;
}

/** What a call returned, as text for the model. `ok` false: refused, invalid or failed. */
export interface ToolResult {
  readonly callId: string;
  readonly name: string;
  readonly ok: boolean;
  readonly content: string;
}

/** One round of the tool phase: the calls the model made and what each returned. */
export interface ToolRound {
  readonly calls: readonly ToolCall[];
  readonly results: readonly ToolResult[];
}

export interface ToolCompletionRequest {
  readonly messages: readonly ChatMessage[];
  readonly tools: readonly ToolDefinition[];
  /** Earlier rounds of this tool phase, oldest first. */
  readonly rounds: readonly ToolRound[];
  readonly maxTokens: number;
  readonly deadline: Date;
}

/** The model asks for calls, or says it needs no more. */
export type ToolCompletion =
  | { readonly kind: "calls"; readonly calls: readonly ToolCall[] }
  | { readonly kind: "done" };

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
  /**
   * One tool-calling step (ADR-0023). Present only when `capabilities().toolCalling` is true.
   * The core runs the calls and asks again with the results in `rounds`.
   */
  completeWithTools?(req: ToolCompletionRequest): Promise<ToolCompletion>;
}
