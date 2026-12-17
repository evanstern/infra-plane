// `pnpm eval:guard`: runs the guard corpus with the heuristic and the fake, prints the three rates
// with 95% Wilson intervals per adapter, and exits 1 when a threshold is missed.
// Usage: node dist/eval-guard-cli.js [--corpus <file>] [--thresholds <file>]
import { checkGuardThresholds, formatGuardEvalReport, runGuardEval } from "@infra-plane/core";
import {
  builtinEvalAdapters,
  GUARD_CORPUS_FILE,
  GUARD_THRESHOLDS_FILE,
  loadGuardCorpus,
  loadGuardThresholds,
} from "./eval-guard.js";

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? (process.argv[i + 1] as string) : fallback;
};

const main = async (): Promise<number> => {
  const corpus = loadGuardCorpus(arg("--corpus", GUARD_CORPUS_FILE));
  const thresholds = loadGuardThresholds(arg("--thresholds", GUARD_THRESHOLDS_FILE));
  const report = await runGuardEval(corpus, builtinEvalAdapters(), () => new Date());
  const failures = checkGuardThresholds(report, thresholds);
  console.log(formatGuardEvalReport(report));
  if (failures.length > 0) {
    console.error(`\nthresholds missed:\n${failures.map((f) => `  - ${f}`).join("\n")}`);
    return 1;
  }
  console.log("\nall thresholds hold");
  return 0;
};

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(`eval:guard could not run: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  },
);
