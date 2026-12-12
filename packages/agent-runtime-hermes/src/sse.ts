// Server-sent events, incrementally: feed text chunks in any split, get whole frames out. Comment
// lines (": keepalive") are dropped; a frame is complete at its blank line. Pure, no I/O.
export interface SseFrame {
  readonly event: string | null;
  readonly data: string;
  readonly id: string | null;
}

export interface SseParser {
  push(chunk: string): SseFrame[];
  /** Stream ended cleanly: a final frame missing its blank line still counts. */
  end(): SseFrame[];
}

export const createSseParser = (): SseParser => {
  let buffer = "";
  let event: string | null = null;
  let id: string | null = null;
  let data: string[] = [];

  const reset = (): void => {
    event = null;
    id = null;
    data = [];
  };
  const take = (): SseFrame | null => {
    const frame = data.length > 0 || event !== null ? { event, data: data.join("\n"), id } : null;
    reset();
    return frame;
  };
  const line = (l: string, out: SseFrame[]): void => {
    if (l === "") {
      const f = take();
      if (f) out.push(f);
      return;
    }
    if (l.startsWith(":")) return;
    const colon = l.indexOf(":");
    const field = colon === -1 ? l : l.slice(0, colon);
    let value = colon === -1 ? "" : l.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
    else if (field === "id") id = value;
  };
  /** Lines of the buffer that are complete; a trailing "\r" waits for a possible "\n". */
  const drain = (final: boolean): SseFrame[] => {
    const out: SseFrame[] = [];
    for (;;) {
      const m = /\r\n|\n|\r(?!$)/.exec(buffer);
      if (!m) break;
      line(buffer.slice(0, m.index), out);
      buffer = buffer.slice(m.index + m[0].length);
    }
    if (final) {
      if (buffer.length > 0) line(buffer.replace(/\r$/, ""), out);
      buffer = "";
      const f = take();
      if (f) out.push(f);
    }
    return out;
  };

  return {
    push(chunk) {
      buffer += chunk;
      return drain(false);
    },
    end() {
      return drain(true);
    },
  };
};
