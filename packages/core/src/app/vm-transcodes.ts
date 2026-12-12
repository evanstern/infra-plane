// Transcodes on a VM (spec 062, FR-003): the media servers placed on a VM, directly (`vm:<vmid>`)
// or through a stack that runs on it (`stack:<host>/<stack>`), read through the media-server port.
// A server that cannot be read is reported as unreachable; it never fails the whole read.
import type { VmTranscodesView } from "@infra-plane/contracts";
import type { MediaServerPort } from "../ports/media-server.js";
import type { RuntimeInventoryService } from "./runtime-inventory.js";

export interface MediaPlacement {
  readonly port: MediaServerPort;
  /** `vm:<vmid>` or `stack:<host>/<stack>`. */
  readonly entity: string;
}

export interface VmTranscodesService {
  /** The placements that resolve to this VM, as `{ name, kind }`. Empty means the tab shows nothing. */
  serversOn(vmid: number): readonly { name: string; kind: string }[];
  forVm(vmid: number): Promise<VmTranscodesView>;
}

export interface VmTranscodesOptions {
  readonly placements: readonly MediaPlacement[];
  /** Resolves `stack:` placements to the VM their host runs on. */
  readonly runtime?: Pick<RuntimeInventoryService, "host">;
  readonly clock?: () => Date;
  /** Per-server read deadline. Default 4000 ms. */
  readonly deadlineMs?: number;
}

export const createVmTranscodes = (opts: VmTranscodesOptions): VmTranscodesService => {
  const clock = opts.clock ?? (() => new Date());
  const deadlineMs = opts.deadlineMs ?? 4000;

  const vmidOf = (entity: string): number | null => {
    const vm = /^vm:([1-9][0-9]*)$/.exec(entity);
    if (vm) return Number(vm[1]);
    const stack = /^stack:([^/]+)\/.+$/.exec(entity);
    if (stack && opts.runtime) return opts.runtime.host(stack[1] as string)?.vmid ?? null;
    return null;
  };
  const on = (vmid: number) => opts.placements.filter((p) => vmidOf(p.entity) === vmid);

  return {
    serversOn: (vmid) => on(vmid).map((p) => ({ name: p.port.name, kind: p.port.kind })),
    async forVm(vmid) {
      const deadline = new Date(Date.now() + deadlineMs);
      const results = await Promise.all(
        on(vmid).map(async (p) => {
          try {
            return { p, list: await p.port.listTranscodes(deadline) };
          } catch {
            return { p, list: null };
          }
        }),
      );
      return {
        vmid,
        servers: results.map(({ p, list }) => ({
          name: p.port.name,
          kind: p.port.kind,
          reachable: list !== null,
        })),
        transcodes: results.flatMap(({ p, list }) =>
          (list ?? []).map((t) => ({
            server: p.port.name,
            client: t.client,
            item: t.item,
            codec: t.videoCodec,
            hardware: t.hardware,
          })),
        ),
        readAt: clock().toISOString(),
      };
    },
  };
};
