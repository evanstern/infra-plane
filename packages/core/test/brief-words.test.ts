import { describe, expect, it } from "vitest";
import { wordsBackup, wordsDuration, wordsSize, wordsTime } from "../src/app/brief-words.js";

describe("brief words", () => {
  it("writes a time on the wall clock of the zone", () => {
    const at = new Date("2026-12-15T02:00:00Z");
    expect(wordsTime(at, "UTC")).toBe("Tue 15 Dec, 02:00");
    expect(wordsTime(at, "Asia/Tokyo")).toBe("Tue 15 Dec, 11:00");
    expect(wordsTime(at)).toBe("Tue 15 Dec, 02:00");
  });

  it("writes sizes in decimal units with one decimal", () => {
    expect(wordsSize(18.4e9)).toBe("18.4 GB");
    expect(wordsSize(512e6)).toBe("512.0 MB");
    expect(wordsSize(3000)).toBe("3.0 KB");
    expect(wordsSize(12)).toBe("12 B");
  });

  it("writes durations in words", () => {
    expect(wordsDuration(45_000)).toBe("45 s");
    expect(wordsDuration(11 * 60_000 + 42_000)).toBe("12 min");
    expect(wordsDuration(12 * 60_000, { about: true })).toBe("about 12 min");
    expect(wordsDuration(65 * 60_000)).toBe("1 h 5 min");
    expect(wordsDuration(2 * 3600_000)).toBe("2 h");
  });

  it("writes a backup as its time and size", () => {
    const at = new Date("2026-12-15T02:00:00Z");
    expect(wordsBackup(at, 18.4e9)).toBe("Tue 15 Dec, 02:00 · 18.4 GB");
    expect(wordsBackup(at, null)).toBe("Tue 15 Dec, 02:00");
  });
});
