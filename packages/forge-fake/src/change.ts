// In-memory change side of the forge (spec 072 D4): files by repository and ref, and the pull
// requests opened against them. Nothing is merged. For tests and the demo.
import {
  type ForgeChangePort,
  type ForgeFileRequest,
  type OpenedPullRequest,
  type OpenPullRequestRequest,
  PortError,
} from "@infra-plane/core";
import {
  DEMO_CLOUD_INIT_CONTENT,
  DEMO_CLOUD_INIT_PATH,
  DEMO_FORGE_REPO,
  DEMO_RUNBOOK_CONTENT,
  DEMO_RUNBOOK_PATH,
  DEMO_VM_TEMPLATE_CONTENT,
  DEMO_VM_TEMPLATE_PATH,
} from "./demo.js";

export interface FakeOpenedPullRequest extends OpenPullRequestRequest {
  readonly number: number;
  readonly url: string;
  readonly draft: boolean;
}

export interface FakeForgeChange extends ForgeChangePort {
  /** Puts a file on a branch, as if it were already committed there. */
  putFile(repo: string, ref: string, path: string, content: string): void;
  /** Every pull request opened, oldest first. */
  readonly pullRequests: () => readonly FakeOpenedPullRequest[];
  /** The id of the credential each pull request was opened with (spec 115), or null; oldest first. */
  readonly credentialIds: () => readonly (string | null)[];
  /** true: every call throws Unreachable. */
  setDown(down: boolean): void;
}

export interface FakeForgeChangeOptions {
  /** Repositories that exist, as `owner/name`. Default: any. */
  readonly repos?: readonly string[];
  /** The base branch every repository has. Default "main". */
  readonly defaultBranch?: string;
  /** Files already on the default branch. */
  readonly files?: readonly { repo: string; path: string; content: string }[];
}

/**
 * The demo's change side: `example/infra` holding the demo runbook file and the demo VM and
 * cloud-init templates of the provisioning profile (spec 076).
 */
export const createDemoForgeChange = (): FakeForgeChange =>
  createFakeForgeChange({
    repos: [DEMO_FORGE_REPO],
    files: [
      { repo: DEMO_FORGE_REPO, path: DEMO_RUNBOOK_PATH, content: DEMO_RUNBOOK_CONTENT },
      { repo: DEMO_FORGE_REPO, path: DEMO_VM_TEMPLATE_PATH, content: DEMO_VM_TEMPLATE_CONTENT },
      { repo: DEMO_FORGE_REPO, path: DEMO_CLOUD_INIT_PATH, content: DEMO_CLOUD_INIT_CONTENT },
    ],
  });

export const FAKE_CHANGE_URL = "https://forge.example.internal";

export const createFakeForgeChange = (options: FakeForgeChangeOptions = {}): FakeForgeChange => {
  const main = options.defaultBranch ?? "main";
  const files = new Map<string, string>();
  const key = (repo: string, ref: string, path: string) => `${repo}@${ref}:${path}`;
  for (const f of options.files ?? []) files.set(key(f.repo, main, f.path), f.content);
  const branches = new Map<string, Set<string>>();
  const prs: FakeOpenedPullRequest[] = [];
  const credentialIds: (string | null)[] = [];
  let down = false;

  const branchesOf = (repo: string): Set<string> => {
    let s = branches.get(repo);
    if (!s) {
      s = new Set([main]);
      branches.set(repo, s);
    }
    return s;
  };
  const known = (repo: string) => options.repos === undefined || options.repos.includes(repo);
  const up = () => {
    if (down) throw new PortError("Unreachable", "forge is down");
  };

  return {
    name: "forge-fake",
    pullRequests: () => prs.map((p) => ({ ...p })),
    credentialIds: () => [...credentialIds],
    putFile(repo, ref, path, content) {
      branchesOf(repo).add(ref);
      files.set(key(repo, ref, path), content);
    },
    setDown(d) {
      down = d;
    },
    async readFile({ repo, ref, path }: ForgeFileRequest) {
      up();
      return files.get(key(repo, ref, path)) ?? null;
    },
    async openPullRequest(req, _deadline, wopts): Promise<OpenedPullRequest> {
      up();
      if (!known(req.repo)) throw new PortError("NotFound", "no such repository");
      const have = branchesOf(req.repo);
      if (!have.has(req.base)) throw new PortError("NotFound", "no such base branch");
      if (have.has(req.branch)) throw new PortError("Exists", "the branch already exists");
      have.add(req.branch);
      for (const f of req.files) {
        // The new branch starts as the base's files, then carries the changed ones.
        files.set(key(req.repo, req.branch, f.path), f.content);
      }
      for (const [k, v] of [...files]) {
        const prefix = `${req.repo}@${req.base}:`;
        if (k.startsWith(prefix)) {
          const own = key(req.repo, req.branch, k.slice(prefix.length));
          if (!files.has(own)) files.set(own, v);
        }
      }
      const number = prs.filter((p) => p.repo === req.repo).length + 1;
      const url = `${FAKE_CHANGE_URL}/${req.repo}/pull/${number}`;
      credentialIds.push(wopts?.credential?.id ?? null);
      prs.push({
        ...req,
        files: req.files.map((f) => ({ ...f })),
        draft: req.draft ?? true,
        number,
        url,
      });
      return { number, url };
    },
  };
};
