// In-test KnowledgeStorePort and ForgeChangePort. Core tests cannot import the adapter packages.

import type { KnowledgeRecord } from "../../src/domain/knowledge.js";
import { PortError } from "../../src/ports/errors.js";
import type { ForgeChangePort, OpenPullRequestRequest } from "../../src/ports/forge-change.js";
import type { KnowledgeStorePort } from "../../src/ports/knowledge-store.js";

export interface StubKnowledge extends KnowledgeStorePort {
  readonly held: Map<string, KnowledgeRecord>;
}

export const createStubKnowledge = (opts: { readOnly?: boolean } = {}): StubKnowledge => {
  const held = new Map<string, KnowledgeRecord>();
  return {
    held,
    name: "stub-knowledge",
    kind: "stub",
    capabilities: () => ({ write: !opts.readOnly, types: ["lesson", "decision"] }),
    async put(r) {
      if (held.has(r.id)) throw new PortError("Exists", "exists");
      held.set(r.id, r);
      return r;
    },
    async get(urn) {
      return held.get(urn) ?? null;
    },
    async delete(urn) {
      return held.delete(urn);
    },
  };
};

export interface StubForge extends ForgeChangePort {
  readonly opened: OpenPullRequestRequest[];
  readonly files: Map<string, string>;
}

export const createStubForge = (files: Record<string, string> = {}): StubForge => {
  const opened: OpenPullRequestRequest[] = [];
  const held = new Map(Object.entries(files));
  return {
    name: "stub-forge",
    opened,
    files: held,
    async readFile({ repo, ref, path }) {
      return held.get(`${repo}@${ref}:${path}`) ?? null;
    },
    async openPullRequest(req) {
      opened.push(req);
      return {
        number: opened.length,
        url: `https://forge.example.internal/${req.repo}/pull/${opened.length}`,
      };
    },
  };
};
