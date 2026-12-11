export interface RuleState {
  family: string;
  state: string;
  label: string;
  icon: string;
  hue: string;
  rung: string;
}
export interface RuleSpec {
  reservedHues?: Record<string, { states: string[]; files?: string[] }>;
  viewSets?: { name: string; families: string[] }[];
}
export function checkStateRules(states: readonly RuleState[], spec: RuleSpec): string[];
