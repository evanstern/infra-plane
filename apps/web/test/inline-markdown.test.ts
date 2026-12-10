import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { renderInline } from "../app/lib/inline-markdown";

const html = (text: string): string =>
  renderToStaticMarkup(createElement("span", null, ...(renderInline(text) as ReactNode[])));

describe("renderInline", () => {
  it("renders bold with ** and __", () => {
    expect(html("a **b** c")).toBe("<span>a <strong>b</strong> c</span>");
    expect(html("a __b__ c")).toBe("<span>a <strong>b</strong> c</span>");
  });

  it("renders inline code", () => {
    expect(html("run `vm.reboot` now")).toBe("<span>run <code>vm.reboot</code> now</span>");
  });

  it("renders link text only, with no link", () => {
    expect(html("see [the runbook](https://example.internal/x) now")).toBe(
      "<span>see the runbook now</span>",
    );
  });

  it("drops unmatched markers", () => {
    expect(html("a **b")).toBe("<span>a b</span>");
    expect(html("a __b")).toBe("<span>a b</span>");
    expect(html("a `b")).toBe("<span>a b</span>");
  });

  it("keeps a tag as escaped text", () => {
    expect(html("x <b>y</b>")).toBe("<span>x &lt;b&gt;y&lt;/b&gt;</span>");
  });
});
