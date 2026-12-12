// In-test ForgeChangePort: files by `repo@ref:path`, opened pull requests recorded.
import { PortError } from "../../src/ports/errors.js";
import type {
  ForgeChangePort,
  OpenedPullRequest,
  OpenPullRequestRequest,
} from "../../src/ports/forge-change.js";

export interface StubForgeChange extends ForgeChangePort {
  readonly files: Map<string, string>;
  readonly opened: OpenPullRequestRequest[];
  /** While set, openPullRequest throws this. */
  failOpen: PortError | null;
}

export const stubForgeChange = (name = "stub-forge"): StubForgeChange => {
  const opened: OpenPullRequestRequest[] = [];
  const self: StubForgeChange = {
    name,
    files: new Map(),
    opened,
    failOpen: null,
    async openPullRequest(req): Promise<OpenedPullRequest> {
      if (self.failOpen) throw self.failOpen;
      if (opened.some((o) => o.branch === req.branch)) {
        throw new PortError("Exists", `branch ${req.branch} exists`);
      }
      opened.push(req);
      const number = opened.length + 40;
      return { number, url: `https://forge.example.internal/${req.repo}/pull/${number}` };
    },
    async readFile(req) {
      return self.files.get(`${req.repo}@${req.ref}:${req.path}`) ?? null;
    },
  };
  return self;
};
