export {
  type AgentRuntimeContractHarness,
  agentRuntimeContract,
} from "./agent-runtime.contract.js";
// Contract suites shared by adapter packages. Other suites are added here as they are written.

export {
  type BackupFixture,
  type BackupSourceFixtures,
  type BackupSourceHarness,
  backupSourceContract,
} from "./backup-source.contract.js";
export { contextSourceContract } from "./context-source.contract.js";
export { hypervisorContract } from "./hypervisor.contract.js";
export {
  type ContractUser,
  type IdentityContractHarness,
  identityContract,
  type SignInResult,
} from "./identity.contract.js";
export { llmProviderContract } from "./llm-provider.contract.js";
export { recordStoreContract } from "./record-store.contract.js";
export {
  type RuntimeContractFixtures,
  type RuntimeContractHarness,
  runtimeContract,
} from "./runtime.contract.js";
