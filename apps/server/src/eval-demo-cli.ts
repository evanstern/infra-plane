// `pnpm eval:demo`: runs the demo golden set with the fakes and exits 1 when a threshold is missed,
// naming the failing cases. Usage: node dist/eval-demo-cli.js [--set <file>] [--thresholds <file>]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatReport, parseGoldenSet, parseThresholds, runDemoEval } from "./eval-demo.js";

const repoFile = (rel: string): string =>
  fileURLToPath(new URL(`../../../${rel}`, import.meta.url));

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? (process.argv[i + 1] as string) : fallback;
};

const main = async (): Promise<number> => {
  const set = parseGoldenSet(
    readFileSync(arg("--set", repoFile("evals/golden/demo.json")), "utf8"),
  );
  const thresholds = parseThresholds(
    readFileSync(arg("--thresholds", repoFile("evals/golden/demo.thresholds.json")), "utf8"),
  );
  const outcome = await runDemoEval(set, thresholds);
  const report = formatReport(set, outcome);
  const bad = outcome.failures.length > 0 || outcome.result.state !== "finished";
  (bad ? console.error : console.log)(report);
  return bad ? 1 : 0;
};

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(`eval:demo could not run: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  },
);
