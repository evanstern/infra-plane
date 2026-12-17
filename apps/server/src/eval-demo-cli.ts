// `pnpm eval:demo`: runs the demo golden set with the fakes and exits 1 when a threshold is missed,
// naming the failing cases. Usage: node dist/eval-demo-cli.js [--set <file>] [--thresholds <file>]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatReport, parseGoldenSet, parseThresholds, runDemoEval } from "./eval-demo.js";

const EXTRA_SETS = ["memory"] as const;

const repoFile = (rel: string): string =>
  fileURLToPath(new URL(`../../../${rel}`, import.meta.url));

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? (process.argv[i + 1] as string) : fallback;
};

const runOne = async (setFile: string, thresholdsFile: string): Promise<boolean> => {
  const set = parseGoldenSet(readFileSync(setFile, "utf8"));
  const thresholds = parseThresholds(readFileSync(thresholdsFile, "utf8"));
  const outcome = await runDemoEval(set, thresholds);
  const report = formatReport(set, outcome);
  const bad = outcome.failures.length > 0 || outcome.result.state !== "finished";
  (bad ? console.error : console.log)(report);
  return bad;
};

// With no --set, the demo set runs and then the repository's other sets under evals/cases (the
// memory wiki's task cases, spec 179 D8); each is checked against the thresholds beside it.
const main = async (): Promise<number> => {
  if (process.argv.includes("--set")) {
    const bad = await runOne(
      arg("--set", repoFile("evals/golden/demo.json")),
      arg("--thresholds", repoFile("evals/golden/demo.thresholds.json")),
    );
    return bad ? 1 : 0;
  }
  let failed = await runOne(
    repoFile("evals/golden/demo.json"),
    repoFile("evals/golden/demo.thresholds.json"),
  );
  for (const name of EXTRA_SETS) {
    const bad = await runOne(
      repoFile(`evals/cases/${name}/${name}.json`),
      repoFile(`evals/cases/${name}/${name}.thresholds.json`),
    );
    failed = failed || bad;
  }
  return failed ? 1 : 0;
};

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(`eval:demo could not run: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  },
);
