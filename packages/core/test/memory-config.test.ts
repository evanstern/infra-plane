import { describe, expect, it } from "vitest";
import { parseMemoryConfig, publicMemoryRemote } from "../src/index.js";

const parse = (env: Record<string, string>) => parseMemoryConfig(env);

describe("memory config", () => {
  it("is off with nothing set (SC5)", () => {
    const r = parse({});
    expect(r.config.adapter).toBeNull();
    expect(r.problems).toEqual([]);
  });

  it("treats blank values as unset", () => {
    expect(parse({ IP_MEMORY: "", IP_MEMORY_GIT_DIR: "  " }).problems).toEqual([]);
  });

  it("reads a git adapter", () => {
    const r = parse({ IP_MEMORY: "git", IP_MEMORY_GIT_DIR: "/data/memory" });
    expect(r.problems).toEqual([]);
    expect(r.config).toEqual({
      adapter: "git",
      git: { dir: "/data/memory", gitBin: null, remote: null, push: false, tokenEnv: null },
      ttlDays: 180,
    });
  });

  it("names the doc page for an unknown adapter and a missing directory", () => {
    expect(parse({ IP_MEMORY: "sqlite" }).problems[0]).toMatch(
      /IP_MEMORY must be git or fake.*docs\/memory\/README\.md/,
    );
    expect(parse({ IP_MEMORY: "git" }).problems[0]).toMatch(
      /IP_MEMORY_GIT_DIR is required.*docs\/memory\/git\.md/,
    );
  });

  it("refuses git keys without IP_MEMORY", () => {
    expect(parse({ IP_MEMORY_GIT_DIR: "/x" }).problems[0]).toMatch(
      /IP_MEMORY_GIT_DIR is set but IP_MEMORY is not/,
    );
  });

  it("checks the ttl", () => {
    expect(parse({ IP_MEMORY: "fake", IP_MEMORY_TTL_DAYS: "30" }).config.ttlDays).toBe(30);
    expect(parse({ IP_MEMORY: "fake", IP_MEMORY_TTL_DAYS: "0" }).problems[0]).toMatch(
      /IP_MEMORY_TTL_DAYS/,
    );
    expect(parse({ IP_MEMORY: "fake", IP_MEMORY_TTL_DAYS: "x" }).problems[0]).toMatch(
      /docs\/memory/,
    );
  });

  it("refuses the fake in production and git keys with the fake", () => {
    expect(parse({ IP_MEMORY: "fake", NODE_ENV: "production" }).problems[0]).toMatch(
      /not allowed when NODE_ENV=production/,
    );
    expect(parse({ IP_MEMORY: "fake", IP_MEMORY_GIT_DIR: "/x" }).problems[0]).toMatch(
      /for IP_MEMORY=git/,
    );
  });

  it("refuses a remote with credentials and push without a remote", () => {
    const base = { IP_MEMORY: "git", IP_MEMORY_GIT_DIR: "/d" };
    expect(
      parse({ ...base, IP_MEMORY_GIT_REMOTE: "https://user:tok@example.internal/m.git" })
        .problems[0],
    ).toMatch(/must not carry credentials/);
    expect(parse({ ...base, IP_MEMORY_GIT_REMOTE: "not a url" }).problems[0]).toMatch(
      /IP_MEMORY_GIT_REMOTE/,
    );
    expect(parse({ ...base, IP_MEMORY_GIT_PUSH: "on" }).problems[0]).toMatch(
      /needs IP_MEMORY_GIT_REMOTE/,
    );
    expect(parse({ ...base, IP_MEMORY_GIT_PUSH: "maybe" }).problems[0]).toMatch(/on or off/);
    expect(
      parse({ ...base, IP_MEMORY_GIT_REMOTE: "git@example.internal:me/memory.git" }).problems,
    ).toEqual([]);
  });

  it("takes the token by variable name, never by value", () => {
    const base = {
      IP_MEMORY: "git",
      IP_MEMORY_GIT_DIR: "/d",
      IP_MEMORY_GIT_REMOTE: "https://example.internal/m.git",
      IP_MEMORY_GIT_PUSH: "on",
    };
    expect(parse({ ...base, IP_MEMORY_GIT_TOKEN_ENV: "ghp_abc123token" }).problems[0]).toMatch(
      /NAME of an environment variable/,
    );
    expect(parse({ ...base, IP_MEMORY_GIT_TOKEN_ENV: "MEM_TOKEN" }).problems[0]).toMatch(
      /MEM_TOKEN, which is not set/,
    );
    expect(
      parse({ ...base, IP_MEMORY_GIT_TOKEN_ENV: "MEM_TOKEN", MEM_TOKEN: "x" }).problems,
    ).toEqual([]);
  });

  it("shows a remote without credentials", () => {
    expect(publicMemoryRemote("https://u:p@example.internal/m.git")).toBe(
      "https://example.internal/m.git",
    );
    expect(publicMemoryRemote("https://example.internal/m.git")).toBe(
      "https://example.internal/m.git",
    );
  });
});
