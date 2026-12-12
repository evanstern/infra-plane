// "Explain <name>" (spec 046 FR-009, SPEC 7.2): the question an entity page hands the assistant.
// The assistant panel takes it as a suggestion it asks in the current view (askText), so the entity
// is the context; there is no panel of its own.
export type ExplainKind = "service" | "stack" | "VM";

export function explainPrompt(kind: ExplainKind, name: string): string {
  switch (kind) {
    case "service":
      return `Explain ${name}: what is it for, where does it run, and is it backed up, monitored and documented?`;
    case "stack":
      return `Explain the ${name} stack: what runs in it, and is anything stopped or unhealthy?`;
    case "VM":
      return `Explain ${name}: what is it used for, what runs on it, and when was it last backed up?`;
  }
}
