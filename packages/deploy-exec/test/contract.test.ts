import { deployRunnerContract } from "@infra-plane/core/test/contract";
import {
  type AnsibleRunnerConfig,
  type ComposeRunnerConfig,
  createAnsibleRunner,
  createComposeRunner,
  createScriptRunner,
  type ScriptRunnerConfig,
} from "../src/index.js";
import { envOf, request, SECRET, TOOL, TRANSPORT } from "./support.js";

const common = (mode = "ok") => ({
  env: ["FAKE_MODE", "FAKE_TOKEN"],
  envSource: envOf(mode),
});

const ansible = (mode = "ok") =>
  createAnsibleRunner({
    id: "ansible-example",
    command: [TOOL],
    playbook: "deploy.yml",
    inventory: "inventory.example.internal",
    extraVars: "stack={stack} host={host} revision={revision}",
    ...common(mode),
  } satisfies AnsibleRunnerConfig);

const compose = (mode = "ok") =>
  createComposeRunner({
    id: "compose-example",
    transport: [TRANSPORT, "{host}"],
    command: [TOOL],
    directory: "/srv/stacks/{stack}",
    ...common(mode),
  } satisfies ComposeRunnerConfig);

const script = (mode = "ok") =>
  createScriptRunner({
    id: "script-example",
    command: [TOOL, "deploy", "{stack}", "{revision}"],
    dryRunArgs: ["--dry-run"],
    ...common(mode),
  } satisfies ScriptRunnerConfig);

const cases = [
  ["ansible", ansible, "ansible", ["check-diff"]],
  ["compose", compose, "compose", ["compose-diff"]],
  ["script", script, "script", ["dry-run"]],
] as const;

for (const [name, build, kind, previews] of cases) {
  const preview = previews[0] === "compose-diff" ? null : previews[0];
  deployRunnerContract(`deploy-exec ${name}`, async () => ({
    runner: build(),
    expected: { id: `${name}-example`, kind, previews },
    request,
    failing: () => ({ runner: build("fail"), request }),
    ...(preview === null
      ? {}
      : {
          failingPreview: () => ({ runner: build("fail"), request, kind: preview }),
        }),
    neverContains: [SECRET],
    async cleanup() {},
  }));
}
