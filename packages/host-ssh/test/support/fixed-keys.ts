// Fixed test-only ed25519 keys for the SSH test servers. Each key is derived from a fixed 32-byte
// seed, so no run generates a key and no private key block is committed to the repository. ssh2
// does not load PKCS#8 PEM for ed25519, so the private key is written in the unencrypted OpenSSH
// format here. Use a distinct seed byte for every key a test needs.
import { createPrivateKey, createPublicKey } from "node:crypto";

export interface TestKeyPair {
  readonly private: string;
  readonly public: string;
}

const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const OPENSSH_MAGIC = Buffer.from("openssh-key-v1\0", "utf8");
const OPENSSH_CHECKINT = 0x01020304;

const u32 = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const sshString = (b: Buffer): Buffer => Buffer.concat([u32(b.length), b]);

export const fixedEd25519Key = (seedByte: number): TestKeyPair => {
  const seed = Buffer.alloc(32, seedByte);
  const priv = createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]),
    format: "der",
    type: "pkcs8",
  });
  const pub = createPublicKey(priv).export({ type: "spki", format: "der" }).subarray(-32);
  const keyType = sshString(Buffer.from("ssh-ed25519", "utf8"));
  const publicBlob = Buffer.concat([keyType, sshString(pub)]);
  const checks = u32(OPENSSH_CHECKINT);
  const privateSection = Buffer.concat([
    checks,
    checks,
    keyType,
    sshString(pub),
    sshString(Buffer.concat([seed, pub])),
    sshString(Buffer.from("host-ssh test key", "utf8")),
  ]);
  const padding = Buffer.from(
    Array.from({ length: (8 - (privateSection.length % 8)) % 8 }, (_, i) => i + 1),
  );
  const body = Buffer.concat([
    OPENSSH_MAGIC,
    sshString(Buffer.from("none", "utf8")),
    sshString(Buffer.from("none", "utf8")),
    sshString(Buffer.alloc(0)),
    u32(1),
    sshString(publicBlob),
    sshString(Buffer.concat([privateSection, padding])),
  ]);
  const wrapped =
    body
      .toString("base64")
      .match(/.{1,70}/g)
      ?.join("\n") ?? "";
  return {
    private: `-----BEGIN OPENSSH PRIVATE KEY-----\n${wrapped}\n-----END OPENSSH PRIVATE KEY-----\n`,
    public: `ssh-ed25519 ${publicBlob.toString("base64")} host-ssh test key`,
  };
};
