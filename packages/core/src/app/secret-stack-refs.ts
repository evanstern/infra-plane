// The `stack-refs` secret source (spec 057, FR-002): reads declared units from the desired-state
// sources and lists the secret names they reference: environment keys matching the configured
// patterns, env_file paths, compose `secrets:` and mounts under the configured secret paths. It
// holds no credential and the desired-state port carries no value, so none can reach it.
import type { SecretRef, SecretSourceIssue } from "@infra-plane/contracts";
import { globMatch } from "../domain/glob.js";
import { redactSecrets } from "../domain/redact.js";
import type { DesiredStatePort } from "../ports/desired-state.js";
import { isPortError, PortError } from "../ports/errors.js";
import type {
  SecretListing,
  SecretSourceDescription,
  SecretSourcePort,
} from "../ports/secret-source.js";

/** The default environment key patterns (spec 057 R3). */
export const DEFAULT_SECRET_KEY_PATTERNS: readonly string[] = [
  "*_PASSWORD",
  "*_SECRET",
  "*_TOKEN",
  "*_KEY",
  "*_API_KEY",
];

export interface StackRefsOptions {
  /** The source id from configuration. */
  readonly id: string;
  /** The desired-state sources to read. */
  readonly desired: readonly DesiredStatePort[];
  /** Environment key globs; default `DEFAULT_SECRET_KEY_PATTERNS`. */
  readonly keyPatterns?: readonly string[];
  /** Path prefixes whose mounts count as secret references; default none. */
  readonly secretPaths?: readonly string[];
}

const underPath = (path: string, prefix: string): boolean => {
  const base = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
  return path === base || path.startsWith(`${base}/`);
};

export const createStackRefsSource = (opts: StackRefsOptions): SecretSourcePort => {
  const patterns = opts.keyPatterns ?? DEFAULT_SECRET_KEY_PATTERNS;
  const paths = opts.secretPaths ?? [];
  const description: SecretSourceDescription = {
    id: opts.id,
    kind: "stack-refs",
    roles: ["references"],
  };
  return {
    describe: () => ({ ...description, roles: [...description.roles] }),
    async list(deadline): Promise<SecretListing> {
      if (deadline.getTime() <= Date.now())
        throw new PortError("Unreachable", `${opts.id} read past its deadline`);
      const references: SecretRef[] = [];
      const issues: SecretSourceIssue[] = [];
      const seen = new Set<string>();
      let failed = 0;
      for (const port of opts.desired) {
        const sourceId = port.describe().id;
        let listed: Awaited<ReturnType<DesiredStatePort["list"]>>;
        try {
          listed = await port.list();
        } catch (err) {
          if (!isPortError(err)) throw err;
          failed += 1;
          issues.push({
            code: "unreadable",
            message: `desired-state source ${sourceId}: ${redactSecrets(err.message).slice(0, 200)}`,
          });
          continue;
        }
        if (listed.issues.length > 0) {
          issues.push({
            code: "partial",
            message: `desired-state source ${sourceId}: ${listed.issues.length} file(s) could not be read`,
          });
        }
        for (const stack of listed.stacks) {
          for (const unit of stack.units) {
            for (const ref of unit.secretRefs ?? []) {
              const keep =
                ref.via === "env"
                  ? patterns.some((p) => globMatch(p, ref.name))
                  : ref.via === "mount"
                    ? paths.some(
                        (p) =>
                          underPath(ref.name, p) || (ref.from !== null && underPath(ref.from, p)),
                      )
                    : true;
              if (!keep) continue;
              const key = [stack.host, stack.stack, unit.name, ref.via, ref.name].join("\u0000");
              if (seen.has(key)) continue;
              seen.add(key);
              references.push({
                sourceId: opts.id,
                host: stack.host,
                stack: stack.stack,
                unit: unit.name,
                name: ref.name,
                via: ref.via,
                inlineValue: ref.via === "env" && ref.inlineValue,
              });
            }
          }
        }
      }
      if (opts.desired.length > 0 && failed === opts.desired.length) {
        throw new PortError("Unreachable", `${opts.id}: no desired-state source could be read`);
      }
      return { secrets: [], references, issues };
    },
  };
};
