// The built-in judge calibration cases, read from `evals/judge/calibration.json` the way the server
// reads them (spec 176 D1). Tests only: the core itself does no file I/O.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseJudgeCalibration } from "../../src/app/models/judge-calibration.js";

export const JUDGE_CALIBRATION_FILE = fileURLToPath(
  new URL("../../../../evals/judge/calibration.json", import.meta.url),
);

export const loadJudgeCases = () =>
  parseJudgeCalibration(JSON.parse(readFileSync(JUDGE_CALIBRATION_FILE, "utf8")));
