# Architecture Decision Records

Each file records one decision: its context, the decision, and its consequences.

## Format

- File name: `NNNN-<kebab-slug>.md`, numbered in order.
- Frontmatter: `number`, `title`, `date`, `status` (Proposed, Accepted, Superseded by NNNN), `tags`.
- Sections: Context, Decision, Consequences, References.
- Never rewrite an accepted ADR. Supersede it with a new one and update the old status line.

## Index

| ADR                                                    | Title                                                                                                 | Status             |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ------------------ |
| [0001](0001-record-architecture-decisions.md)          | Record architecture decisions                                                                         | Accepted           |
| [0002](0002-public-repo-no-site-data.md)               | Public repository with no site-specific or personal data                                              | Accepted           |
| [0003](0003-build-product-layers.md)                   | Build the product layers; reuse low-level infrastructure                                              | Accepted           |
| [0004](0004-vertical-feature-slices.md)                | Deliver in vertical feature slices                                                                    | Accepted           |
| [0005](0005-ports-and-adapters.md)                     | Ports and adapters for every external system                                                          | Accepted           |
| [0006](0006-llm-provider-port.md)                      | LLM access through a provider port, with no vendor lock-in                                            | Accepted           |
| [0007](0007-query-sources-in-place.md)                 | The knowledge layer queries sources in place                                                          | Superseded by 0015 |
| [0008](0008-agent-runtime-port.md)                     | Agent-runtime port in A2A vocabulary                                                                  | Accepted           |
| [0009](0009-gate-writes-at-the-tool.md)                | Gate every write action at infra-plane's tools (amended by 0085)                                      | Accepted           |
| [0010](0010-citation-strategy.md)                      | App-owned citations with three-level validation                                                       | Accepted           |
| [0011](0011-record-ownership.md)                       | One owning store per record type, transferable by handover                                            | Accepted           |
| [0012](0012-typescript-stack.md)                       | TypeScript end to end, one process, one database                                                      | Accepted           |
| [0013](0013-oidc-sign-in.md)                           | Operators sign in with OIDC; agents use revocable keys and cannot approve                             | Accepted           |
| [0014](0014-container-deployment.md)                   | Ship an OCI image with an example Compose file                                                        | Accepted           |
| [0015](0015-context-source-port-versions.md)           | Context-source port with capabilities, deadlines and current versions                                 | Accepted           |
| [0016](0016-main-branch-image-channel.md)              | Publish an image channel that follows main                                                            | Accepted           |
| [0017](0017-native-builds-and-doc-only-skip.md)        | Build each architecture natively and skip doc-only pushes                                             | Accepted           |
| [0018](0018-chat-client-ai-sdk-ui.md)                  | Chat client on AI SDK UI and the UI message stream protocol                                           | Accepted           |
| [0019](0019-chat-components-ai-elements.md)            | Chat components from AI Elements patterns in a shared UI package                                      | Accepted           |
| [0020](0020-turborepo-apps-and-packages.md)            | Turborepo workspace with separate apps and shared packages                                            | Accepted           |
| [0021](0021-contracts-zod-and-error-codes.md)          | One contract package: zod schemas and shared error codes                                              | Accepted           |
| [0022](0022-capability-registry-and-effect-classes.md) | One capability registry with four effect classes                                                      | Amended by 0080    |
| [0023](0023-core-owned-chat-tool-loop.md)              | The core owns the chat tool loop                                                                      | Accepted           |
| [0024](0024-display-blocks-by-reference.md)            | Display blocks are filled by reference to a tool result                                               | Accepted           |
| [0025](0025-assist-profiles-per-view.md)               | Assist profiles per view                                                                              | Accepted           |
| [0026](0026-workload-runtime-port.md)                  | Workload-runtime port, runtime-neutral, with a Docker adapter via a relay                             | Accepted           |
| [0027](0027-health-source-ports.md)                    | Health-source ports, runtime-neutral, with Gatus and Beszel first                                     | Accepted           |
| [0028](0028-service-catalog-port.md)                   | Service-catalog port, with Akashic as the first adapter                                               | Accepted           |
| [0029](0029-host-facts-port.md)                        | Host-facts port, agentless over SSH, with a fixed read-only collector                                 | Accepted           |
| [0030](0030-alert-intake-and-notifier-ports.md)        | Alert-intake and notifier ports, runtime-neutral, with Gotify first                                   | Accepted           |
| [0032](0032-storage-and-mount-probe-ports.md)          | Storage and mount-probe ports, several adapters and several instances                                 | Accepted           |
| [0033](0033-log-query-port.md)                         | Log-query port, read-only, with Loki as the first adapter                                             | Accepted           |
| [0034](0034-vm-console-and-resource-capabilities.md)   | VM console and resource capabilities on the hypervisor port, and a media-server port                  | Accepted           |
| [0040](0040-restore-drill-target-port.md)              | Restore-drill target port                                                                             | Accepted           |
| [0041](0041-risky-action-snapshot-guard.md)            | Risky-action snapshot guard and propose-only retention                                                | Accepted           |
| [0042](0042-host-actions-port.md)                      | Host-actions port, a separate patch account and a fixed patch script                                  | Accepted           |
| [0043](0043-configuration-layering.md)                 | Configuration layering: file baseline, app overlay, secrets by reference                              | Accepted           |
| [0044](0044-expiry-source-port.md)                     | Expiry source port, several adapters and instances, readings as records                               | Accepted           |
| [0045](0045-incidents-and-postmortems.md)              | Incidents are records declared by an operator; postmortems are filed as knowledge                     | Accepted           |
| [0046](0046-drill-checks-in-guest.md)                  | Drill checks run in the guest through the guest agent                                                 | Accepted           |
| [0047](0047-archive-drill-targets.md)                  | Archive drills unpack into a scratch folder on a drill host                                           | Accepted           |
| [0050](0050-sentence-provenance.md)                    | Sentence provenance and source disagreement                                                           | Accepted           |
| [0051](0051-knowledge-capture-approval.md)             | Knowledge capture is approved by one confirmation with Undo                                           | Accepted           |
| [0060](0060-deploy-runner-port.md)                     | Deploy-runner port and the stack action family                                                        | Accepted           |
| [0061](0061-iac-runner-port.md)                        | IaC-runner port, read only                                                                            | Accepted           |
| [0062](0062-proxy-routes-and-dns-ports.md)             | Proxy-routes and dns-records ports and the network gate family                                        | Accepted           |
| [0063](0063-image-updates-port.md)                     | Image-updates port, with Renovate pull requests and a registry check                                  | Accepted           |
| [0064](0064-iac-plan-and-apply.md)                     | IaC runner plans and applies behind the gate; provisioning by draft PR and plan                       | Accepted           |
| [0070](0070-mcp-auth-gateway.md)                       | MCP auth gateway, closed by default, hash-only audit                                                  | Accepted           |
| [0071](0071-pass-through-tools.md)                     | Pass-through tools: ext namespace, change by plan, untrusted results                                  | Accepted           |
| [0072](0072-more-agent-runtimes.md)                    | More agent runtimes behind an unchanged port: Paperclip polled, OpenClaw streamed                     | Accepted           |
| [0073](0073-agent-fix-pull-requests.md)                | Agent fix pull requests: draft only, the forge's review is the gate                                   | Accepted           |
| [0074](0074-executable-runbooks.md)                    | Executable runbooks, Markdown cells that run infra-plane's own tools                                  | Accepted           |
| [0075](0075-runbook-host-commands.md)                  | Runbook host commands, an operator-only exception to the no-arbitrary-command rule                    | Accepted           |
| [0080](0080-chat-approval-without-raw-change.md)       | Chat approval of a non-destructive plan without opening the raw change                                | Accepted           |
| [0081](0081-bundled-app-docs-source.md)                | Bundled app docs as a wiki the assistant reads through tools                                          | Accepted           |
| [0085](0085-audit-repeated-reads-once-per-window.md)   | Audit repeated reads once per window                                                                  | Accepted           |
| [0090](0090-hypervisor-as-metrics-source.md)           | The hypervisor is a health metrics source; history stays on the hypervisor port                       | Accepted           |
| [0091](0091-hypervisor-storage-pools-as-volumes.md)    | A hypervisor's storage pools are storage-port volumes; history is an optional capability              | Accepted           |
| [0092](0092-backup-jobs-on-the-backup-source-port.md)  | Scheduled backup jobs are an optional capability of the backup-source port                            | Accepted           |
| [0093](0093-host-housekeeping-port.md)                 | Hypervisor host housekeeping is its own port; the update-list refresh is a gated plan                 | Accepted           |
| [0094](0094-certificate-renewal-port.md)               | Certificate renewal is a port; the first adapter runs declared commands over host access              | Accepted           |
| [0100](0100-authorization-policy-engine.md)            | Authorization behind a port, Cedar embedded first, roles scoped to resources                          | Accepted           |
| [0101](0101-credential-broker.md)                      | Credential broker: short-lived credentials minted by each target, roots in Vaultwarden                | Accepted           |
| [0102](0102-group-approvers-by-signed-in-members.md)   | A group counts as an approver only through its signed-in members (amends 0100)                        | Accepted           |
| [0115](0115-adopter-manifest.md)                       | An adopter manifest replaces the non-secret variables and files; secrets never in it                  | Accepted           |
| ADR                                                    | Title                                                                                                 | Status             |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ------------------ |
| [0001](0001-record-architecture-decisions.md)          | Record architecture decisions                                                                         | Accepted           |
| [0002](0002-public-repo-no-site-data.md)               | Public repository with no site-specific or personal data                                              | Accepted           |
| [0003](0003-build-product-layers.md)                   | Build the product layers; reuse low-level infrastructure                                              | Accepted           |
| [0004](0004-vertical-feature-slices.md)                | Deliver in vertical feature slices                                                                    | Accepted           |
| [0005](0005-ports-and-adapters.md)                     | Ports and adapters for every external system                                                          | Accepted           |
| [0006](0006-llm-provider-port.md)                      | LLM access through a provider port, with no vendor lock-in                                            | Accepted           |
| [0007](0007-query-sources-in-place.md)                 | The knowledge layer queries sources in place                                                          | Superseded by 0015 |
| [0008](0008-agent-runtime-port.md)                     | Agent-runtime port in A2A vocabulary                                                                  | Accepted           |
| [0009](0009-gate-writes-at-the-tool.md)                | Gate every write action at infra-plane's tools (amended by 0085)                                      | Accepted           |
| [0010](0010-citation-strategy.md)                      | App-owned citations with three-level validation                                                       | Accepted           |
| [0011](0011-record-ownership.md)                       | One owning store per record type, transferable by handover                                            | Accepted           |
| [0012](0012-typescript-stack.md)                       | TypeScript end to end, one process, one database                                                      | Accepted           |
| [0013](0013-oidc-sign-in.md)                           | Operators sign in with OIDC; agents use revocable keys and cannot approve                             | Accepted           |
| [0014](0014-container-deployment.md)                   | Ship an OCI image with an example Compose file                                                        | Accepted           |
| [0015](0015-context-source-port-versions.md)           | Context-source port with capabilities, deadlines and current versions                                 | Accepted           |
| [0016](0016-main-branch-image-channel.md)              | Publish an image channel that follows main                                                            | Accepted           |
| [0017](0017-native-builds-and-doc-only-skip.md)        | Build each architecture natively and skip doc-only pushes                                             | Accepted           |
| [0018](0018-chat-client-ai-sdk-ui.md)                  | Chat client on AI SDK UI and the UI message stream protocol                                           | Accepted           |
| [0019](0019-chat-components-ai-elements.md)            | Chat components from AI Elements patterns in a shared UI package                                      | Accepted           |
| [0020](0020-turborepo-apps-and-packages.md)            | Turborepo workspace with separate apps and shared packages                                            | Accepted           |
| [0021](0021-contracts-zod-and-error-codes.md)          | One contract package: zod schemas and shared error codes                                              | Accepted           |
| [0022](0022-capability-registry-and-effect-classes.md) | One capability registry with four effect classes                                                      | Amended by 0080    |
| [0023](0023-core-owned-chat-tool-loop.md)              | The core owns the chat tool loop                                                                      | Accepted           |
| [0024](0024-display-blocks-by-reference.md)            | Display blocks are filled by reference to a tool result                                               | Accepted           |
| [0025](0025-assist-profiles-per-view.md)               | Assist profiles per view                                                                              | Accepted           |
| [0026](0026-workload-runtime-port.md)                  | Workload-runtime port, runtime-neutral, with a Docker adapter via a relay                             | Accepted           |
| [0027](0027-health-source-ports.md)                    | Health-source ports, runtime-neutral, with Gatus and Beszel first                                     | Accepted           |
| [0028](0028-service-catalog-port.md)                   | Service-catalog port, with Akashic as the first adapter                                               | Accepted           |
| [0029](0029-host-facts-port.md)                        | Host-facts port, agentless over SSH, with a fixed read-only collector                                 | Accepted           |
| [0030](0030-alert-intake-and-notifier-ports.md)        | Alert-intake and notifier ports, runtime-neutral, with Gotify first                                   | Accepted           |
| [0032](0032-storage-and-mount-probe-ports.md)          | Storage and mount-probe ports, several adapters and several instances                                 | Accepted           |
| [0033](0033-log-query-port.md)                         | Log-query port, read-only, with Loki as the first adapter                                             | Accepted           |
| [0034](0034-vm-console-and-resource-capabilities.md)   | VM console and resource capabilities on the hypervisor port, and a media-server port                  | Accepted           |
| [0040](0040-restore-drill-target-port.md)              | Restore-drill target port                                                                             | Accepted           |
| [0041](0041-risky-action-snapshot-guard.md)            | Risky-action snapshot guard and propose-only retention                                                | Accepted           |
| [0042](0042-host-actions-port.md)                      | Host-actions port, a separate patch account and a fixed patch script                                  | Accepted           |
| [0043](0043-configuration-layering.md)                 | Configuration layering: file baseline, app overlay, secrets by reference                              | Accepted           |
| [0044](0044-expiry-source-port.md)                     | Expiry source port, several adapters and instances, readings as records                               | Accepted           |
| [0045](0045-incidents-and-postmortems.md)              | Incidents are records declared by an operator; postmortems are filed as knowledge                     | Accepted           |
| [0046](0046-drill-checks-in-guest.md)                  | Drill checks run in the guest through the guest agent                                                 | Accepted           |
| [0047](0047-archive-drill-targets.md)                  | Archive drills unpack into a scratch folder on a drill host                                           | Accepted           |
| [0050](0050-sentence-provenance.md)                    | Sentence provenance and source disagreement                                                           | Accepted           |
| [0051](0051-knowledge-capture-approval.md)             | Knowledge capture is approved by one confirmation with Undo                                           | Accepted           |
| [0060](0060-deploy-runner-port.md)                     | Deploy-runner port and the stack action family                                                        | Accepted           |
| [0061](0061-iac-runner-port.md)                        | IaC-runner port, read only                                                                            | Accepted           |
| [0062](0062-proxy-routes-and-dns-ports.md)             | Proxy-routes and dns-records ports and the network gate family                                        | Accepted           |
| [0063](0063-image-updates-port.md)                     | Image-updates port, with Renovate pull requests and a registry check                                  | Accepted           |
| [0064](0064-iac-plan-and-apply.md)                     | IaC runner plans and applies behind the gate; provisioning by draft PR and plan                       | Accepted           |
| [0070](0070-mcp-auth-gateway.md)                       | MCP auth gateway, closed by default, hash-only audit                                                  | Accepted           |
| [0071](0071-pass-through-tools.md)                     | Pass-through tools: ext namespace, change by plan, untrusted results                                  | Accepted           |
| [0072](0072-more-agent-runtimes.md)                    | More agent runtimes behind an unchanged port: Paperclip polled, OpenClaw streamed                     | Accepted           |
| [0073](0073-agent-fix-pull-requests.md)                | Agent fix pull requests: draft only, the forge's review is the gate                                   | Accepted           |
| [0074](0074-executable-runbooks.md)                    | Executable runbooks, Markdown cells that run infra-plane's own tools                                  | Accepted           |
| [0075](0075-runbook-host-commands.md)                  | Runbook host commands, an operator-only exception to the no-arbitrary-command rule                    | Accepted           |
| [0080](0080-chat-approval-without-raw-change.md)       | Chat approval of a non-destructive plan without opening the raw change                                | Accepted           |
| [0081](0081-bundled-app-docs-source.md)                | Bundled app docs as a wiki the assistant reads through tools                                          | Accepted           |
| [0085](0085-audit-repeated-reads-once-per-window.md)   | Audit repeated reads once per window                                                                  | Accepted           |
| [0090](0090-hypervisor-as-metrics-source.md)           | The hypervisor is a health metrics source; history stays on the hypervisor port                       | Accepted           |
| [0091](0091-hypervisor-storage-pools-as-volumes.md)    | A hypervisor's storage pools are storage-port volumes; history is an optional capability              | Accepted           |
| [0092](0092-backup-jobs-on-the-backup-source-port.md)  | Scheduled backup jobs are an optional capability of the backup-source port                            | Accepted           |
| [0093](0093-host-housekeeping-port.md)                 | Hypervisor host housekeeping is its own port; the update-list refresh is a gated plan                 | Accepted           |
| [0094](0094-certificate-renewal-port.md)               | Certificate renewal is a port; the first adapter runs declared commands over host access              | Accepted           |
| [0100](0100-authorization-policy-engine.md)            | Authorization behind a port, Cedar embedded first, roles scoped to resources                          | Accepted           |
| [0101](0101-credential-broker.md)                      | Credential broker: short-lived credentials minted by each target, roots in Vaultwarden                | Accepted           |
| [0102](0102-group-approvers-by-signed-in-members.md)   | A group counts as an approver only through its signed-in members (amends 0100)                        | Accepted           |
| [0121](0121-learned-baselines-and-metrics-history.md)  | Learned activity baselines read history in place; own hourly rollups only as a fallback (amends 0030) | Accepted           |
