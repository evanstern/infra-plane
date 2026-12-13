// `infra-plane realm <init|check|show>` (spec 125, D4): node dist/realm.js <command>.
import { readFileSync, writeFileSync } from "node:fs";
import { runRealm } from "./realm-commands.js";

process.exitCode = await runRealm(process.argv.slice(2), {
  env: process.env,
  read: (path) => readFileSync(path, "utf8"),
  writeNew: (path, text) => writeFileSync(path, text, { flag: "wx" }),
  out: (line) => console.log(line),
  err: (line) => console.error(line),
});
