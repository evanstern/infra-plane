// Household status page wiring (spec 133): the demo's one status note. Demo only: it runs when the
// catalog is the fake one, so a real deployment never gets a note it did not write.
import type { RecordStorePort, StatusNoteRecord } from "@infra-plane/core";
import type { Config } from "./config.js";

const DEMO_NOTE_SERVICE = "shop";

/** Writes the demo's note on the shop once, so the status page shows a reason. Returns true when it wrote. */
export const seedDemoStatusNote = async (
  config: Config,
  store: RecordStorePort,
  clock: () => Date,
): Promise<boolean> => {
  if (config.catalog?.source !== "fake") return false;
  if (await store.get("status-note", DEMO_NOTE_SERVICE)) return false;
  const now = clock();
  const record: StatusNoteRecord = {
    id: DEMO_NOTE_SERVICE,
    version: 1,
    createdAt: now,
    service: DEMO_NOTE_SERVICE,
    text: "Slower than usual while the nightly update runs.",
    expiresAt: null,
    setBy: "demo seed",
    setAt: now.toISOString(),
    cleared: false,
  };
  await store.put("status-note", record);
  return true;
};
