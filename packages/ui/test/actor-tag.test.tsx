import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ActorTag, toActorTag } from "../src/components/ds/actor-tag";

describe("ActorTag", () => {
  it("shows an operator as a solid square avatar with an initial and the subject", () => {
    const { container } = render(<ActorTag kind="operator" name="demo-operator" />);
    const tag = container.querySelector("[data-slot=actor-tag]");
    expect(tag?.getAttribute("data-kind")).toBe("operator");
    expect(tag?.querySelector("[data-shape=square]")?.textContent).toBe("D");
    expect(screen.getByText("demo-operator")).toBeTruthy();
  });

  it("shows an agent as a hexagon outline with its key name", () => {
    const { container } = render(<ActorTag kind="agent" name="demo-agent" />);
    expect(container.querySelector("[data-shape=hexagon] svg")).not.toBeNull();
    expect(screen.getByText("demo-agent")).toBeTruthy();
  });

  it("shows an anonymous caller as a dashed circle labelled anonymous", () => {
    const { container } = render(<ActorTag kind="anonymous" />);
    expect(container.querySelector("[data-shape=dashed-circle] svg")).not.toBeNull();
    expect(screen.getByText("anonymous")).toBeTruthy();
  });

  it("tells the three kinds apart by shape and by an accessible kind word", () => {
    const { container } = render(
      <>
        <ActorTag kind="operator" name="a" />
        <ActorTag kind="agent" name="a" />
        <ActorTag kind="anonymous" />
      </>,
    );
    const shapes = [...container.querySelectorAll("[data-shape]")].map((n) =>
      n.getAttribute("data-shape"),
    );
    expect(new Set(shapes).size).toBe(3);
    expect(screen.getByText("operator", { selector: ".sr-only" })).toBeTruthy();
    expect(screen.getByText("agent", { selector: ".sr-only" })).toBeTruthy();
  });

  it("truncates a long name and keeps the full value in a tooltip", () => {
    const long = "demo-agent-with-an-extremely-long-key-name-that-would-break-the-layout";
    render(<ActorTag kind="agent" name={long} />);
    const name = screen.getByText(long);
    expect(name.className).toContain("truncate");
    expect(name.getAttribute("title")).toBe(long);
  });

  it("renders markup in a name as text", () => {
    const evil = "<img src=x onerror=alert(1)>";
    const { container } = render(<ActorTag kind="agent" name={evil} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText(evil)).toBeTruthy();
  });

  it("maps API actors to tags and treats unknown kinds as anonymous with their kind as the label", () => {
    expect(toActorTag({ kind: "operator", subject: "sub-1" })).toEqual({
      kind: "operator",
      name: "sub-1",
    });
    expect(toActorTag({ kind: "agent", keyId: "k1" })).toEqual({ kind: "agent", name: "k1" });
    expect(toActorTag({ kind: "anonymous" })).toEqual({ kind: "anonymous", name: undefined });
    expect(toActorTag({ kind: "system" })).toEqual({ kind: "anonymous", name: "system" });
    expect(toActorTag(null)).toEqual({ kind: "anonymous", name: undefined });
  });

  it("shows an operator's display name and an agent key's label when known (spec 099 D5)", () => {
    expect(toActorTag({ kind: "operator", subject: "sub-1", name: "Ada Example" })).toEqual({
      kind: "operator",
      name: "Ada Example",
    });
    expect(toActorTag({ kind: "operator", subject: "sub-1", name: "" }).name).toBe("sub-1");
    expect(toActorTag({ kind: "agent", keyId: "k1", label: "ci-bot" })).toEqual({
      kind: "agent",
      name: "ci-bot",
    });
  });
});
