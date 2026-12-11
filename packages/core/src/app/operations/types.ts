// The capability registry's types (ADR-0022, spec 037). An Operation is one typed capability
// over the ports: a surface (MCP today) lists it, validates input against its schema, and
// invokes it through invokeOperation, which owns the audit trail. An operation never learns
// which surface called it.
import type { ErrorCode } from "@infra-plane/contracts";
import type { z } from "zod";
import type { Actor } from "../../domain/audit.js";
import type { HypervisorPort } from "../../ports/hypervisor.js";
import type { RecordStorePort } from "../../ports/record-store.js";
import type { AgentKeyService } from "../agent-keys.js";
import type { AuditService } from "../audit-service.js";
import type { BackupService } from "../backups.js";
import type { Gate } from "../gate.js";
import type { InventoryService } from "../inventory.js";
import type { Qa } from "../qa.js";
import type { QaReview } from "../qa-review.js";
import type { RuntimeInventoryService } from "../runtime-inventory.js";

/** The services operations read, as the core's own interface (was McpServices in apps/mcp). */
export interface OperationServices {
  readonly store: RecordStorePort;
  readonly hypervisor: HypervisorPort;
  readonly audit: AuditService;
  readonly clock: () => Date;
  readonly agentKeys: AgentKeyService;
  readonly inventory: InventoryService;
  readonly gate: Gate;
  readonly backups: BackupService;
  readonly qaService: Qa;
  readonly qaReview: QaReview;
  /** The workload-runtime inventory; absent when no runtime host is configured (spec 044, FR-014). */
  readonly runtime?: RuntimeInventoryService;
}

/** What an operation touches (ADR-0022 decision 5). */
export type EffectClass = "read" | "ui" | "record" | "change";

/** Behaviour hints a surface may translate (MCP maps them to tool annotations). */
export interface OperationHints {
  readonly readOnly?: boolean;
  readonly destructive?: boolean;
  readonly idempotent?: boolean;
  readonly openWorld?: boolean;
}

/** Which input or result fields form the audit target and plan link of a call. */
export interface OperationAudit<I, O> {
  /** Audit `target` for a call, for example { vmid }. */
  readonly target?: (input: I) => Readonly<Record<string, unknown>> | null;
  /** Audit `target` taken from the result, for ids the call creates. */
  readonly resultTarget?: (result: O) => Readonly<Record<string, unknown>> | null;
  /** Audit `planId` for a call. */
  readonly planId?: (input: I) => string | null;
}

/** The authenticated key behind a call, when the surface has one. */
export interface OperationCaller {
  readonly keyId: string;
  readonly keyName: string;
}

export interface OperationContext {
  readonly services: OperationServices;
  readonly actor: Actor;
  readonly caller?: OperationCaller;
}

/**
 * Thrown by an operation to refuse the call; the message becomes the surface's error text and
 * the audit reason, and `code` (a registry code) rides in the error's structured content.
 */
export class OperationRefusal extends Error {
  constructor(
    message: string,
    readonly code: ErrorCode,
    /** The human sentence for the structured content; defaults to the message. */
    readonly detail: string = message,
  ) {
    super(message);
    this.name = "OperationRefusal";
  }
}

/** A gate or Q&A refusal as an operation refusal: the same registry code the HTTP API reports. */
export const refusalOf = (err: {
  readonly code: ErrorCode;
  readonly message: string;
}): OperationRefusal => new OperationRefusal(`${err.code}: ${err.message}`, err.code, err.message);

/** A port feature: `feature` is a dotted path into that port's `capabilities()`. */
export interface Requirement {
  readonly port: string;
  readonly feature: string;
}

/**
 * How a read result becomes a cited chunk (spec 038 FR-005). The chunk's title is
 * `<operation id> · <target>`; its as-of time is `asOf(result)`, else the result's `confirmedAt`
 * when it has one, else the time of the call.
 */
export interface OperationEvidence<I, O> {
  /** What the call looked at, in a few words, for example `vm 100`. */
  readonly target: (input: I) => string;
  /** The result's own as-of time (ISO), or null when it has none. */
  readonly asOf?: (result: O) => string | null;
}

/** The as-of time of a result that carries an ISO `confirmedAt`; null when it has none. */
export const confirmedAtOf = (result: Record<string, unknown>): string | null =>
  typeof result.confirmedAt === "string" ? result.confirmedAt : null;

export interface Operation<I = unknown, O = Record<string, unknown>> {
  /** Stable id; today the MCP tool name (ADR-0022's dotted ids are a later rename). */
  readonly id: string;
  readonly title?: string;
  readonly description: string;
  readonly input: z.ZodType<I>;
  readonly output?: z.ZodType<O>;
  readonly effect: EffectClass;
  /** Port features this operation needs; all must hold for it to be offered (see resolveToolSet). */
  readonly requires?: Requirement | readonly Requirement[];
  /** Default display block for the output (ADR-0024; unset for now). */
  readonly display?: string;
  /** How the output becomes a cited chunk in the chat tool loop (spec 038); unset: not citable. */
  readonly evidence?: OperationEvidence<I, O>;
  readonly hints?: OperationHints;
  readonly audit?: OperationAudit<I, O>;
  run(ctx: OperationContext, input: I): Promise<O>;
}

// biome-ignore lint/suspicious/noExplicitAny: a registry holds operations of every input and output type
export type AnyOperation = Operation<any, any>;
