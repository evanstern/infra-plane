// Sealing a token at rest (spec 180 D7, ADR-0135): AES-256-GCM under a key the operator supplies by
// environment-variable NAME. The sealed text is `v1.<iv>.<tag>.<ciphertext>` (base64url), bound to
// an id (`aad`, the session's) so a sealed token cannot be moved to another record. A refresh token
// is only ever stored sealed; the plaintext lives in memory for the moment of use.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";

/** A 32-byte key from 64 hex characters or base64/base64url text; null when it is neither. */
export const parseTokenKey = (raw: string): Buffer | null => {
  const text = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(text)) return Buffer.from(text, "hex");
  if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(text)) {
    const b = Buffer.from(text, "base64");
    if (b.length === 32) return b;
  }
  return null;
};

export const sealToken = (key: Buffer, plaintext: string, aad: string): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [
    VERSION,
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ct.toString("base64url"),
  ].join(".");
};

/** The plaintext, or null when the text is not ours, the key is wrong or the record id differs. */
export const openToken = (key: Buffer, sealed: string, aad: string): string | null => {
  const [version, iv, tag, ct] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || !ct) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(ct, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
};
