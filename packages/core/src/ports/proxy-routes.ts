// Proxy-routes port (ADR-0062, spec 074): reverse-proxy routes that infra-plane declares, in
// neutral nouns. An adapter renders a resolved route to the text the proxy reads (`render`), lists
// what is live as the same kind of text (`listLive`) and writes or removes exactly the items it is
// handed (`apply`). It only ever touches items it owns. Comparison is by text, so `render` is
// deterministic. Adapters throw only NetworkError.
import type { ChangeResult } from "./network.js";

/** A declared route after its target was resolved to a URL. */
export interface ResolvedRoute {
  readonly name: string;
  readonly hosts: readonly string[];
  readonly path: string | null;
  /** The URL the proxy sends matching requests to. */
  readonly target: string;
  readonly entryPoints: readonly string[];
  readonly middlewares: readonly string[];
  readonly tls: boolean | string;
}

export interface ProxyDescription {
  /** The instance id from configuration. */
  readonly id: string;
  /** "traefik-file" | "fake" | later others. */
  readonly adapter: string;
}

/** What `render` makes of one route, and what `listLive` reads of one managed item. */
export interface RouteFile {
  readonly name: string;
  /** The file name inside the managed directory. */
  readonly file: string;
  readonly content: string;
}

export interface RouteChange {
  readonly op: "add" | "change" | "remove";
  readonly name: string;
  readonly file: string;
  /** The text to write; null for a remove. */
  readonly content: string | null;
}

export interface ProxyRoutesPort {
  describe(): ProxyDescription;
  /** Every managed item that is live now, sorted by name. Throws NetworkError. */
  listLive(deadline: Date): Promise<readonly RouteFile[]>;
  /** The text for each route, in the order given. Pure: nothing is read or written. */
  render(routes: readonly ResolvedRoute[]): readonly RouteFile[];
  /**
   * Writes and removes the given items and reports each. An item the adapter does not own, or
   * that is not what the change expects, is refused as `conflict`. A past `deadline` throws
   * NetworkError `timeout`.
   */
  apply(changes: readonly RouteChange[], deadline: Date): Promise<readonly ChangeResult[]>;
}
