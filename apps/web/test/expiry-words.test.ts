// Spec 159: the Expiry report in words.
import { describe, expect, it } from "vitest";
import {
  expirySentence,
  itemNeedsYou,
  itemWords,
  sortedItems,
  tunnelNeedsYou,
  tunnelWords,
} from "../app/lib/expiry-words";
import { expiryReport, item, tunnel } from "./expiry-fixtures";

const NOW = Date.parse("2026-12-11T12:00:00Z");

describe("itemWords", () => {
  it("says when an item ends, and how long ago one ended", () => {
    expect(itemWords(item())).toBe("Expires in 5 days, on 2026-12-17.");
    expect(itemWords(item({ daysLeft: 0 }))).toBe("Expires in less than a day, on 2026-12-17.");
    expect(itemWords(item({ state: "expired", daysLeft: -2 }))).toBe("Expired 2 days ago.");
    expect(itemWords(item({ state: "expired", daysLeft: 0 }))).toBe("Expired today.");
  });
  it("says when the last read failed", () => {
    expect(itemWords(item({ stale: true, error: "timeout" }))).toBe(
      "Expires in 5 days, on 2026-12-17. Its source timed out, so this is the last good read.",
    );
  });
});

describe("tunnelWords", () => {
  it("says down with when it was last seen, never seen, and up", () => {
    expect(tunnelWords(tunnel(), NOW)).toBe("Down. Last seen 50m ago.");
    expect(tunnelWords(tunnel({ lastSeen: null, state: "silent" }), NOW)).toBe("Never seen.");
    expect(tunnelWords(tunnel({ state: "up", online: true }), NOW)).toBe("Up.");
  });
});

describe("what needs you", () => {
  it("is the items inside their window or expired, and tunnels that are not up", () => {
    expect(itemNeedsYou(item())).toBe(true);
    expect(itemNeedsYou(item({ state: "expired" }))).toBe(true);
    expect(itemNeedsYou(item({ state: "valid" }))).toBe(false);
    expect(tunnelNeedsYou(tunnel())).toBe(true);
    expect(tunnelNeedsYou(tunnel({ state: "up" }))).toBe(false);
  });
  it("sorts the items soonest first", () => {
    expect(sortedItems(expiryReport()).map((i) => i.subject)).toEqual([
      "old.example.internal:443",
      "wiki.example.internal:443",
      "docker-example-01",
      "example.internal",
    ]);
  });
  it("counts items and tunnels in the sentence", () => {
    expect(expirySentence(expiryReport())).toBe("1 of 5 items are not due soon. 4 need you.");
    expect(expirySentence(expiryReport({ items: [], tunnels: [] }))).toBe("No items yet.");
  });
});
