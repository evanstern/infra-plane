// Minimal server-sent-events parser (WHATWG EventSource framing). It yields the `data` payload of
// each event. Comment lines and other fields are ignored. Line endings may be \n, \r\n or \r.

export async function* parseSse(body: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = "";
  let data: string[] = [];
  let sawCr = false;

  const takeLines = (chunk: string, final: boolean): string[] => {
    const lines: string[] = [];
    let text = buffer + chunk;
    // A "\n" straight after a trailing "\r" belongs to the same line ending.
    if (sawCr && text.startsWith("\n")) text = text.slice(1);
    sawCr = false;
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === "\n" || c === "\r") {
        lines.push(text.slice(start, i));
        if (c === "\r") {
          if (text[i + 1] === "\n") i++;
          else if (i + 1 === text.length) sawCr = true;
        }
        start = i + 1;
      }
    }
    buffer = text.slice(start);
    if (final && buffer !== "") {
      lines.push(buffer);
      buffer = "";
    }
    return lines;
  };

  const feed = function* (lines: string[]): Generator<string> {
    for (const line of lines) {
      if (line === "") {
        if (data.length > 0) {
          yield data.join("\n");
          data = [];
        }
        continue;
      }
      if (line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      if (field !== "data") continue;
      let value = colon === -1 ? "" : line.slice(colon + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      data.push(value);
    }
  };

  for await (const bytes of body) {
    yield* feed(takeLines(decoder.decode(bytes, { stream: true }), false));
  }
  yield* feed(takeLines(decoder.decode(), true));
  // An event still open at end of stream is dispatched, as the EventSource spec does not,
  // because some gateways omit the final blank line after `[DONE]`.
  if (data.length > 0) {
    yield data.join("\n");
    data = [];
  }
}
