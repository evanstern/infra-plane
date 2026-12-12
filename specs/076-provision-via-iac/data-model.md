# Data model: provisioning

- **ProvisioningProfile** (IaC file `profiles[]`): `id`, `label`, `workspace` (spec 073 id), `repo`,
  `base`, `path` (pattern with `{name}`), `template` (repo path), `format` (`hcl`|`json`|`yaml`),
  `cloudInit` (optional repo path of a cloud-init template), `fields[]` (`name`, `type`, `label`,
  `help`, `required`, `default`, `min`, `max`, `pattern`, `enum` source and values).
- **vm-proposal** record: `id`, `profile`, `name`, `values` (non-secret field values), `file`
  (path, sha-256), `pr` (`repo`, `number`, `url`, `state`, `mergeCommit`), `speculative` (counts,
  addresses with actions), `state` (`open`|`merged`|`closed`|`provisioned`|`failed`), `applyPlanId`,
  `createdBy`, timestamps.
- **iac-apply** record: `id`, `workspace`, `revision`, `planHash`, `outcome` (`applied`|`failed`|
  `stale`), `counts`, `addresses[]` with actions, `errorWord`, `durationMs`, `proposalId`.
- **Plan target** `iac`: `{ kind: "iac", workspace, revision, proposalId? }`; preview: `summary`
  (counts), `changes[]` (address, action), `risky` (destroy or replace present).
- **Hypervisor additions**: `HvTemplate` (`node`, `vmid`, `name`, `clones[]` vmids or null),
  `HvStorage` (`node`, `id`, `content[]`), `HvBridge` (`node`, `name`).
