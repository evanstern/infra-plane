// A minimal ustar reader and writer for one regular file (spec 186 D4): `putFile` streams a
// single-entry tar built here into `<cli> cp - <id>:<dir>`, and `getFile` unpacks the one entry of
// what `<cli> cp <id>:<path> -` prints. No dependency; nothing but a regular file is accepted.
import { PortError } from "@infra-plane/core";

const BLOCK = 512;
const OWNER = 65534;

const field = (buf: Buffer, at: number, len: number, text: string): void => {
  buf.write(text, at, len, "latin1");
};
const octal = (n: number, width: number): string => `${n.toString(8).padStart(width - 1, "0")}\0`;

/** One regular file as a tar archive: header, data padded to a block, two empty blocks. */
export const packTar = (name: string, bytes: Uint8Array, mode: number): Buffer => {
  if (name === "" || name.length > 100 || name.includes("/") || !/^[\x20-\x7e]+$/.test(name)) {
    throw new PortError("Invalid", "a file name must be 1 to 100 plain characters");
  }
  const header = Buffer.alloc(BLOCK);
  field(header, 0, 100, name);
  field(header, 100, 8, octal(mode & 0o7777, 8));
  field(header, 108, 8, octal(OWNER, 8));
  field(header, 116, 8, octal(OWNER, 8));
  field(header, 124, 12, octal(bytes.length, 12));
  field(header, 136, 12, octal(0, 12));
  field(header, 148, 8, "        ");
  header.write("0", 156, "latin1");
  field(header, 257, 6, "ustar\0");
  field(header, 263, 2, "00");
  let sum = 0;
  for (const b of header) sum += b;
  field(header, 148, 8, `${sum.toString(8).padStart(6, "0")}\0 `);
  const padded = Math.ceil(bytes.length / BLOCK) * BLOCK;
  const data = Buffer.alloc(padded);
  data.set(bytes);
  return Buffer.concat([header, data, Buffer.alloc(BLOCK * 2)]);
};

/** The bytes of the one regular file in a tar archive; `max` bounds the file. */
export const unpackTar = (tar: Uint8Array, max: number): Uint8Array => {
  const buf = Buffer.from(tar);
  if (buf.length < BLOCK) throw new PortError("NotFound", "no such file");
  const header = buf.subarray(0, BLOCK);
  if (header.every((b) => b === 0)) throw new PortError("NotFound", "no such file");
  const type = String.fromCharCode(header[156] ?? 0);
  if (type !== "0" && type !== "\0") {
    throw new PortError("Invalid", "the path is not a regular file");
  }
  const sizeText = header.toString("latin1", 124, 136).replace(/[\0 ]+$/, "");
  if (!/^[0-7]+$/.test(sizeText)) throw new PortError("Invalid", "the file could not be read");
  const size = Number.parseInt(sizeText, 8);
  if (size > max) throw new PortError("Invalid", "the file is too large");
  if (buf.length < BLOCK + size) throw new PortError("Invalid", "the file could not be read");
  return new Uint8Array(buf.subarray(BLOCK, BLOCK + size));
};
