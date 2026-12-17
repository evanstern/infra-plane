// The judge check's calibration cases (spec 122 D4, spec 176 D1): claim and excerpt pairs with a
// known verdict, free of any site data. The cases live in `evals/judge/calibration.json`, validated
// by `judgeCalibrationSetSchema`; the server reads the file and hands the cases to the model
// service (the core does no file I/O). The judge role runs over them, and the rates it earns are
// shown in Settings > Answer quality. The wording is plain on purpose: a model fit to be the
// level-3 judge reads these correctly.
import {
  JUDGE_CALIBRATION_MIN_PER_LABEL,
  type JudgeCalibrationCase,
  judgeCalibrationSetSchema,
} from "@infra-plane/contracts";

export type { JudgeCalibrationCase };

/**
 * Validates the contents of the calibration file and returns its cases. Throws a readable error
 * for a malformed file, or for one with fewer than `JUDGE_CALIBRATION_MIN_PER_LABEL` cases of
 * either label (a rate over fewer cases says too little).
 */
export const parseJudgeCalibration = (raw: unknown): readonly JudgeCalibrationCase[] => {
  const parsed = judgeCalibrationSetSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `the judge calibration set is not valid: ${parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".") || "(file)"}: ${i.message}`)
        .join("; ")}`,
    );
  }
  for (const verdict of ["supported", "unsupported"] as const) {
    const n = parsed.data.cases.filter((c) => c.verdict === verdict).length;
    if (n < JUDGE_CALIBRATION_MIN_PER_LABEL) {
      throw new Error(
        `the judge calibration set has ${n} ${verdict} cases; it needs at least ${JUDGE_CALIBRATION_MIN_PER_LABEL}`,
      );
    }
  }
  return parsed.data.cases;
};
