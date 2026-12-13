// The audit span export (spec 123, ADR-0111): the service over the record store, with the two
// exporters as builders. A header's value is named by reference (an environment variable or a
// file) and read when a batch is sent, so a rotated secret is picked up and no value is stored,
// logged or returned. The `fake` adapter keeps spans in memory, for tests and the demo.
import { readFileSync } from "node:fs";
import { createFakeAuditExporter, type FakeAuditExporter } from "@infra-plane/audit-export-fake";
import { createOtlpHttpExporter, type OtlpHeader } from "@infra-plane/audit-export-otlp";
import type { AuditExportHeader } from "@infra-plane/contracts";
import {
  type AuditExporterBuilder,
  type AuditExportService,
  createAuditExportService,
  type RecordStorePort,
} from "@infra-plane/core";
import type { Config } from "./config.js";

export type SecretReader = (header: AuditExportHeader) => string | null;

/** The value a reference names now, or null when the variable is unset or the file unreadable. */
export const secretReaderOf =
  (env: Readonly<Record<string, string | undefined>>): SecretReader =>
  (h) => {
    let raw: string | undefined;
    if (h.env !== undefined) raw = env[h.env];
    else if (h.file !== undefined) {
      try {
        raw = readFileSync(h.file, "utf8").split(/\r?\n/, 1)[0];
      } catch {
        raw = undefined;
      }
    }
    const value = raw?.trim();
    return value ? `${h.prefix ?? ""}${value}` : null;
  };

export interface BuiltAuditExport {
  readonly service: AuditExportService;
  /** The in-memory exporter behind `adapter: fake`; the demo and tests read what it was sent. */
  readonly fake: FakeAuditExporter;
}

export const buildAuditExport = (deps: {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly config: Pick<Config, "auditExport">;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly fetch?: typeof fetch;
}): BuiltAuditExport => {
  const read = secretReaderOf(deps.env ?? process.env);
  const fake = createFakeAuditExporter();
  const build: AuditExporterBuilder = (cfg) => {
    if (cfg.adapter === "fake") return fake;
    const headers: OtlpHeader[] = cfg.headers.map((h) => ({
      name: h.name,
      reference: h.env !== undefined ? `env:${h.env}` : `file:${h.file}`,
      resolve: () => read(h),
    }));
    return createOtlpHttpExporter({
      endpoint: cfg.endpoint as string,
      headers,
      resource: { serviceName: cfg.serviceName },
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
    });
  };
  const service = createAuditExportService({
    store: deps.store,
    clock: deps.clock,
    file: deps.config.auditExport.file,
    content: deps.config.auditExport.content,
    build,
    headerSet: (h) => read(h) !== null,
  });
  return { service, fake };
};
