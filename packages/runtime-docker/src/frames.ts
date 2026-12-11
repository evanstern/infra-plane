// Decoding of the Engine API log stream. A normal container's log is multiplexed: each frame is an
// 8-byte header (stream byte, three zero bytes, big-endian payload size) and the payload. A TTY
// container's log is raw. Lines are cut at 4 KB (research R5).
import type { RuntimeLogLine } from "@infra-plane/core";

export const MAX_LINE_BYTES = 4096;

export interface LogDecoder {
  /** Feeds a chunk; returns the lines it completed. */
  push(chunk: Buffer): RuntimeLogLine[];
  /** Ends the stream; returns a final line with no newline, if any. */
  end(): RuntimeLogLine[];
}

const TS = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?Z /;

const cut = (buf: Buffer): string => {
  if (buf.length <= MAX_LINE_BYTES) return buf.toString("utf8");
  let end = MAX_LINE_BYTES;
  // Step back over continuation bytes (10xxxxxx) so a character is never split.
  while (end > 0 && ((buf[end] ?? 0) & 0xc0) === 0x80) end -= 1;
  return buf.subarray(0, end).toString("utf8");
};

const parseLine = (
  raw: Buffer,
  stream: "stdout" | "stderr" | null,
  workloadId: string,
): RuntimeLogLine => {
  let end = raw.length;
  if (raw[end - 1] === 0x0d) end -= 1;
  const text = raw.subarray(0, end).toString("utf8");
  const m = TS.exec(text.slice(0, 40));
  if (!m) return { at: null, workloadId, stream, text: cut(raw.subarray(0, end)) };
  const ms = (m[2] ?? "").padEnd(3, "0").slice(0, 3);
  const at = new Date(`${m[1]}.${ms}Z`);
  const skip = Buffer.byteLength(m[0]);
  return {
    at: Number.isNaN(at.getTime()) ? null : at,
    workloadId,
    stream,
    text: cut(raw.subarray(skip, end)),
  };
};

export const createLogDecoder = (opts: { tty: boolean; workloadId?: string }): LogDecoder => {
  const workloadId = opts.workloadId ?? "";
  let pending: Buffer = Buffer.alloc(0);
  const partial: Record<"stdout" | "stderr" | "raw", Buffer> = {
    stdout: Buffer.alloc(0),
    stderr: Buffer.alloc(0),
    raw: Buffer.alloc(0),
  };

  const feed = (
    key: "stdout" | "stderr" | "raw",
    stream: "stdout" | "stderr" | null,
    data: Buffer,
    out: RuntimeLogLine[],
  ): void => {
    let buf = Buffer.concat([partial[key], data]);
    for (;;) {
      const nl = buf.indexOf(0x0a);
      if (nl < 0) break;
      out.push(parseLine(buf.subarray(0, nl), stream, workloadId));
      buf = buf.subarray(nl + 1);
    }
    // Bound memory for a line that never ends: keep the head, which is all that is served.
    partial[key] =
      buf.length > MAX_LINE_BYTES * 2 ? buf.subarray(0, MAX_LINE_BYTES * 2) : Buffer.from(buf);
  };

  return {
    push(chunk) {
      const out: RuntimeLogLine[] = [];
      if (opts.tty) {
        feed("raw", null, chunk, out);
        return out;
      }
      pending = Buffer.concat([pending, chunk]);
      while (pending.length >= 8) {
        const size = pending.readUInt32BE(4);
        if (pending.length < 8 + size) break;
        const kind = pending[0];
        const payload = pending.subarray(8, 8 + size);
        // stream 2 is stderr; 0 (stdin) and 1 are read as stdout.
        if (kind === 2) feed("stderr", "stderr", payload, out);
        else feed("stdout", "stdout", payload, out);
        pending = pending.subarray(8 + size);
      }
      return out;
    },
    end() {
      const out: RuntimeLogLine[] = [];
      for (const [key, stream] of [
        ["stdout", "stdout"],
        ["stderr", "stderr"],
        ["raw", null],
      ] as const) {
        if (partial[key].length > 0) out.push(parseLine(partial[key], stream, workloadId));
        partial[key] = Buffer.alloc(0);
      }
      return out;
    },
  };
};
