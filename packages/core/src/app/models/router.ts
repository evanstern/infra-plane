// The router LLM port (spec 122 D1, ADR-0110): the one `LlmProviderPort` the core sees. Each call
// names its role (`purpose`); the router asks the directory for that role's provider and model,
// checks the local-only rule, and forwards the call with the chosen model. The tool phase has no
// purpose of its own: its calls go to the `tools` role. Nothing here holds a key.
import { PortError } from "../../ports/errors.js";
import type {
  CompletionRequest,
  LlmCapabilities,
  LlmProviderPort,
  LlmPurpose,
  LlmStreamEnd,
  ToolCompletion,
  ToolCompletionRequest,
} from "../../ports/llm-provider.js";

/** A role resolved to a provider's adapter and a model name. */
export interface ResolvedRole {
  readonly role: LlmPurpose;
  readonly provider: string;
  readonly model: string;
  readonly adapter: LlmProviderPort;
  /** Whether the model can take part in a tool phase (setting, or the probe's result). */
  readonly toolCalling: boolean;
}

/** What the router reads: the effective configuration, as a snapshot. */
export interface ModelDirectory {
  /** The role's provider and model; an unset role has already fallen back to `answer`. */
  resolve(role: LlmPurpose): ResolvedRole | null;
  /** Throws `NotLocalAddressError` when local-only refuses the provider's address. */
  allow(provider: string): Promise<void>;
}

export type LlmRouter = LlmProviderPort & {
  /** Readiness: the answer role's gateway answers. Absent when its adapter has no probe. */
  probe(deadline: Date): Promise<void>;
};

const CAPS: LlmCapabilities = { streaming: true, nativeCitations: false };

const missing = (role: LlmPurpose): PortError =>
  new PortError("Unreachable", `no model is configured for the ${role} role`);

export const createLlmRouter = (
  dir: ModelDirectory,
  probeOf?: (adapter: LlmProviderPort) => ((deadline: Date) => Promise<void>) | undefined,
): LlmRouter => {
  const pick = async (role: LlmPurpose): Promise<ResolvedRole> => {
    const r = dir.resolve(role);
    if (!r) throw missing(role);
    await dir.allow(r.provider);
    return r;
  };

  async function* stream(req: CompletionRequest): AsyncGenerator<string, LlmStreamEnd, void> {
    const r = await pick(req.purpose);
    return yield* r.adapter.stream({ ...req, model: r.model });
  }

  return {
    capabilities: () => ({ ...CAPS, toolCalling: dir.resolve("tools")?.toolCalling === true }),
    stream,
    async complete(req) {
      const r = await pick(req.purpose);
      return r.adapter.complete({ ...req, model: r.model });
    },
    async completeWithTools(req: ToolCompletionRequest): Promise<ToolCompletion> {
      const r = await pick("tools");
      if (!r.adapter.completeWithTools) {
        throw new PortError("Unsupported", "this provider has no tool calling");
      }
      return r.adapter.completeWithTools({ ...req, model: r.model });
    },
    async probe(deadline) {
      const r = dir.resolve("answer");
      if (!r) throw missing("answer");
      const probe = probeOf?.(r.adapter);
      if (probe) await probe(deadline);
    },
  };
};
