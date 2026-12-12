// The ansible runner (spec 058, FR-002): runs a configured playbook with the stack as variables.
//   <command> <playbook> [-i <inventory>] --extra-vars <extraVars> [args...]
// Its check-diff preview adds `--check --diff`. Events come from ansible's default output lines, or
// from JSON event lines when the callback prints them (R4).
import { PortError } from "@infra-plane/core";
import { classifyAnsible } from "./events.js";
import { createExecRunner, type ExecCommon } from "./runner.js";
import { checkTemplate, DOC, expand } from "./template.js";

export interface AnsibleRunnerConfig extends ExecCommon {
  /** The program, default `["ansible-playbook"]`. */
  readonly command?: readonly string[];
  readonly playbook: string;
  readonly inventory?: string;
  /** One `--extra-vars` value, for example `stack={stack} host={host} revision={revision}`. */
  readonly extraVars?: string;
  /** More arguments, templated, put after the extra vars. */
  readonly args?: readonly string[];
  /** Path of an SSH key or similar; available as `{keyFile}`. */
  readonly keyFile?: string;
  /** Set `ANSIBLE_STDOUT_CALLBACK` for the child (for example `json_lines`). */
  readonly stdoutCallback?: string;
  /** Default `["check-diff"]`; `[]` turns the preview off. */
  readonly previews?: readonly "check-diff"[];
}

export const createAnsibleRunner = (cfg: AnsibleRunnerConfig) => {
  const command = cfg.command ?? ["ansible-playbook"];
  if (command.length === 0 || cfg.playbook === "") {
    throw new PortError(
      "Invalid",
      `runner ${cfg.id}: command and playbook are required (see ${DOC})`,
    );
  }
  const tail = [...(cfg.args ?? [])];
  const inv = cfg.inventory === undefined ? [] : ["-i", cfg.inventory];
  for (const [key, els] of [
    ["playbook", [cfg.playbook]],
    ["inventory", inv],
    ["extraVars", cfg.extraVars === undefined ? [] : [cfg.extraVars]],
    ["args", tail],
  ] as const) {
    checkTemplate(cfg.id, key, els);
  }
  return createExecRunner({
    ...cfg,
    kind: "ansible",
    previews: cfg.previews ?? ["check-diff"],
    classify: classifyAnsible,
    envExtra: cfg.stdoutCallback ? { ANSIBLE_STDOUT_CALLBACK: cfg.stdoutCallback } : {},
    argvFor(req, mode) {
      const vars = {
        host: req.host,
        stack: req.stack,
        revision: req.revision,
        ...(cfg.keyFile === undefined ? {} : { keyFile: cfg.keyFile }),
      };
      return [
        ...command,
        ...expand([cfg.playbook, ...inv], vars),
        ...(cfg.extraVars === undefined ? [] : ["--extra-vars", ...expand([cfg.extraVars], vars)]),
        ...(mode === "check-diff" ? ["--check", "--diff"] : []),
        ...expand(tail, vars),
      ];
    },
  });
};
