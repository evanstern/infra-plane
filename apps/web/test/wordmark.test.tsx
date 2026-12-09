import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Wordmark } from "../app/components/ds/wordmark";

describe("Wordmark", () => {
  it("is one image named infra-plane, with two planes and the name", () => {
    const { container } = render(<Wordmark />);
    expect(screen.getByRole("img", { name: "infra-plane" })).toBeTruthy();
    expect(container.querySelectorAll("[data-slot=wordmark-mark] path")).toHaveLength(2);
    expect(container.textContent).toBe("infra-plane");
  });

  it("colours the planes from the brand tokens so both themes work", () => {
    const { container } = render(<Wordmark />);
    const fills = [...container.querySelectorAll("path")].map((p) => p.getAttribute("style"));
    expect(fills.join(" ")).toContain("var(--brand-1)");
    expect(fills.join(" ")).toContain("var(--brand-2)");
  });
});
