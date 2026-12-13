// Helpers shared by certificate renewal adapters and the gate (spec 111): the text of an argv list,
// the preview of a renewal, and the capped, redacted tail of a step's output.
import { createHash } from "node:crypto";
import { CERT_RENEWAL_OUTPUT_TAIL_MAX } from "@infra-plane/contracts";
import type { CertRenewalTarget } from "../ports/cert-renewal.js";
import { redactOutput } from "./output-redact.js";

/** Single-quotes a text for a POSIX shell: an embedded quote becomes `'\''`. */
const quote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;

/** One argv list as the command line a host receives: every word quoted, none interpreted. */
export const argvLine = (argv: readonly string[]): string => argv.map(quote).join(" ");

/** The last CERT_RENEWAL_OUTPUT_TAIL_MAX characters of the redacted text. */
export const outputTail = (text: string): string => {
  const clean = redactOutput(text);
  return clean.length > CERT_RENEWAL_OUTPUT_TAIL_MAX
    ? clean.slice(clean.length - CERT_RENEWAL_OUTPUT_TAIL_MAX)
    : clean;
};

/** The preview text of a renewal: host, account, budget and the exact argv lists. */
export const renewalPreviewText = (t: CertRenewalTarget): string =>
  [
    `host: ${t.host}`,
    `account: ${t.account}`,
    `timeout: ${t.timeoutSec} s per command`,
    `renew (run without a shell): ${argvLine(t.renew)}`,
    t.reload
      ? `reload, only after renew exits 0 (run without a shell): ${argvLine(t.reload)}`
      : "reload: none",
  ].join("\n");

export const renewalCommandsHash = (t: CertRenewalTarget): string =>
  createHash("sha256")
    .update(JSON.stringify({ renew: t.renew, reload: t.reload }))
    .digest("hex");
