// In-memory secret source (spec 057): serves the contract suite, the tests of the layers above and
// the demo stack. It holds names, folders and times only. Control methods change it out of band.
import {
  PortError,
  type SecretListing,
  type SecretMeta,
  type SecretRef,
  type SecretSourceDescription,
  type SecretSourcePort,
} from "@infra-plane/core";

export interface FakeSecretSeed {
  readonly name: string;
  readonly folder: string | null;
  readonly createdAt?: string | null;
  readonly revisedAt?: string | null;
}

export interface FakeReferenceSeed {
  readonly host: string;
  readonly stack: string;
  readonly unit: string | null;
  readonly name: string;
  readonly via: SecretRef["via"];
  readonly inlineValue?: boolean;
}

export interface FakeSecretSourceSeed {
  /** The source id from configuration. */
  readonly id: string;
  readonly secrets?: readonly FakeSecretSeed[];
  readonly references?: readonly FakeReferenceSeed[];
  /** Clock the deadline is compared with. Default: wall time. */
  readonly now?: () => Date;
}

export interface FakeSecretSource extends SecretSourcePort {
  setSecrets(secrets: readonly FakeSecretSeed[]): void;
  setReferences(references: readonly FakeReferenceSeed[]): void;
  /** While on, every call throws Unreachable. */
  setUnreachable(on: boolean): void;
  /** While on, every call throws Forbidden. */
  setForbidden(on: boolean): void;
}

export const createFakeSecretSource = (seed: FakeSecretSourceSeed): FakeSecretSource => {
  const now = seed.now ?? (() => new Date());
  let secrets = [...(seed.secrets ?? [])];
  let references = [...(seed.references ?? [])];
  let unreachable = false;
  let forbidden = false;
  const description: SecretSourceDescription = {
    id: seed.id,
    kind: "fake",
    roles: ["references", "manager"],
  };
  return {
    describe: () => ({ ...description, roles: [...description.roles] }),
    setSecrets(next) {
      secrets = [...next];
    },
    setReferences(next) {
      references = [...next];
    },
    setUnreachable(on) {
      unreachable = on;
    },
    setForbidden(on) {
      forbidden = on;
    },
    async list(deadline): Promise<SecretListing> {
      if (deadline.getTime() <= now().getTime())
        throw new PortError("Unreachable", `${seed.id} read past its deadline`);
      if (unreachable) throw new PortError("Unreachable", `${seed.id} unreachable`);
      if (forbidden) throw new PortError("Forbidden", `${seed.id} refused the credential`);
      return {
        secrets: secrets.map(
          (s): SecretMeta => ({
            sourceId: seed.id,
            name: s.name,
            folder: s.folder,
            createdAt: s.createdAt ?? null,
            revisedAt: s.revisedAt ?? null,
          }),
        ),
        references: references.map(
          (r): SecretRef => ({
            sourceId: seed.id,
            host: r.host,
            stack: r.stack,
            unit: r.unit,
            name: r.name,
            via: r.via,
            inlineValue: r.inlineValue ?? false,
          }),
        ),
        issues: [],
      };
    },
  };
};

const daysAgo = (now: Date, days: number): string =>
  new Date(now.getTime() - days * 86_400_000).toISOString();

/**
 * The demo source (quickstart): shop references and manager entries whose ages, with the demo
 * rotation rules in the server wiring, give every state, plus one inline value.
 */
export const demoSecretSource = (opts: { now?: () => Date } = {}): FakeSecretSource => {
  const now = (opts.now ?? (() => new Date()))();
  return createFakeSecretSource({
    id: "secrets-demo",
    secrets: [
      {
        name: "db-password",
        folder: "shop",
        createdAt: daysAgo(now, 400),
        revisedAt: daysAgo(now, 200),
      },
      {
        name: "api-key",
        folder: "shop",
        createdAt: daysAgo(now, 300),
        revisedAt: daysAgo(now, 170),
      },
      {
        name: "session-secret",
        folder: "blog",
        createdAt: daysAgo(now, 100),
        revisedAt: daysAgo(now, 10),
      },
      // No times: the one demo secret whose age cannot be known, so its state is `unknown`.
      { name: "legacy-token", folder: "blog", createdAt: null, revisedAt: null },
      {
        name: "backup-token",
        folder: "shared",
        createdAt: daysAgo(now, 60),
        revisedAt: daysAgo(now, 30),
      },
    ],
    references: [
      { host: "docker-example-01", stack: "shop", unit: "web", name: "DB_PASSWORD", via: "env" },
      { host: "docker-example-01", stack: "shop", unit: "web", name: "API_KEY", via: "env" },
      {
        host: "docker-example-01",
        stack: "shop",
        unit: "cache",
        name: "CACHE_TOKEN",
        via: "env-file",
      },
      {
        host: "docker-example-01",
        stack: "shop",
        unit: "web",
        name: "ADMIN_PASSWORD",
        via: "env",
        inlineValue: true,
      },
      {
        host: "docker-example-02",
        stack: "blog",
        unit: "app",
        name: "SESSION_SECRET",
        via: "compose-secret",
      },
    ],
  });
};
