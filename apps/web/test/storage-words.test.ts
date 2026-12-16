// Spec 159: the Storage report in words.
import { describe, expect, it } from "vitest";
import { subjectView } from "../app/lib/storage";
import { storageNeeds, storageSentence, storageWords } from "../app/lib/storage-words";
import { report } from "./storage-fixtures";

const views = report().subjects.map(subjectView);
const [media, scratch, volume, disk] = views;
if (!media || !scratch || !volume || !disk) throw new Error("fixture");
const DOWN = new Set(["nas-b"]);

describe("storageWords", () => {
  it("says a full store is full, and a filling one when it fills", () => {
    expect(storageWords(volume, DOWN)).toBe("Full: use is at or over the limit.");
    expect(storageWords(media, DOWN)).toBe("Fills around 2026-12-21.");
  });
  it("says so when the instance cannot be reached", () => {
    expect(storageWords(scratch, DOWN)).toBe(
      "Its storage instance nas-b cannot be reached. Showing its last read.",
    );
  });
  it("is empty for a store with room and for one with too little history", () => {
    expect(storageWords(disk, DOWN)).toBe("");
  });
});

describe("storageNeeds", () => {
  it("holds full, filling and unreachable subjects, the worst first", () => {
    expect(storageNeeds(views, DOWN).map((v) => v.key)).toEqual([
      "volume:nas-a/volume_1",
      "share:nas-a/media",
      "share:nas-b/scratch",
    ]);
  });
});

describe("storageSentence", () => {
  it("counts the stores with room", () => {
    expect(storageSentence(views, 3)).toBe("1 of 4 stores have room. 3 need you.");
    expect(storageSentence(views.slice(3), 0)).toBe("1 of 1 store has room. Nothing needs you.");
    expect(storageSentence([], 0)).toBe("No stores yet.");
  });
});
