// The env root-secret adapter (spec 115 D3): the root secrets a deployment already holds in its
// environment or files. The composition root names, per ref, a function that reads the value (a
// variable, or a file named by `X_FILE`); the adapter calls it for one `read` and keeps nothing.
import { PortError } from "../../ports/errors.js";
import type { RootSecretPort, RootSecretRef } from "../../ports/root-secret.js";

export interface EnvRootSecretOptions {
  /** Readers by ref name. A reader throws or returns "" when its secret is unset. */
  readonly sources: Readonly<Record<string, () => string | Promise<string>>>;
}

export const createEnvRootSecret = (opts: EnvRootSecretOptions): RootSecretPort => ({
  name: "env",
  async read(ref: RootSecretRef, deadline: Date): Promise<string> {
    if (deadline.getTime() <= Date.now()) {
      throw new PortError("Unreachable", "root secret read past its deadline");
    }
    const reader = Object.hasOwn(opts.sources, ref.name) ? opts.sources[ref.name] : undefined;
    if (reader === undefined) throw new PortError("NotFound", `no root secret named ${ref.name}`);
    let value: string;
    try {
      value = await reader();
    } catch {
      throw new PortError("Unreachable", `the root secret ${ref.name} cannot be read`);
    }
    if (value === "") throw new PortError("NotFound", `the root secret ${ref.name} is not set`);
    return value;
  },
});
