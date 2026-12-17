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

const rate = (hits: number, total: number, parse = 0) => ({
  hits,
  total,
  parse,
  rate: hits / total,
  low: Math.max(0, hits / total - 0.08),
  high: Math.min(1, hits / total + 0.08),
});

/** A judge check with the given TPR and TNR over 45 cases per label. */
const check = (tpr: number, tnr: number, below: Array<"tpr" | "tnr"> = []) => ({
  agreement: (tpr + tnr) / 2,
  correct: Math.round(tpr * 45) + Math.round(tnr * 45),
  total: 90,
  unparsed: 0,
  tpr: rate(Math.round(tpr * 45), 45),
  tnr: rate(Math.round(tnr * 45), 45),
  legacy: false,
  at: "2026-01-01T00:00:00.000Z",
  provider: "lan",
  model: "m1",
  stale: false,
  belowBar: below.length > 0,
  below,
});

const legacyCheck = {
  agreement: 0.7,
  correct: 14,
  total: 20,
  unparsed: 0,
  tpr: null,
  tnr: null,
  legacy: true,
  at: "2026-01-01T00:00:00.000Z",
  provider: "lan",
  model: "m1",
  stale: true,
  belowBar: true,
  below: ["agreement" as const],
};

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
  judge: { minAgreement: 0.9, minTpr: 0.9, minTnr: 0.9, check: check(0.7, 0.95, ["tpr"]) },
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
  const bars = { minTpr: 0.9, minTnr: 0.8 };

  it("shows the warning below the bar and none above it", () => {
    expect(judgeWarning(check(0.7, 0.95, ["tpr"]))).toContain("Judge below the quality bar");
    expect(judgeWarning(check(0.95, 0.95))).toBeNull();
    render(
      <JudgeCheckPanel check={check(0.7, 0.95, ["tpr"])} {...bars} csrf="t" onRan={() => {}} />,
    );
    expect(screen.getByText(/Judge below the quality bar/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Run judge check" })).toBeTruthy();
  });

  it("names the failing rate in the warning", () => {
    expect(judgeWarning(check(0.8, 0.95, ["tpr"]))).toMatch(/unsupported claims.*TPR 80%/);
    expect(judgeWarning(check(0.95, 0.6, ["tnr"]))).toMatch(/supported claims.*TNR 60%/);
    const both = judgeWarning(check(0.5, 0.5, ["tpr", "tnr"])) ?? "";
    expect(both).toMatch(/TPR/);
    expect(both).toMatch(/TNR/);
  });

  it("shows both rates with their intervals and the bars", () => {
    render(<JudgeCheckPanel check={check(0.9, 0.8)} {...bars} csrf="t" onRan={() => {}} />);
    const text = document.querySelector("[data-slot=judge-check-result]")?.textContent ?? "";
    expect(text).toContain("41 of 45");
    expect(text).toContain("95% interval");
    expect(screen.getByText(/at least 90%/)).toBeTruthy();
    expect(screen.getByText(/at least 80%/)).toBeTruthy();
  });

  it("counts parse failures apart from the rates", () => {
    const c = { ...check(0.9, 0.9), unparsed: 3, tpr: rate(40, 45, 2), tnr: rate(40, 45, 1) };
    render(<JudgeCheckPanel check={c} {...bars} csrf="t" onRan={() => {}} />);
    expect(screen.getByText(/3 without a usable verdict/)).toBeTruthy();
  });

  it("shows an old result as agreement only, stale, and asks for a new run", () => {
    render(<JudgeCheckPanel check={legacyCheck} {...bars} csrf="t" onRan={() => {}} />);
    expect(screen.getAllByText(/70% agreement/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Stale/)).toBeTruthy();
    expect(document.querySelector("[data-slot=judge-check-result]")?.textContent).not.toMatch(
      /positive rate/i,
    );
    expect(screen.getByText(/run the check again/i)).toBeTruthy();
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
