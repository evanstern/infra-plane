// The discovery action family (spec 129, ADR-0120): `network.scan` runs one approved scan of a subnet
// on the configured allow list, `device.adopt` writes a catalog entry for an unknown device and marks
// it adopted, `device.ignore` hides it until its fingerprint changes. A scan sends probes, so only an
// operator applies it; the plan preview names the subnet, the probes and the expected traffic. The
// fingerprint of a scan is its subnet, probes and adapter instance; of a device, its state, its
// fingerprint and the adoption it plans, so a device that changed since the plan is drift.
import { createHash } from "node:crypto";
import {
  type DeployPreview,
  type DeviceAdoptParams,
  type DeviceIgnoreParams,
  type DiscoveryFingerprint,
  deviceAdoptParamsSchema,
  deviceIgnoreParamsSchema,
  networkScanParamsSchema,
  SCAN_MAX_PREFIX_DEFAULT,
  type ScanProbe,
} from "@infra-plane/contracts";
import type { Actor } from "../domain/audit.js";
import { parseCidr } from "../domain/discovery.js";
import { discoveryDriftFields, type PlanFingerprint } from "../domain/fingerprint.js";
import {
  type DiscoveryPlanTarget,
  GateError,
  isDiscoveryTarget,
  isGateError,
  newStep,
  type PlanRecord,
  type PlanStep,
} from "../domain/plan.js";
import { redactSecrets } from "../domain/redact.js";
import type { DiscoveryService } from "./discovery/service.js";
import type {
  ActionFamily,
  GateKit,
  PlanInput,
  PlannedChange,
  TargetCounterRef,
} from "./gate-family.js";
import { storeResultLine } from "./gate-family.js";

export interface DiscoveryGateOptions {
  readonly discovery: Pick<
    DiscoveryService,
    "scanTarget" | "runScan" | "device" | "deviceHash" | "adopt" | "ignore" | "catalogNameTaken"
  >;
}

const sha = (text: string): string => createHash("sha256").update(text).digest("hex");

const counterRef = (subject: "scan" | "device", key: string): TargetCounterRef => ({
  id: `urn:infra-plane:target-counter:discovery:${subject}:${encodeURIComponent(key)}`,
  target: { kind: "discovery", subject, key },
});

/** Samples sent per probe, for the plan's traffic estimate (nmap defaults). */
const hostsIn = (cidr: string): number => {
  const c = parseCidr(cidr);
  return c === null ? 0 : 2 ** (32 - c.prefix);
};

/** The operator who planned it signs the catalog write; a plan an agent made is written as the gate. */
const writerOf = (plan: PlanRecord): Actor =>
  plan.requestedBy.kind === "operator"
    ? plan.requestedBy
    : { kind: "operator", subject: "discovery", issuer: "infra-plane" };

export const createDiscoveryFamily = (kit: GateKit, opts: DiscoveryGateOptions): ActionFamily => {
  const { discovery } = opts;

  const targetOf = (plan: PlanRecord): DiscoveryPlanTarget => {
    if (!isDiscoveryTarget(plan.target)) throw new Error(`plan ${plan.id} is not a discovery plan`);
    return plan.target;
  };

  const fp = async (
    subject: "scan" | "device",
    key: string,
    hash: string,
  ): Promise<DiscoveryFingerprint> => ({
    discoveryHash: hash,
    subject,
    targetCounter: await kit.readCounter(counterRef(subject, key)),
  });

  const scanHash = (subnet: string, probes: readonly string[], instance: string): string =>
    sha(`scan|${subnet}|${[...probes].sort().join(",")}|${instance}`);

  const finish = async (
    plan: PlanRecord,
    step: PlanStep,
    status: PlanStep["status"],
    message: string,
  ): Promise<PlanStep["status"]> => {
    const line = redactSecrets(message).slice(0, 500);
    await storeResultLine(kit, plan, step, `discovery:${plan.id}`, line);
    await kit.setStep(plan.id, step.index, {
      status,
      taskRef: `discovery:${plan.id}`,
      endedAt: kit.iso(),
      message: line,
    });
    return status;
  };

  const planScan = async (input: PlanInput): Promise<PlannedChange> => {
    const parsed = networkScanParamsSchema.safeParse(input.params ?? {});
    if (!parsed.success) {
      throw new GateError(
        "bad-input",
        "network.scan takes params.subnet (a CIDR) and optional params.probes",
      );
    }
    const { subnet } = parsed.data;
    const target = discovery.scanTarget(subnet);
    if (target === null) {
      throw new GateError(
        "bad-input",
        "that subnet is not on the scan allow list; list it in IP_DISCOVERY_FILE (docs/discovery.md)",
      );
    }
    const probes: readonly ScanProbe[] = parsed.data.probes ?? target.subnet.probes;
    const extra = probes.filter((p) => !target.subnet.probes.includes(p));
    if (extra.length > 0) {
      throw new GateError(
        "bad-input",
        `the allow list does not offer the probe ${extra[0]} for that subnet`,
      );
    }
    const hosts = hostsIn(subnet);
    const counter = await kit.ensureCounter(counterRef("scan", subnet));
    const text = [
      `subnet: ${subnet} (${hosts} addresses; the largest allowed is a /${SCAN_MAX_PREFIX_DEFAULT} unless configured)`,
      `probes: ${probes.join(", ")}`,
      `scan instance: ${target.subnet.instance} (${target.port.kind})`,
      `expected traffic: ${probes.includes("ping") ? `one ping probe per address (${hosts} hosts)` : ""}${
        probes.includes("ping") && probes.includes("tcp-top") ? "; " : ""
      }${probes.includes("tcp-top") ? "a TCP connection attempt to each configured port of every host that answers" : ""}. Other people's security tools may notice it.`,
    ].join("\n");
    const preview: DeployPreview = {
      kind: "network-scan",
      ok: true,
      text,
      error: null,
      truncated: false,
    };
    return {
      target: { kind: "discovery", subject: "scan", key: subnet, name: subnet, vmid: null },
      vmid: null,
      params: { subnet, probes: [...probes] },
      steps: [
        newStep(0, "network.scan", {
          subnet,
          probes: [...probes],
          instance: target.subnet.instance,
        }),
      ],
      fingerprint: {
        discoveryHash: scanHash(subnet, probes, target.subnet.instance),
        subject: "scan",
        targetCounter: counter,
      },
      destructive: false,
      brief: {
        title: `Scan ${subnet}`,
        sentence: `Probes the addresses of ${subnet} and merges what answers into the device list.`,
        facts: [
          { label: "Network", value: subnet, detail: `${hosts} addresses` },
          {
            label: "Probes",
            value: probes
              .map((x) =>
                x === "ping" ? "A ping to each address" : "A TCP attempt on the configured ports",
              )
              .join("; "),
          },
          { label: "Scanner", value: target.subnet.instance, detail: target.port.kind },
          {
            label: "Sends",
            value: "Traffic onto the network; others' security tools may notice it",
          },
          { label: "Changes", value: "Nothing on any host" },
        ],
      },
      expectedResult: `The ${target.port.kind} scan instance probes ${subnet} with ${probes.join(" and ")} and merges what answers into the device list. It sends traffic onto the network; nothing is changed on any host.`,
      previews: [preview],
    };
  };

  const planDevice = async (input: PlanInput, adopt: boolean): Promise<PlannedChange> => {
    const parsed = adopt
      ? deviceAdoptParamsSchema.safeParse(input.params ?? {})
      : deviceIgnoreParamsSchema.safeParse(input.params ?? {});
    if (!parsed.success) {
      throw new GateError(
        "bad-input",
        adopt
          ? "device.adopt takes params.key, params.name (a catalog name), params.purpose and optional params.placementHost"
          : "device.ignore takes params.key and an optional params.reason",
      );
    }
    const params = parsed.data as DeviceAdoptParams & DeviceIgnoreParams;
    const device = await discovery.device(params.key);
    if (device === null) throw new GateError("not-found", "no such device");
    if (device.state === "adopted")
      throw new GateError("precheck-failed", "that device is already adopted");
    if (!adopt && device.state === "ignored") {
      throw new GateError("precheck-failed", "that device is already ignored");
    }
    if (adopt) {
      const taken = await discovery.catalogNameTaken(params.name);
      if (taken === true) {
        throw new GateError(
          "catalog.conflict",
          `the catalog already has an entry named ${params.name}`,
        );
      }
    }
    const baseHash = await discovery.deviceHash(params.key);
    if (baseHash === null) throw new GateError("not-found", "no such device");
    const label = device.name ?? device.hostname ?? device.ip ?? device.mac ?? device.key;
    const counter = await kit.ensureCounter(counterRef("device", params.key));
    const hash = sha(
      `${adopt ? "adopt" : "ignore"}|${baseHash}|${adopt ? `${params.name}|${params.purpose}|${params.placementHost ?? ""}` : ""}`,
    );
    return {
      target: { kind: "discovery", subject: "device", key: params.key, name: label, vmid: null },
      vmid: null,
      params: { ...params },
      steps: [newStep(0, adopt ? "device.adopt" : "device.ignore", { key: params.key })],
      fingerprint: { discoveryHash: hash, subject: "device", targetCounter: counter },
      destructive: false,
      brief: adopt
        ? {
            title: `Adopt ${label} as ${params.name}`,
            sentence: `Writes a catalog entry named ${params.name} for ${label}, so it becomes a known device.`,
            facts: [
              { label: "Device", value: label, detail: device.mac ?? params.key },
              { label: "Catalog name", value: params.name },
              { label: "Purpose", value: params.purpose },
              { label: "Placed on", value: params.placementHost ?? params.name },
              { label: "Changes", value: "Nothing on the device" },
            ],
          }
        : {
            title: `Ignore ${label}`,
            sentence: `Hides ${label} from the Inbox until its fingerprint changes.`,
            facts: [
              { label: "Device", value: label, detail: device.mac ?? params.key },
              { label: "Hidden from", value: "The Inbox and the Unadopted group" },
              { label: "Comes back when", value: "Its MAC or open ports change" },
              ...(params.reason ? [{ label: "Reason", value: params.reason }] : []),
              { label: "Changes", value: "Nothing on the device" },
            ],
          },
      expectedResult: adopt
        ? `A catalog entry named ${params.name} is written (placed on host ${params.placementHost ?? params.name}) and ${label} becomes a known device. Nothing is changed on the device.`
        : `${label} is hidden from the Inbox and the Unadopted group until its fingerprint (its MAC and, once scanned, its open ports) changes.`,
    };
  };

  return {
    noun: "device",
    owns: (action) =>
      action === "network.scan" || action === "device.adopt" || action === "device.ignore",

    plan(input) {
      if (input.vmid !== undefined || input.host !== undefined || input.workloadId !== undefined) {
        throw new GateError("bad-input", `${input.action} takes params only`);
      }
      return input.action === "network.scan"
        ? planScan(input)
        : planDevice(input, input.action === "device.adopt");
    },

    counterOf(plan) {
      const t = targetOf(plan);
      return counterRef(t.subject, t.key);
    },

    async currentFingerprint(plan): Promise<PlanFingerprint | null> {
      const t = targetOf(plan);
      if (t.subject === "scan") {
        const target = discovery.scanTarget(t.key);
        if (target === null) return null;
        const probes = ((plan.params.probes as readonly string[] | undefined) ?? []).slice();
        return fp("scan", t.key, scanHash(t.key, probes, target.subnet.instance));
      }
      const base = await discovery.deviceHash(t.key);
      if (base === null) return null;
      const p = plan.params as Partial<DeviceAdoptParams>;
      const adopt = plan.action === "device.adopt";
      return fp(
        "device",
        t.key,
        sha(
          `${adopt ? "adopt" : "ignore"}|${base}|${adopt ? `${p.name ?? ""}|${p.purpose ?? ""}|${p.placementHost ?? ""}` : ""}`,
        ),
      );
    },

    driftFields: (planned, current) =>
      discoveryDriftFields(planned as DiscoveryFingerprint, current as DiscoveryFingerprint | null),

    async runStep(plan, step) {
      const t = targetOf(plan);
      await kit.setStep(plan.id, step.index, { status: "running", startedAt: kit.iso() });
      try {
        if (plan.action === "network.scan") {
          const probes = (plan.params.probes as ScanProbe[] | undefined) ?? [];
          const target = discovery.scanTarget(t.key);
          if (target === null)
            return finish(
              plan,
              step,
              "failed",
              "the subnet is no longer on the allow list; nothing was sent",
            );
          const res = await discovery.runScan({
            planId: plan.id,
            subnet: t.key,
            probes,
            instance: target.subnet.instance,
            deadline: new Date(kit.clock().getTime() + kit.stepDeadlineMs),
          });
          return finish(
            plan,
            step,
            "succeeded",
            `scanned ${t.key}: ${res.found} address${res.found === 1 ? "" : "es"} answered, ${res.newDevices} new device${res.newDevices === 1 ? "" : "s"}`,
          );
        }
        if (plan.action === "device.adopt") {
          const params = deviceAdoptParamsSchema.parse(plan.params);
          const view = await discovery.adopt(writerOf(plan), params);
          return finish(
            plan,
            step,
            "succeeded",
            `adopted ${view.name ?? view.key}; catalog entry ${params.name} written`,
          );
        }
        const params = deviceIgnoreParamsSchema.parse(plan.params);
        await discovery.ignore(plan.requestedBy, params);
        return finish(
          plan,
          step,
          "succeeded",
          `ignored ${t.name}; it returns if its fingerprint changes`,
        );
      } catch (e) {
        if (isGateError(e)) {
          const conflict = e.code === "catalog.conflict";
          return finish(
            plan,
            step,
            e.code === "unreachable" ? "unknown" : "failed",
            conflict ? "the catalog entry changed or exists; plan the adoption again" : e.message,
          );
        }
        return finish(plan, step, "unknown", `the step did not report a result: ${kit.errText(e)}`);
      }
    },
  };
};
