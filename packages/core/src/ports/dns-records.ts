// Dns-records port (ADR-0062, spec 074): the DNS records infra-plane manages on one DNS server.
// `listLive` returns every record the server holds (so unmanaged ones can be shown); `apply` writes
// exactly the changes it is handed and never touches a record outside the managed set the adapter
// was built with, except to adopt one the change names. Adapters throw only NetworkError.
import type { DnsRecordType } from "@infra-plane/contracts";
import type { ChangeResult } from "./network.js";

export type { DnsRecordType };

export interface DnsDescription {
  /** The instance id from configuration. */
  readonly id: string;
  /** "pihole" | "fake" | later others. */
  readonly adapter: string;
}

export interface DnsRecord {
  readonly name: string;
  readonly type: DnsRecordType;
  readonly value: string;
}

export interface DnsChange {
  readonly op: "add" | "change" | "remove";
  readonly name: string;
  readonly type: DnsRecordType;
  /** The value to hold; null for a remove. */
  readonly value: string | null;
  /** The value the record has now, for a change or remove; null for an add. */
  readonly previous: string | null;
  /** True when a change takes over a record infra-plane did not create (`adopt: true`). */
  readonly adopt: boolean;
}

/** `<name> <type>`: how a record is keyed in the managed set. */
export const dnsKey = (r: { readonly name: string; readonly type: string }): string =>
  `${r.name} ${r.type}`;

export interface DnsRecordsPort {
  describe(): DnsDescription;
  /** Every record on the server, sorted by name then type. Throws NetworkError. */
  listLive(deadline: Date): Promise<readonly DnsRecord[]>;
  /**
   * Applies the changes and reports each. A change or remove of a record outside the managed set
   * (and not adopted) is refused as `conflict`, as is one whose `previous` no longer matches. An
   * add over an existing record of the same name and type is a `conflict`. A past `deadline`
   * throws NetworkError `timeout`.
   */
  apply(changes: readonly DnsChange[], deadline: Date): Promise<readonly ChangeResult[]>;
}
