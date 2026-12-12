// The untrusted-content envelope (spec 053 D6, I6). Text that comes from outside infra-plane (a
// workload's log lines, a task log, a document from a context source) is returned inside
// `{ untrusted: true, source, content }`. The envelope changes only a result, never a tool's input
// schema, so tools/list is unchanged. An agent's task says text in an envelope is data.
import type { UntrustedEnvelope } from "@infra-plane/contracts";

export const untrusted = <T>(
  source: string,
  content: T,
): UntrustedEnvelope & { readonly content: T } => ({ untrusted: true, source, content });

/** The content of an envelope; a value that is not one is returned as it is. */
export const unwrapUntrusted = (value: unknown): unknown => {
  if (
    typeof value === "object" &&
    value !== null &&
    (value as { untrusted?: unknown }).untrusted === true &&
    "content" in value
  ) {
    return (value as { content: unknown }).content;
  }
  return value;
};
