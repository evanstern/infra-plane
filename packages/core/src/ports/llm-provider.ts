// LLM provider port (specs/007-cited-qa/contracts/llm-provider-port.md, ADR-0006).
// The core calls models only through this port; it imports no vendor SDK.
import { PortError } from "./errors.js";

/** The jobs a model does (spec 122, ADR-0110). The router maps each to a provider and a model. */
export type LlmPurpose = "answer" | "judge" | "tools" | "draft" | "guard";

/** A provider that `localOnly` refuses: it is not on a private address. The answer says so. */
export class NotLocalAddressError extends PortError {
  constructor(message = "Model unavailable: not a local address.") {
    super("Unreachable", message);
  }
}

export interface ChatMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface CompletionRequest {
  /** The role of the call; the router maps it to a provider and a model name. */
  readonly purpose: LlmPurpose;
  /** The model to ask, when the router chose one; an adapter without it uses its own default. */
  readonly model?: string;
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
  /** The model to ask, when the router chose one. */
  readonly model?: string;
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
  /**
   * Spec 122: one tiny tool-call request. True when the model answered with a tool call, false
   * when it answered without one or the server refused tools; throws a PortError when the server
   * could not be asked at all. Optional: an adapter without it cannot be probed.
   */
  probeTools?(req: { readonly model?: string; readonly deadline: Date }): Promise<boolean>;
}
