import { describe, expect, it } from "vitest";
import { createLogDecoder, MAX_LINE_BYTES } from "../src/frames.js";

const frame = (stream: 1 | 2, text: string): Buffer => {
  const payload = Buffer.from(text);
  const head = Buffer.alloc(8);
  head.writeUInt8(stream, 0);
  head.writeUInt32BE(payload.length, 4);
  return Buffer.concat([head, payload]);
};
const TS = "2026-12-11T09:55:00.123456789Z";

describe("multiplexed log decoding", () => {
  it("reads stream, time and text from a frame", () => {
    const d = createLogDecoder({ tty: false, workloadId: "c1" });
    const lines = d.push(frame(2, `${TS} boom\n`));
    expect(lines).toEqual([
      {
        at: new Date("2026-12-11T09:55:00.123Z"),
        workloadId: "c1",
        stream: "stderr",
        text: "boom",
      },
    ]);
  });

  it("joins a frame split across chunks, even inside the header", () => {
    const d = createLogDecoder({ tty: false });
    const whole = frame(1, `${TS} split line\n`);
    const out = [
      ...d.push(whole.subarray(0, 3)),
      ...d.push(whole.subarray(3, 12)),
      ...d.push(whole.subarray(12)),
    ];
    expect(out.map((l) => l.text)).toEqual(["split line"]);
  });

  it("splits several lines in one frame and keeps a partial line until it ends", () => {
    const d = createLogDecoder({ tty: false });
    const a = d.push(frame(1, `${TS} one\n${TS} two\n${TS} thr`));
    expect(a.map((l) => l.text)).toEqual(["one", "two"]);
    const b = d.push(frame(1, "ee\n"));
    expect(b.map((l) => l.text)).toEqual(["three"]);
  });

  it("keeps stdout and stderr partial lines apart", () => {
    const d = createLogDecoder({ tty: false });
    d.push(frame(1, `${TS} out-`));
    d.push(frame(2, `${TS} err-`));
    const lines = [...d.push(frame(1, "a\n")), ...d.push(frame(2, "b\n"))];
    expect(lines.map((l) => `${l.stream}:${l.text}`)).toEqual(["stdout:out-a", "stderr:err-b"]);
  });

  it("reads a TTY stream raw, with CRLF line ends", () => {
    const d = createLogDecoder({ tty: true });
    const lines = d.push(Buffer.from(`${TS} tty one\r\n${TS} tty two\r\n`));
    expect(lines.map((l) => l.text)).toEqual(["tty one", "tty two"]);
    expect(lines[0]?.stream).toBeNull();
  });

  it("gives a line with no timestamp a null time", () => {
    const d = createLogDecoder({ tty: false });
    expect(d.push(frame(1, "plain text\n"))[0]).toEqual({
      at: null,
      workloadId: "",
      stream: "stdout",
      text: "plain text",
    });
  });

  it("cuts a line at 4 KB on a character boundary", () => {
    const d = createLogDecoder({ tty: false });
    const long = "é".repeat(MAX_LINE_BYTES);
    const [line] = d.push(frame(1, `${TS} ${long}\n`));
    expect(Buffer.byteLength(line?.text ?? "")).toBeLessThanOrEqual(MAX_LINE_BYTES);
    expect(line?.text).not.toContain("�");
    expect(line?.text.length).toBeGreaterThan(MAX_LINE_BYTES / 2 - 2);
  });

  it("flushes a final line with no newline", () => {
    const d = createLogDecoder({ tty: false });
    d.push(frame(1, `${TS} tail`));
    expect(d.end().map((l) => l.text)).toEqual(["tail"]);
  });
});
