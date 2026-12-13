// Fake media server (ADR-0034): two demo transcodes, one in software, for tests and the demo stack.
import { type MediaServerPort, PortError, type Transcode } from "@infra-plane/core";

export interface FakeMediaServerOptions {
  readonly name: string;
  /** Default: two demo transcodes, one in software (GPU not used). */
  readonly transcodes?: readonly Omit<Transcode, "at">[];
  readonly clock?: () => Date;
}

export interface FakeMediaServer extends MediaServerPort {
  setTranscodes(transcodes: readonly Omit<Transcode, "at">[]): void;
  /** While on, `listTranscodes` throws `Unreachable`. */
  setUnreachable(on: boolean): void;
}

export const demoTranscodes = (): Omit<Transcode, "at">[] => [
  { client: "Living room TV", item: "Example Film", videoCodec: "h264", hardware: true },
  { client: "Phone", item: "Example Episode", videoCodec: "h264", hardware: false },
];

export const createFakeMediaServer = (opts: FakeMediaServerOptions): FakeMediaServer => {
  const clock = opts.clock ?? (() => new Date());
  let transcodes: readonly Omit<Transcode, "at">[] = opts.transcodes ?? demoTranscodes();
  let unreachable = false;
  return {
    name: opts.name,
    kind: "fake",
    listTranscodes: async (deadline) => {
      if (deadline.getTime() <= clock().getTime()) {
        throw new PortError("Unreachable", "deadline already passed");
      }
      if (unreachable) throw new PortError("Unreachable", "media server is unreachable");
      const at = clock();
      return transcodes.map((t) => ({ ...t, at }));
    },
    setTranscodes: (next) => {
      transcodes = next;
    },
    setUnreachable: (on) => {
      unreachable = on;
    },
  };
};
