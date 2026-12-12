// Media-server port (ADR-0034, spec 062): what a media server is transcoding right now, in neutral
// nouns. Emby is the first adapter. Read-only. Adapters throw only PortError with codes
// Unreachable | Forbidden | Invalid, and never put a credential in a message.

export interface Transcode {
  /** The playing client's name, as the server reports it. */
  readonly client: string;
  /** The item's title, or null when the server does not say. */
  readonly item: string | null;
  /** The video codec being produced, or null when the server does not say. */
  readonly videoCodec: string | null;
  /** True when a hardware encoder is used, false for software, null when the server does not say. */
  readonly hardware: boolean | null;
  readonly at: Date;
}

export interface MediaServerPort {
  /** The server name from configuration. */
  readonly name: string;
  /** "emby" | "fake" | later others. */
  readonly kind: string;
  /** Current transcodes only; direct play and direct stream are not listed. A `deadline` already past throws Unreachable. */
  listTranscodes(deadline: Date): Promise<Transcode[]>;
}
