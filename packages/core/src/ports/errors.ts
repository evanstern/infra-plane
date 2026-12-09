// Typed errors shared by every port. Adapters translate vendor failures into these;
// the core never sees a vendor error (constitution Principle II).

export type PortErrorCode =
  | "Unreachable"
  | "NotFound"
  | "Forbidden"
  | "Conflict"
  | "Invalid"
  | "Exists"
  | "VersionConflict"
  | "Unsupported";

export class PortError extends Error {
  readonly code: PortErrorCode;

  constructor(code: PortErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = `PortError(${code})`;
    this.code = code;
  }
}

export const isPortError = (err: unknown, code?: PortErrorCode): err is PortError =>
  err instanceof PortError && (code === undefined || err.code === code);
