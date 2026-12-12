// Redaction of a command's output (spec 119 D7). A command prints what it likes, so the text is
// scrubbed with every secret shape infra-plane knows (the log patterns of redact.ts and the
// repository-leak shapes of secret-scan.ts) before it is stored, and a whole private-key block is
// removed, not only its first line. The text is cut after scrubbing, so a secret that straddles
// the cut is never half kept.
import { redactSecrets } from "./redact.js";
import { SECRET_SHAPES } from "./secret-scan.js";

const PRIVATE_KEY_BLOCK =
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|$)/g;

const GLOBAL_SHAPES: readonly RegExp[] = SECRET_SHAPES.map(
  (s) =>
    new RegExp(
      s.pattern.source,
      s.pattern.flags.includes("g") ? s.pattern.flags : `${s.pattern.flags}g`,
    ),
);

/** Scrubs credential-shaped text; every match becomes `[redacted]`. */
export const redactOutput = (text: string): string => {
  let out = text.replace(PRIVATE_KEY_BLOCK, "[redacted]");
  for (const re of GLOBAL_SHAPES) out = out.replace(re, "[redacted]");
  return redactSecrets(out);
};
