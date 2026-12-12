// Maps every SSH client failure to exactly one of the five words (ADR-0028). Messages are written
// here, never taken from the client or the host, so no credential or key text can reach them.
import { type HostErrorWord, HostFactsError } from "@infra-plane/core";

export interface SshFailureState {
  /** Set by the host-key verifier when it refused the host. */
  hostKey: "mismatch" | "unknown" | null;
  /** Set when the deadline fired. */
  timedOut: boolean;
}

const UNREACHABLE_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "EADDRNOTAVAIL",
]);

const MESSAGES: Record<HostErrorWord, string> = {
  unreachable: "the host could not be reached over SSH",
  unauthorized: "the host refused the account or key",
  "host-key-mismatch": "the host key does not match the known-hosts file",
  timeout: "the collection did not finish before its deadline",
  unsupported: "the host did not answer in a form this adapter can read",
};

export const wordOf = (err: unknown, state: SshFailureState): HostErrorWord => {
  if (state.hostKey !== null) return "host-key-mismatch";
  if (state.timedOut) return "timeout";
  const e = err as { code?: unknown; level?: unknown; message?: unknown } | null;
  const level = typeof e?.level === "string" ? e.level : "";
  const code = typeof e?.code === "string" ? e.code : "";
  const message = typeof e?.message === "string" ? e.message : "";
  if (level === "client-authentication" || /authentication methods failed/i.test(message)) {
    return "unauthorized";
  }
  if (/cannot parse privatekey|unsupported key format/i.test(message)) return "unauthorized";
  if (/no matching|no supported key exchange/i.test(message)) return "unsupported";
  if (level === "client-timeout" || code === "ETIMEDOUT" || /timed out/i.test(message)) {
    return "timeout";
  }
  if (UNREACHABLE_CODES.has(code)) return "unreachable";
  if (level === "client-socket" || level === "protocol" || level === "handshake") {
    return "unreachable";
  }
  return "unreachable";
};

export const mapSshError = (err: unknown, state: SshFailureState): HostFactsError => {
  if (err instanceof HostFactsError) return err;
  const word = wordOf(err, state);
  let message = MESSAGES[word];
  if (word === "host-key-mismatch" && state.hostKey === "unknown") {
    message = "the host has no entry in the known-hosts file";
  }
  return new HostFactsError(word, message);
};
