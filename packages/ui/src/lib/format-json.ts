/**
 * JSON as the app shows it everywhere (decision of TASK-158, round 2): two-space indents, every
 * brace on its own line. One helper, so no screen formats JSON its own way.
 */
export function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? "";
}
