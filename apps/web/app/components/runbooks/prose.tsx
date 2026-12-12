import { Fragment } from "react";
import { renderInline } from "~/lib/inline-markdown";
import { proseBlocks } from "~/lib/runbooks";

/** The prose of a runbook, as plain blocks: headings, lists and paragraphs, never raw HTML. */
export function Prose({ text }: { text: string }) {
  return (
    <div data-slot="runbook-prose" className="space-y-2 text-sm">
      {proseBlocks(text).map((b, i) => {
        const key = `${b.kind}-${i}`;
        if (b.kind === "heading") {
          return b.level === 1 ? (
            <h2 key={key} className="text-lg font-semibold">
              {renderInline(b.text)}
            </h2>
          ) : (
            <h3 key={key} className="text-base font-semibold">
              {renderInline(b.text)}
            </h3>
          );
        }
        if (b.kind === "list") {
          return (
            <ul key={key} className="list-disc pl-5">
              {b.items.map((it, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a static list that never reorders
                <li key={`${key}-${j}`}>
                  <Fragment>{renderInline(it)}</Fragment>
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={key} className="[overflow-wrap:anywhere]">
            {renderInline(b.text)}
          </p>
        );
      })}
    </div>
  );
}
