export {
  type AgentRuntimeContractHarness,
  agentRuntimeContract,
} from "./agent-runtime.contract.js";
// Contract suites shared by adapter packages. Other suites are added here as they are written.

export {
  alertIntakeContract,
  type IntakeFixtures,
  type IntakeHarness,
} from "./alert-intake.contract.js";
export {
  type AuthorizationContractOptions,
  authorizationContract,
} from "./authorization.contract.js";
export {
  type BackupFixture,
  type BackupSourceFixtures,
  type BackupSourceHarness,
  backupSourceContract,
} from "./backup-source.contract.js";
export { type CertRenewalHarness, certRenewalContract } from "./cert-renewal.contract.js";
export {
  type CheckFixture,
  type CheckSourceFixtures,
  type CheckSourceHarness,
  checkSourceContract,
} from "./check-source.contract.js";
export { contextSourceContract } from "./context-source.contract.js";
export {
  type CredentialBrokerHarness,
  credentialBrokerContract,
} from "./credential-broker.contract.js";
export {
  type DeployRunnerHarness,
  deployRunnerContract,
} from "./deploy-runner.contract.js";
export {
  type DesiredStateHarness,
  desiredStateContract,
} from "./desired-state.contract.js";
export { type DiscoveryHarness, discoveryContract } from "./discovery.contract.js";
export {
  type DnsRecordsHarness,
  dnsRecordsContract,
} from "./dns-records.contract.js";
export { type DrillTargetHarness, drillTargetContract } from "./drill-target.contract.js";
export {
  type ExpiryFixtures,
  type ExpiryHarness,
  expiryContract,
} from "./expiry.contract.js";
export { type GuardHarness, guardContract } from "./guard.contract.js";
export { type HostActionsHarness, hostActionsContract } from "./host-actions.contract.js";
export { type HostCommandHarness, hostCommandContract } from "./host-command.contract.js";
export { type HostFactsHarness, hostFactsContract } from "./host-facts.contract.js";
export {
  type HousekeepingFixtures,
  type HousekeepingHarness,
  hostHousekeepingContract,
} from "./host-housekeeping.contract.js";
export { hypervisorContract } from "./hypervisor.contract.js";
export { type IacRunnerHarness, iacRunnerContract } from "./iac-runner.contract.js";
export {
  type ContractUser,
  type IdentityContractHarness,
  identityContract,
  type SignInResult,
} from "./identity.contract.js";
export {
  type ImageUpdateSourceHarness,
  imageUpdateSourceContract,
} from "./image-updates.contract.js";
export { llmProviderContract } from "./llm-provider.contract.js";
export {
  type LogFixtures,
  type LogQueryHarness,
  logQueryContract,
} from "./log-query.contract.js";
export {
  type MediaServerFixtures,
  type MediaServerHarness,
  mediaServerContract,
} from "./media-server.contract.js";
export { type MemoryHarness, memoryContract } from "./memory.contract.js";
export {
  type MetricsHistoryFixtures,
  type MetricsHistoryHarness,
  metricsHistoryContract,
} from "./metrics-history.contract.js";
export {
  type MetricsSourceFixtures,
  type MetricsSourceHarness,
  metricsSourceContract,
} from "./metrics-source.contract.js";
export {
  type MountProbeFixtures,
  type MountProbeHarness,
  mountProbeContract,
} from "./mount-probe.contract.js";
export {
  type NotifierHarness,
  notifierContract,
  sampleNotification,
} from "./notifier.contract.js";
export {
  type ProxyRoutesHarness,
  proxyRoutesContract,
} from "./proxy-routes.contract.js";
export { recordStoreContract } from "./record-store.contract.js";
export {
  type RootSecretHarness,
  rootSecretContract,
} from "./root-secret.contract.js";
export {
  type RuntimeContractFixtures,
  type RuntimeContractHarness,
  runtimeContract,
} from "./runtime.contract.js";
export { type SandboxHarness, sandboxContract } from "./sandbox.contract.js";
export {
  assertNoValues,
  type SecretSourceFixtures,
  type SecretSourceHarness,
  secretSourceContract,
} from "./secret-source.contract.js";
export {
  type ServiceCatalogHarness,
  serviceCatalogContract,
} from "./service-catalog.contract.js";
export {
  type SourceOfTruthHarness,
  sourceOfTruthContract,
} from "./source-of-truth.contract.js";
export {
  type StorageFixtures,
  type StorageHarness,
  storageContract,
} from "./storage.contract.js";
