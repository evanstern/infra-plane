// Capture from a conversation (spec 072): the pure parts of the draft editor. The fields are plain
// text in the form and become the draft's lists on submit; nothing here talks to the server.
import type { CaptureDraft } from "@infra-plane/contracts";

export type KnowledgeDraft = Extract<CaptureDraft, { kind: "lesson" | "decision" }>;
export type RunbookDraft = Extract<CaptureDraft, { kind: "runbook" }>;

/** The editor's text fields: lists are one line per item, tags are comma separated. */
export interface DraftFields {
  title: string;
  body: string;
  tags: string;
  context: string;
  options: string;
  choice: string;
  reasons: string;
  /** Runbook: the pull request description is `body`; the whole new file is `content`. */
  content: string;
}

const lines = (text: string): string[] =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "");

/** Tags as the store keeps them: split on commas and spaces, lower case, no empties or repeats. */
export const parseTags = (text: string): string[] => [
  ...new Set(
    text
      .split(/[,\s]+/)
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t !== ""),
  ),
];

export const fieldsOf = (draft: CaptureDraft): DraftFields => ({
  title: draft.title,
  body: draft.body,
  tags: draft.kind === "runbook" ? "" : draft.tags.join(", "),
  context: draft.kind === "decision" ? draft.context : "",
  options: draft.kind === "decision" ? draft.options.join("\n") : "",
  choice: draft.kind === "decision" ? draft.choice : "",
  reasons: draft.kind === "decision" ? draft.reasons.join("\n") : "",
  content: draft.kind === "runbook" ? draft.content : "",
});

/** The draft the form describes: the edited fields on top of what the assistant drafted. */
export const draftFrom = (base: CaptureDraft, f: DraftFields): CaptureDraft => {
  switch (base.kind) {
    case "lesson":
      return { ...base, title: f.title.trim(), body: f.body, tags: parseTags(f.tags) };
    case "decision":
      return {
        ...base,
        title: f.title.trim(),
        body: f.body,
        tags: parseTags(f.tags),
        context: f.context,
        options: lines(f.options),
        choice: f.choice.trim(),
        reasons: lines(f.reasons),
      };
    case "runbook":
      return { ...base, title: f.title.trim(), body: f.body, content: f.content };
  }
};

/** An empty draft to write by hand when the model could not make one. */
export const blankDraft = (kind: "lesson" | "decision"): KnowledgeDraft =>
  kind === "lesson"
    ? { kind, title: "", body: "", tags: [], sources: [] }
    : {
        kind,
        title: "",
        body: "",
        tags: [],
        sources: [],
        context: "",
        options: [],
        choice: "",
        reasons: [],
      };

/** Why the form cannot be submitted yet, or null. */
export const missingOf = (draft: CaptureDraft, f: DraftFields): string | null => {
  if (f.title.trim() === "") return "Give it a title.";
  if (draft.kind === "decision" && f.choice.trim() === "") return "Say what was chosen.";
  if (draft.kind === "runbook" && f.content.trim() === "") return "The file cannot be empty.";
  return null;
};

export const KIND_LABEL = {
  lesson: "Lesson",
  decision: "Decision",
  runbook: "Runbook change",
} as const;
