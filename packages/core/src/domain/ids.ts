import { randomBytes } from "node:crypto";

/** UUIDv7 per RFC 9562: 48-bit ms timestamp, version 7, variant 10, random remainder. */
export const uuidv7 = (now: Date = new Date()): string => {
  const bytes = randomBytes(16);
  let ms = BigInt(now.getTime());
  for (let i = 5; i >= 0; i--) {
    bytes[i] = Number(ms & 0xffn);
    ms >>= 8n;
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const h = bytes.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

const URN_PREFIX = "urn:infra-plane:";
const URN_RE =
  /^urn:infra-plane:([a-z][a-z0-9-]*):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** Store-independent record id: `urn:infra-plane:<type>:<uuidv7>`. */
export const newId = (type: string): string => `${URN_PREFIX}${type}:${uuidv7()}`;

export const parseId = (urn: string): { type: string; uuid: string } | null => {
  const m = URN_RE.exec(urn);
  return m?.[1] && m[2] ? { type: m[1], uuid: m[2] } : null;
};
