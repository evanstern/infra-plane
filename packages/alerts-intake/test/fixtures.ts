// Fixture loader. Payloads are invented; hosts use example.internal.
import { readFileSync } from "node:fs";

export const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

/** More alerts than one request may carry (the "oversize" fixture of the intake bound). */
export const oversizeGeneric = (): unknown => ({
  alerts: Array.from({ length: 101 }, (_, i) => ({
    id: `a${i}`,
    status: "firing",
    name: `Alert ${i}`,
  })),
});
export const oversizeAlertmanager = (): unknown => ({
  version: "4",
  alerts: Array.from({ length: 101 }, (_, i) => ({
    status: "firing",
    labels: { alertname: `Alert${i}` },
  })),
});
