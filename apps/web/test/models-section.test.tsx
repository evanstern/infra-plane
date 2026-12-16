// Spec 122 T006: Settings > Models over a fixed list, and the tools-off context bar text.
import type { ModelList } from "@infra-plane/contracts";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toolCountText } from "../app/components/assistant/context-bar";
import { JudgeCheckPanel, ModelsCard } from "../app/components/settings/models-section";
import { judgeWarning } from "../app/lib/models";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const check = (agreement: number, belowBar: boolean) => ({
  agreement,
  correct: Math.round(agreement * 20),
  total: 20,
  unparsed: 0,
  at: "2026-01-01T00:00:00.000Z",
  provider: "lan",
  model: "m1",
  stale: false,
  belowBar,
});

const provider = (name: string, url: string, local: boolean) => ({
  name,
  source: "file" as const,
  overridden: false,
  version: null,
  adapter: "openai-compatible" as const,
  url,
  key: null,
  keyAvailable: null,
  toolCalling: "auto" as const,
  timeoutMs: null,
  local,
  addressNote: local ? "192.0.2.10 is private" : "example.com is public",
  overrides: {},
  lastTest: null,
});

const role = (r: "answer" | "judge" | "tools" | "draft", p: string) => ({
  role: r,
  provider: p,
  model: "m1",
  source: "file" as const,
  version: null,
  fallback: false,
  resolved: true,
  toolCalling: r === "tools" ? ("available" as const) : null,
  probe: null,
  fileValue: null,
});

const list: ModelList = {
  fromFile: true,
  readOnly: false,
  localOnly: { value: false, source: "default", version: null },
  providers: [
    provider("lan", "http://192.0.2.10:11434/v1", true),
    provider("cloud", "https://llm.example.com/v1", false),
  ],
  roles: [
    role("answer", "lan"),
    role("judge", "cloud"),
    role("tools", "lan"),
    role("draft", "lan"),
  ],
  judge: { minAgreement: 0.9, check: check(0.7, true) },
  offLan: [
    {
      name: "cloud",
      kind: "model",
      endpoint: "https://llm.example.com",
      local: false,
      note: "public",
      sends: "prompts and excerpts",
    },
  ],
};

describe("Settings > Models", () => {
  it("shows providers, roles, local-only and the off-LAN report", () => {
    render(<ModelsCard list={list} csrf="t" onChanged={() => {}} />);
    expect(screen.getAllByText("lan").length).toBeGreaterThan(0);
    expect(screen.getAllByText("cloud").length).toBeGreaterThan(0);
    expect(screen.getByText("Providers")).toBeTruthy();
    expect(screen.getByText("Roles")).toBeTruthy();
    expect(screen.getAllByText("Local only").length).toBeGreaterThan(0);
    expect(screen.getByText("Sends data off the local network")).toBeTruthy();
    expect(screen.getByText(/prompts and excerpts/)).toBeTruthy();
  });

  it("keeps a provider to a line; address, key and where are in Edit", async () => {
    render(<ModelsCard list={list} csrf="t" onChanged={() => {}} />);
    const row = within(
      document.querySelector("[data-slot=model-provider][data-provider=cloud]") as HTMLElement,
    );
    expect(row.getByText("Not tested yet.")).toBeTruthy();
    expect(row.queryByText("https://llm.example.com/v1")).toBeNull();
    expect(row.queryByText("Off the local network")).toBeNull();
    expect(row.queryByRole("button", { name: /Remove/ })).toBeNull();
    await userEvent.click(row.getByRole("button", { name: "Edit cloud" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("https://llm.example.com/v1")).toBeTruthy();
    expect(dialog.getByText("Off the local network")).toBeTruthy();
    expect(dialog.getByText("no key")).toBeTruthy();
  });

  it("shows a role as the model on its provider; the choice is in Edit", async () => {
    render(<ModelsCard list={list} csrf="t" onChanged={() => {}} />);
    const row = within(
      document.querySelector("[data-slot=model-role][data-role=answer]") as HTMLElement,
    );
    expect(row.getByText("m1 on lan.")).toBeTruthy();
    expect(row.queryByLabelText("answer provider")).toBeNull();
    await userEvent.click(row.getByRole("button", { name: "Edit answer role" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByLabelText("answer provider")).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Save role" })).toBeTruthy();
  });

  it("warns when the judge is below the bar", () => {
    render(<ModelsCard list={list} csrf="t" onChanged={() => {}} />);
    expect(screen.getAllByText(/Judge below the quality bar/).length).toBeGreaterThan(0);
  });
});

describe("judge check panel", () => {
  it("shows the warning below the bar and none above it", () => {
    expect(judgeWarning(check(0.7, true))).toContain("Judge below the quality bar");
    expect(judgeWarning(check(0.95, false))).toBeNull();
    render(
      <JudgeCheckPanel check={check(0.7, true)} minAgreement={0.9} csrf="t" onRan={() => {}} />,
    );
    expect(screen.getByText(/Judge below the quality bar/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Run judge check" })).toBeTruthy();
  });
});

describe("context bar", () => {
  it("says tools are not available when the tools role has none", () => {
    const profile = { count: 10, toolsAvailable: false } as never;
    expect(toolCountText("inbox" as never, { status: "ready", profile } as never)).toBe(
      "Tools not available",
    );
    const ok = { count: 10 } as never;
    expect(toolCountText("inbox" as never, { status: "ready", profile: ok } as never)).toBe(
      "10 tools",
    );
  });
});
