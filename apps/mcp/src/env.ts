// The services the MCP surface reads. The type lives in the core (spec 037: operations read it
// too); this package keeps its own name for it (spec 027, FR-004). The composition root builds
// one services object and hands it to createMcpHandler; the MCP package constructs no adapter
// and reads no environment. The server's AppServices satisfies this.
import type { OperationServices } from "@infra-plane/core";

export type McpServices = OperationServices;
