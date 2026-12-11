// Backup state context source (spec 030, research R9). It imports the core only. Items are never
// stored: every read takes the BackupService's current state, and the version of an item is the
// time it was read, so a live citation is "as of <time>" and never stale.
import {
  type BackupState,
  type Backup,
  type ContextSourcePort,
  type CurrentVersion,
  PortError,
  type ServedProof,
  type SourceCapabilities,
  type SourceHit,
  type SourceItem,
  type SourceRef,
  type SubjectState,
} from "@infra-plane/core";

/** What the source reads: the service's cached state. A sync value or a promise of one. */
export interface BackupsReader {
  state(): BackupState | Promise<BackupState>;
}

export interface BackupsSourceOptions {
  /** Base URL of this UI, for citation links. Null or absent: items carry no link. */
  readonly uiBaseUrl?: string | null;
  readonly clock?: () => Date;
  /** Stable name shown to the operator. Default "backups". */
  readonly name?: string;
}

const CAPABILITIES: SourceCapabilities = {
  currentVersion: true,
  versionBasis: "live",
  kind: "live",
};

/** Words that make the whole backup overview relevant. */
const OVERVIEW_WORDS = new Set([
  "backup",
  "backups",
  "restore",
  "restores",
  "restored",
  "proof",
  "proofs",
  "verified",
  "verification",
  "unverified",
  "overdue",
  "stale",
  "archive",
  "archives",
  "unproven",
]);
const GENERIC_NAME_WORDS = new Set(["vm", "vms", "service", "services", "backup", "backups"]);

const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

const mentions = (textWords: readonly string[], name: string): boolean => {
  const n = wordsOf(name);
  if (n.length === 0) return false;
  for (let i = 0; i + n.length <= textWords.length; i++) {
    if (n.every((w, j) => textWords[i + j] === w)) return true;
  }
  return false;
};

const nameScore = (queryWords: readonly string[], name: string): number => {
  let score = mentions(queryWords, name) ? 10 : 0;
  const set = new Set(queryWords);
  for (const w of wordsOf(name)) {
    if (w.length >= 2 && !GENERIC_NAME_WORDS.has(w) && set.has(w)) score++;
  }
  return score;
};

const MiB = 1024 ** 2;
const fmtSize = (b: number | null): string =>
  b === null
    ? "size unknown"
    : b >= 1024 ** 3
      ? `${(b / 1024 ** 3).toFixed(1)} GiB`
      : `${(b / MiB).toFixed(1)} MiB`;

const fmtVerification = (b: Backup): string =>
  `${b.verification.state}${b.verification.reason ? ` (${b.verification.reason})` : ""}`;

const backupLine = (b: Backup): string =>
  `${b.at.toISOString()} | ${b.outcome} | ${fmtSize(b.sizeBytes)} | verification ${fmtVerification(b)} | source ${b.sourceName}`;

const idOf = (key: string): string => {
  const [kind, ...rest] = key.split(":");
  return `backup/${kind}/${rest.join(":")}`;
};
const keyOfId = (id: string): string | null => {
  const m = /^backup\/(vm|service)\/(.+)$/.exec(id);
  return m ? `${m[1]}:${m[2]}` : null;
};

const proofLine = (p: ServedProof): string =>
  `${p.outcome} on ${new Date(p.performedAt).toISOString()} (backup ${new Date(p.backupAt).toISOString()} from ${p.backupSourceName}${p.backupGone ? ", backup no longer at its source" : ""}); restored to ${p.restoredTo}; checks: ${p.checks}`;

/** One whole line per subject; chunking never splits a table row. */
const subjectRow = (s: SubjectState<ServedProof>): string =>
  [
    `${s.subject.name} (${s.subject.key})`,
    `flags ${s.flags.length ? s.flags.join(", ") : "none"}`,
    s.newest ? `last backup ${s.newest.at.toISOString()} ${s.newest.outcome}` : "no backup",
    s.newest ? `verification ${fmtVerification(s.newest)}` : "verification none",
    s.proof.newestPassed
      ? `last passed restore proof ${s.proof.ageDays ?? "?"} days ago`
      : "no passed restore proof",
    ...(s.stale ? ["source unreachable, state may be stale"] : []),
  ].join(" | ");

const subjectSheet = (s: SubjectState<ServedProof>): string => {
  const { subject } = s;
  const lines = [
    `Backups of ${subject.kind} ${subject.name} (${subject.key})`,
    `Origin: ${subject.origin}`,
    `Expected every ${subject.intervalHours} hours`,
    ...(subject.notBackedUp ? [`Declared not backed up: ${subject.notBackedUp}`] : []),
    `Flags: ${s.flags.length ? s.flags.join(", ") : "none"}`,
    ...(s.stale
      ? ["A source that holds some of these backups is unreachable: the state may be stale."]
      : []),
    "Newest backups:",
    ...(s.recent.length ? s.recent.slice(0, 5).map(backupLine) : ["none"]),
  ];
  const p = s.proof;
  lines.push(
    `Newest restore proof: ${p.newest ? proofLine(p.newest) : "none"}`,
    `Newest passed restore proof: ${p.newestPassed ? proofLine(p.newestPassed) : "none"}`,
  );
  return lines.join("\n");
};

export const createBackupsSource = (
  backups: BackupsReader,
  options: BackupsSourceOptions = {},
): ContextSourcePort => {
  const clock = options.clock ?? (() => new Date());
  const base = options.uiBaseUrl ? options.uiBaseUrl.replace(/\/+$/, "") : null;

  const urlFor = (id: string): string | null => {
    if (!base) return null;
    const key = keyOfId(id);
    return key ? `${base}/backups/${encodeURIComponent(key)}` : `${base}/backups`;
  };

  /** Bounds a state read by the deadline and maps its failures to the port's Unreachable code. */
  const read = async (deadline: Date): Promise<BackupState> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new PortError("Unreachable", "live source passed its deadline")),
        Math.max(0, deadline.getTime() - Date.now()),
      );
    });
    try {
      return await Promise.race([Promise.resolve().then(() => backups.state()), late]);
    } catch (err) {
      if (err instanceof PortError) throw err;
      throw new PortError("Unreachable", "backup state read failed", { cause: err });
    } finally {
      clearTimeout(timer);
    }
  };

  const item = (id: string, title: string, content: string): SourceItem => {
    const now = clock();
    return {
      id,
      title,
      content,
      ref: { locator: `live:${id}`, version: now.toISOString(), url: urlFor(id) },
      updatedAt: now,
      kind: "live",
    };
  };

  const overview = (state: BackupState): SourceItem => {
    const flagged = state.subjects.filter((s) => s.flags.length > 0);
    const lines = [
      `Backups: ${state.subjects.length} subjects, ${flagged.length} flagged`,
      `Read at: ${state.readAt ? state.readAt.toISOString() : "never"}`,
      "Sources:",
      ...state.sources.map(
        (s) =>
          `${s.name} (${s.kind}): ${s.reachable ? "reachable" : `unreachable${s.error ? ` (${s.error})` : ""}`}`,
      ),
      "Subjects:",
      ...state.subjects.map(subjectRow),
    ];
    return item("backups", "Backup status", lines.join("\n"));
  };

  return {
    name: options.name ?? "backups",
    capabilities: () => CAPABILITIES,

    async search(query, deadline): Promise<SourceHit[]> {
      const q = wordsOf(query);
      const state = await read(deadline);
      const hits: Omit<SourceHit, "rank">[] = [];
      const flagged = state.subjects.filter((s) => s.flags.length > 0).length;
      if (q.some((w) => OVERVIEW_WORDS.has(w))) {
        hits.push({
          id: "backups",
          title: "Backup status",
          snippet: `${state.subjects.length} subjects, ${flagged} flagged`,
        });
      }
      const scored = state.subjects
        .map((s) => {
          const vmid = s.subject.kind === "vm" ? s.subject.key.slice(3) : null;
          return {
            s,
            score: Math.max(
              nameScore(q, s.subject.name),
              vmid !== null && q.includes(vmid) ? 10 : 0,
            ),
          };
        })
        .filter((x) => x.score > 0);
      const strong = scored.some((x) => x.score >= 10)
        ? scored.filter((x) => x.score >= 10)
        : scored;
      strong.sort((a, b) => b.score - a.score || a.s.subject.key.localeCompare(b.s.subject.key));
      for (const { s } of strong) {
        hits.push({
          id: idOf(s.subject.key),
          title: `Backups of ${s.subject.name}`,
          snippet: `${s.subject.key}: ${s.flags.length ? s.flags.join(", ") : "no flags"}`,
        });
      }
      return hits.map((h, i) => ({ ...h, rank: i + 1 }));
    },

    async fetch(id, deadline): Promise<SourceItem | null> {
      const state = await read(deadline);
      if (id === "backups") return overview(state);
      const key = keyOfId(id);
      if (key === null) return null;
      const found = state.subjects.find((s) => s.subject.key === key);
      return found ? item(id, `Backups of ${found.subject.name}`, subjectSheet(found)) : null;
    },

    async currentVersion(ref: SourceRef, deadline): Promise<CurrentVersion> {
      // A live read is always current: its version is "now". The only other answers are that the
      // thing no longer exists, or that it cannot be read.
      try {
        const id = ref.locator.replace(/^live:/, "");
        const found = await this.fetch(id, deadline);
        return found ? { known: true, version: ref.version } : { known: false, reason: "gone" };
      } catch {
        return { known: false, reason: "unreachable" };
      }
    },
  };
};
