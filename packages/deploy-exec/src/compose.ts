// The compose runner (spec 058, FR-002): runs a compose command for the stack's directory on the
// host through a configured transport. The transport is an argument-vector prefix: empty for the
// machine infra-plane runs on, or an SSH command line such as `["ssh", "-i", "{keyFile}", "{host}"]`.
// The compose command is appended as further elements. Over SSH the remote side joins them for its
// own shell, which is why every substituted value is checked first. Preview: compose-diff only,
// which the core makes.
import { PortError } from "@infra-plane/core";
import { classifyCompose } from "./events.js";
import { createExecRunner, type ExecCommon } from "./runner.js";
import { checkTemplate, DOC, expand } from "./template.js";

export interface ComposeRunnerConfig extends ExecCommon {
  /** Default `["docker", "compose"]`. */
  readonly command?: readonly string[];
  /** Argument prefix that carries the command to the host; default none (run here). */
  readonly transport?: readonly string[];
  /** The stack's directory on the host, templated, for example `/srv/stacks/{stack}`. */
  readonly directory: string;
  /** Default `["up", "-d", "--remove-orphans"]`. */
  readonly deployArgs?: readonly string[];
  readonly keyFile?: string;
}

export const createComposeRunner = (cfg: ComposeRunnerConfig) => {
  const command = cfg.command ?? ["docker", "compose"];
  const transport = cfg.transport ?? [];
  const deployArgs = cfg.deployArgs ?? ["up", "-d", "--remove-orphans"];
  if (command.length === 0 || cfg.directory === "") {
    throw new PortError(
      "Invalid",
      `runner ${cfg.id}: command and directory are required (see ${DOC})`,
    );
  }
  checkTemplate(cfg.id, "transport", transport);
  checkTemplate(cfg.id, "directory", [cfg.directory]);
  checkTemplate(cfg.id, "deployArgs", deployArgs);
  return createExecRunner({
    ...cfg,
    kind: "compose",
    previews: ["compose-diff"],
    classify: classifyCompose,
    argvFor(req) {
      const vars = {
        host: req.host,
        stack: req.stack,
        revision: req.revision,
        ...(cfg.keyFile === undefined ? {} : { keyFile: cfg.keyFile }),
      };
      return [
        ...expand(transport, vars),
        ...command,
        "--project-directory",
        ...expand([cfg.directory], vars),
        ...expand(deployArgs, vars),
      ];
    },
  });
};
