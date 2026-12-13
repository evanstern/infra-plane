// `infra-plane realm <init|check|show|migrate|plugin-check>` (spec 125, D4; spec 126, D7):
// node dist/realm.js <command>.
import { readFileSync, writeFileSync } from "node:fs";
import { runRealm } from "./realm-commands.js";

const code = await runRealm(process.argv.slice(2), {
  env: process.env,
  read: (path) => readFileSync(path, "utf8"),
  writeNew: (path, text) => writeFileSync(path, text, { flag: "wx" }),
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});
process.exitCode = code;
// `plugin-check` leaves a plugin connection open; end the process shortly after the output is
// written. The timer does not keep the process alive when nothing else does.
setTimeout(() => process.exit(code), 100).unref();
