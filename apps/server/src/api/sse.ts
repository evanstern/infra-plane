// Shared by the server-sent event streams (inventory and Q&A).

/** How often a quiet stream writes a comment line, so a proxy does not close it as idle. */
export const HEARTBEAT_MS = 15_000;
