import { alertIntakeContract } from "@infra-plane/core/test/contract";
import { createAlertmanagerFormat, createGenericFormat } from "../src/index.js";
import { fixture, oversizeAlertmanager, oversizeGeneric } from "./fixtures.js";

alertIntakeContract("alerts-intake generic", () => ({
  format: createGenericFormat(),
  fixtures: {
    firing: { body: fixture("generic-firing.json"), name: "Disk almost full", count: 2 },
    resolved: { body: fixture("generic-resolved.json") },
    malformed: [
      {},
      { alerts: [] },
      { alerts: [{ status: "firing" }] },
      { alerts: [{ name: "x", status: "weird" }] },
      { alerts: [{ name: "x", status: "firing", severity: "meh" }] },
      { alerts: [{ name: "x", status: "firing", labels: { a: 1 } }] },
      { alerts: [{ name: "x", status: "firing", startedAt: "yesterday-ish" }] },
      oversizeGeneric(),
    ],
  },
}));

alertIntakeContract("alerts-intake alertmanager", () => ({
  format: createAlertmanagerFormat(),
  fixtures: {
    firing: { body: fixture("alertmanager-firing.json"), name: "HighLoad", count: 2 },
    resolved: { body: fixture("alertmanager-resolved.json") },
    malformed: [
      {},
      { version: "4" },
      { version: "3", alerts: [{ status: "firing", labels: { alertname: "x" } }] },
      { version: "4", alerts: [] },
      { version: "4", alerts: [{ status: "firing", labels: {} }] },
      { version: "4", alerts: [{ status: "weird", labels: { alertname: "x" } }] },
      { version: "4", alerts: [{ status: "firing", labels: { alertname: 7 } }] },
      oversizeAlertmanager(),
    ],
  },
}));
