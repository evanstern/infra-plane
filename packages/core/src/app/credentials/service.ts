// The credential service (spec 115, ADR-0101): the gate's one door to the brokers. It picks the
// broker for a target kind, issues for one apply, records the id (never the value) on a
// `credential` record, revokes when the apply ends, and keeps the ids whose revoke failed for the
// retry job. A broker that does not mint (the static default) is not asked: the apply keeps using
// the secret its adapter was configured with, exactly as before (SC1).
import type {
  CredentialAdapterRow,
  CredentialKind,
  CredentialRow,
  CredentialsView,
} from "@infra-plane/contracts";
import { newId } from "../../domain/ids.js";
import { redactSecrets } from "../../domain/redact.js";
import type {
  CredentialBrokerPort,
  CredentialRequest,
  IssuedCredential,
} from "../../ports/credential-broker.js";
import { isPortError } from "../../ports/errors.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { AuditService } from "../audit-service.js";

/** A broker with the name of the root source it reads, for the settings page (names only). */
export interface BrokerEntry {
  readonly broker: CredentialBrokerPort;
  readonly root: { readonly source: string; readonly name: string } | null;
}

export interface CredentialRecord extends StoredRecord {
  readonly credentialId: string;
  readonly kind: CredentialKind;
  readonly adapter: string;
  readonly planId: string | null;
  readonly purpose: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
  /** True from issue until the credential is revoked or has expired; the retry job reads it. */
  readonly open: boolean;
  readonly attempts: number;
  /** A fixed word for the last failure, never a message from the target. */
  readonly lastError: string | null;
}

/** The issue failed; nothing was created. The message holds no value. */
export class CredentialsUnavailableError extends Error {
  readonly code = "credentials.unavailable";
  constructor(message: string) {
    super(message);
    this.name = "CredentialsUnavailableError";
  }
}

export interface IssueInput {
  readonly kind: CredentialKind;
  readonly request: CredentialRequest;
}

export interface CredentialService {
  /** True when the kind's broker mints a credential per action. */
  mints(kind: CredentialKind): boolean;
  /**
   * Issues a credential for one action, or null when the kind's broker does not mint. Throws
   * CredentialsUnavailableError when it should have and could not.
   */
  issue(input: IssueInput): Promise<IssuedCredential | null>;
  /** Revokes after the action; never throws. A failure is audited and left for the retry job. */
  revoke(credential: IssuedCredential, planId: string | null): Promise<void>;
  /** The retry job's body: tries every open revoke once. */
  retryRevocations(): Promise<{
    checked: number;
    revoked: number;
    failed: number;
    expired: number;
  }>;
  view(limit?: number): Promise<CredentialsView>;
}

export interface CredentialServiceOptions {
  readonly store: RecordStorePort;
  readonly audit: AuditService;
  readonly clock: () => Date;
  readonly brokers: readonly BrokerEntry[];
  /** Per-call bound for issue and revoke. Default 15 s. */
  readonly callTimeoutMs?: number;
}

export const RECENT_CREDENTIALS = 20;

const errorWord = (e: unknown): string => (isPortError(e) ? e.code.toLowerCase() : "error");

export const createCredentialService = (opts: CredentialServiceOptions): CredentialService => {
  const { store, audit, clock } = opts;
  const timeoutMs = opts.callTimeoutMs ?? 15_000;
  const byKind = new Map(opts.brokers.map((b) => [b.broker.kind, b] as const));
  const deadline = (): Date => new Date(Date.now() + timeoutMs);
  const recordId = (kind: CredentialKind, id: string) => `credential:${kind}:${id}`;

  const put = async (rec: CredentialRecord, prev: CredentialRecord | null): Promise<void> => {
    if (prev) await store.compareAndSet("credential", prev.id, prev.version, rec);
    else await store.put("credential", rec);
  };

  const auditFailure = (
    kind: CredentialKind,
    credentialId: string,
    planId: string | null,
    reason: string,
  ) =>
    audit
      .record({
        actor: { kind: "system" },
        surface: "system",
        tool: "credentials.revoke_failed",
        kind: "change",
        target: { kind, credentialId },
        planId,
        outcome: "failed",
        reason,
      })
      .catch(() => undefined);

  const stateOf = (r: CredentialRecord, now: Date): CredentialRow["state"] =>
    r.revokedAt !== null
      ? "revoked"
      : r.lastError !== null && Date.parse(r.expiresAt) > now.getTime()
        ? "revoke_failed"
        : Date.parse(r.expiresAt) <= now.getTime()
          ? "expired"
          : "issued";

  const service: CredentialService = {
    mints: (kind) => byKind.get(kind)?.broker.capabilities().mints === true,

    async issue({ kind, request }) {
      const entry = byKind.get(kind);
      if (!entry || !entry.broker.capabilities().mints) return null;
      const { broker } = entry;
      let credential: IssuedCredential;
      try {
        credential = await broker.issue(request, deadline());
      } catch (e) {
        // The adapter's message holds no value by contract; scrub anyway before it travels.
        throw new CredentialsUnavailableError(
          `the ${kind} credential broker could not issue a credential (${errorWord(e)}): ${redactSecrets(
            e instanceof Error ? e.message : "",
          )}`.replace(/:\s*$/, ""),
        );
      }
      const now = clock();
      const rec: CredentialRecord = {
        id: recordId(kind, credential.id),
        version: 1,
        createdAt: now,
        credentialId: credential.id,
        kind,
        adapter: broker.name,
        planId: request.planId,
        purpose: request.purpose,
        issuedAt: now.toISOString(),
        expiresAt: credential.expiresAt.toISOString(),
        revokedAt: null,
        open: true,
        attempts: 0,
        lastError: null,
      };
      try {
        await store.put("credential", rec);
      } catch {
        // No record means no retry and no list: end the credential and fail closed.
        await broker.revoke(credential.id, deadline()).catch(() => undefined);
        throw new CredentialsUnavailableError("the credential record could not be written");
      }
      return credential;
    },

    async revoke(credential, planId) {
      const entry = byKind.get(credential.kind);
      const existing = await store
        .get<CredentialRecord>("credential", recordId(credential.kind, credential.id))
        .catch(() => null);
      if (!entry) return;
      try {
        await entry.broker.revoke(credential.id, deadline());
      } catch (e) {
        const word = errorWord(e);
        if (existing) {
          await put(
            {
              ...existing,
              version: existing.version + 1,
              attempts: existing.attempts + 1,
              lastError: word,
            },
            existing,
          ).catch(() => undefined);
        }
        await auditFailure(credential.kind, credential.id, planId, `revoke failed (${word})`);
        return;
      }
      if (existing) {
        await put(
          {
            ...existing,
            version: existing.version + 1,
            revokedAt: clock().toISOString(),
            open: false,
            lastError: null,
          },
          existing,
        ).catch(() => undefined);
      }
    },

    async retryRevocations() {
      const out = { checked: 0, revoked: 0, failed: 0, expired: 0 };
      let cursor: string | undefined;
      do {
        const page = await store.query<CredentialRecord>(
          "credential",
          { where: { open: true } },
          { limit: 100, ...(cursor ? { cursor } : {}) },
        );
        for (const rec of page.items) {
          out.checked++;
          const now = clock();
          if (Date.parse(rec.expiresAt) <= now.getTime()) {
            // The target ended it by itself; nothing is left to revoke.
            out.expired++;
            await put({ ...rec, version: rec.version + 1, open: false }, rec).catch(
              () => undefined,
            );
            continue;
          }
          const entry = byKind.get(rec.kind);
          if (!entry) continue;
          try {
            await entry.broker.revoke(rec.credentialId, deadline());
            out.revoked++;
            await put(
              {
                ...rec,
                version: rec.version + 1,
                revokedAt: now.toISOString(),
                open: false,
                lastError: null,
              },
              rec,
            ).catch(() => undefined);
          } catch (e) {
            out.failed++;
            const word = errorWord(e);
            await put(
              { ...rec, version: rec.version + 1, attempts: rec.attempts + 1, lastError: word },
              rec,
            ).catch(() => undefined);
            await auditFailure(
              rec.kind,
              rec.credentialId,
              rec.planId,
              `revoke retry failed (${word})`,
            );
          }
        }
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return out;
    },

    async view(limit = RECENT_CREDENTIALS) {
      const now = clock();
      const adapters: CredentialAdapterRow[] = opts.brokers.map(({ broker, root }) => ({
        kind: broker.kind,
        adapter: broker.name,
        mints: broker.capabilities().mints,
        rootSource: root?.source ?? null,
        rootName: root?.name ?? null,
      }));
      const page = await store.query<CredentialRecord>("credential", {}, { limit });
      const recent: CredentialRow[] = page.items.map((r) => ({
        id: r.credentialId,
        kind: r.kind,
        adapter: r.adapter,
        planId: r.planId,
        purpose: r.purpose,
        issuedAt: r.issuedAt,
        expiresAt: r.expiresAt,
        revokedAt: r.revokedAt,
        state: stateOf(r, now),
      }));
      return { adapters, recent, readAt: now.toISOString() };
    },
  };
  return service;
};

export const newCredentialRequestId = (): string => newId("credential-request");
