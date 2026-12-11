// The services the MCP surface reads, as this package's own interface (spec 027, FR-004). The
// composition root builds one services object and hands it to createMcpHandler; the MCP package
// constructs no adapter and reads no environment. The server's AppServices satisfies this.
import type {
  AgentKeyService,
  AuditService,
  BackupService,
  Gate,
  HypervisorPort,
  InventoryService,
  Qa,
  QaReview,
  RecordStorePort,
  TimelineService,
} from "@infra-plane/core";

export interface McpServices {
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
  readonly timeline: TimelineService;
}
