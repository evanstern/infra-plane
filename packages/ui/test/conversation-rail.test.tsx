import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import {
  ConversationRail,
  ConversationRailDialog,
  type RailItem,
  type RailLinkProps,
} from "../src/components/ds/conversation-rail";

const items: RailItem[] = [
  {
    id: "c1",
    href: "/ask/c1",
    title: "Why did vm-example-01 restart?",
    age: "Today",
    turns: "1 turn",
  },
  { id: "c2", href: "/ask/c2", title: "Backup schedule", age: "Yesterday", turns: "3 turns" },
];
const link = ({ href, children, ...rest }: RailLinkProps) => (
  <a href={href} {...rest}>
    {children}
  </a>
);
const rail = (over: Partial<React.ComponentProps<typeof ConversationRail>> = {}) => (
  <ConversationRail
    items={items}
    currentId="c1"
    newHref="/ask"
    allHref="/conversations"
    renderLink={link}
    {...over}
  />
);

describe("ConversationRail", () => {
  it("is a labelled navigation landmark", () => {
    render(rail());
    expect(screen.getByRole("navigation", { name: "Conversation history" })).toBeTruthy();
  });

  it("lists each conversation as a link with its question, age and turn count", () => {
    render(rail());
    const first = screen.getByRole("link", { name: /Why did vm-example-01 restart\?/ });
    expect(first.getAttribute("href")).toBe("/ask/c1");
    expect(first.textContent).toContain("Today, 1 turn");
    expect(screen.getByRole("link", { name: /Backup schedule/ }).textContent).toContain(
      "Yesterday, 3 turns",
    );
  });

  it("marks only the current conversation", () => {
    render(rail());
    expect(screen.getByRole("link", { name: /Why did vm/ }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(screen.getByRole("link", { name: /Backup/ }).getAttribute("aria-current")).toBeNull();
  });

  it("marks none when the conversation is new", () => {
    const { container } = render(rail({ currentId: null }));
    expect(container.querySelector("[aria-current]")).toBeNull();
  });

  it("links to a new conversation and to all conversations", () => {
    render(rail());
    expect(screen.getByRole("link", { name: "New conversation" }).getAttribute("href")).toBe(
      "/ask",
    );
    expect(screen.getByRole("link", { name: "All conversations" }).getAttribute("href")).toBe(
      "/conversations",
    );
  });

  it("shows a short error line and keeps the links when the list failed", () => {
    render(rail({ items: [], error: "Conversations could not be loaded." }));
    expect(screen.getByText("Conversations could not be loaded.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "New conversation" })).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("says so when there are none", () => {
    render(rail({ items: [] }));
    expect(screen.getByText("No conversations yet.")).toBeTruthy();
  });
});

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <ConversationRailDialog open={open} onOpenChange={setOpen}>
      {rail()}
    </ConversationRailDialog>
  );
}

describe("ConversationRailDialog", () => {
  it("opens from its labelled button, closes on Escape and returns focus to the button", async () => {
    render(<Harness />);
    const button = screen.getByRole("button", { name: "Conversations" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(button);
    const dialog = await screen.findByRole("dialog", { name: "Conversations" });
    expect(dialog.querySelector("[data-slot=conversation-rail]")).not.toBeNull();
    // Focus moves inside the dialog.
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(button);
  });

  it("keeps focus inside while open", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Conversations" }));
    const dialog = await screen.findByRole("dialog");
    for (let i = 0; i < 12; i++) {
      await userEvent.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });
});
