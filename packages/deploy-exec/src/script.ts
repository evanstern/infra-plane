// The script runner (spec 058, FR-002): runs a configured command with templated arguments. Its
// optional `dryRunArgs` are appended for the dry-run preview, which is offered only when set. A
// line that is a JSON object `{"kind": "ok", "text": "..."}` is read as an event; any other line is
// a plain `line` event.
import { PortError } from "@infra-plane/core";
import { classifyScript } from "./events.js";
import { createExecRunner, type ExecCommon } from "./runner.js";
import { checkTemplate, DOC, expand } from "./template.js";

export interface ScriptRunnerConfig extends ExecCommon {
  /** The program, first. Templated. */
  readonly command: readonly string[];
  readonly args?: readonly string[];
  /** Appended after `args` for the dry-run preview; its presence turns the preview on. */
  readonly dryRunArgs?: readonly string[];
  readonly keyFile?: string;
}

export const createScriptRunner = (cfg: ScriptRunnerConfig) => {
  if (cfg.command.length === 0 || cfg.command[0] === "") {
    throw new PortError("Invalid", `runner ${cfg.id}: command is required (see ${DOC})`);
  }
  checkTemplate(cfg.id, "command", cfg.command);
  checkTemplate(cfg.id, "args", cfg.args ?? []);
  checkTemplate(cfg.id, "dryRunArgs", cfg.dryRunArgs ?? []);
  return createExecRunner({
    ...cfg,
    kind: "script",
    previews: cfg.dryRunArgs === undefined ? [] : ["dry-run"],
    classify: classifyScript,
    argvFor(req, mode) {
      const vars = {
        host: req.host,
        stack: req.stack,
        revision: req.revision,
        ...(cfg.keyFile === undefined ? {} : { keyFile: cfg.keyFile }),
      };
      return expand(
        [
          ...cfg.command,
          ...(cfg.args ?? []),
          ...(mode === "dry-run" ? (cfg.dryRunArgs ?? []) : []),
        ],
        vars,
      );
    },
  });
};
