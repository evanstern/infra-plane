// Configured wikis (spec 121): the wiki settings service over the record store, with the folder
// adapter as the one builder. The bundled app-docs wiki is built by `buildQaPorts`; this layers
// IP_WIKIS_FILE's wikis and the app's records over it, and replaces `wikis` with the service's live
// map so a wiki set in Settings reaches the docs tools on the next turn (no restart).
import { createWikiConfigService, type RecordStorePort, type WikiBuilder } from "@infra-plane/core";
import { createWikiFolder } from "@infra-plane/wiki-folder";
import type { Config } from "./config.js";
import type { QaPorts } from "./qa-wiring.js";

/** Opens a `folder` wiki: its notes are read once, and `validate()` says what is wrong. */
export const folderWikiBuilder: WikiBuilder = (entry) => {
  const wiki = createWikiFolder({
    dir: entry.path,
    name: entry.name,
    label: entry.label,
    version: entry.version.basis === "fixed" ? entry.version.value : { basis: "mtime" },
  });
  return {
    port: wiki,
    problems: wiki.validate().map((p) => ({ note: p.note, message: p.message })),
  };
};

/**
 * The Q&A ports with the wiki settings service attached. Idempotent: ports that already carry a
 * service come back unchanged, so start-up and `createApp` may both call it. The records are read
 * by `refresh()`: start-up awaits it; `createApp` starts it and the service is consistent by the
 * time the first request is served.
 */
export const withWikis = (
  qa: QaPorts,
  deps: {
    readonly store: RecordStorePort;
    readonly clock: () => Date;
    readonly config: Pick<Config, "wikis">;
    readonly build?: WikiBuilder;
  },
): QaPorts => {
  if (qa.wikiConfig) return qa;
  const bundled = qa.wikiBundled;
  const service = createWikiConfigService({
    store: deps.store,
    clock: deps.clock,
    fileEntries: deps.config.wikis,
    build: deps.build ?? folderWikiBuilder,
    ...(bundled?.port ? { bundled: { port: bundled.port, problems: bundled.problems } } : {}),
    ...(bundled?.error ? { bundledError: bundled.error } : {}),
  });
  return { ...qa, wikis: service.wikis, wikiConfig: service };
};
