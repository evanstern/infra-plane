// Spec 076 T003: rendering and escaping (R4), the cloud-init preview and profile validation.
import { type ProvisioningProfile, provisioningProfileSchema } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  checkPlaceholders,
  filePathFor,
  normalizeValues,
  ProvisioningError,
  renderCloudInit,
  renderProposalFile,
  renderTemplate,
} from "../src/app/provisioning/render.js";

const profile = (extra: Partial<ProvisioningProfile> = {}): ProvisioningProfile =>
  provisioningProfileSchema.parse({
    id: "demo",
    label: "Demo",
    workspace: "main",
    repo: "example/iac",
    path: "vms/{name}.tf",
    template: "templates/vm.tf.tmpl",
    cloudInit: "templates/init.yaml.tmpl",
    fields: [
      { name: "name", type: "string", pattern: "[a-z0-9-]+" },
      { name: "cores", type: "int", min: 1, max: 8, default: 2 },
      { name: "note", type: "string", required: false, max: 80 },
      { name: "flavor", type: "enum", enum: { source: "static", values: ["small", "large"] } },
      { name: "node", type: "enum", enum: { source: "hv:nodes" } },
      { name: "dhcp", type: "bool", default: true },
      { name: "tags", type: "list", required: false, max: 3 },
    ],
    ...extra,
  });

const raw = {
  name: "web-a",
  flavor: "small",
  node: "node-a",
};
const opts = { node: ["node-a", "node-b"] };

const field = (p: ProvisioningProfile, name: string) => {
  const f = p.fields.find((x) => x.name === name);
  if (!f) throw new Error(name);
  return f;
};

describe("normalizeValues", () => {
  it("fills defaults and coerces form strings", () => {
    const v = normalizeValues(profile(), { ...raw, cores: "4", dhcp: "false" }, opts);
    expect(v).toMatchObject({ name: "web-a", cores: 4, dhcp: false, flavor: "small" });
    expect(normalizeValues(profile(), raw, opts)).toMatchObject({ cores: 2, dhcp: true });
  });

  it("names the profile, the field and the page in every refusal", () => {
    const bad = (values: Record<string, unknown>): ProvisioningError => {
      try {
        normalizeValues(profile(), values, opts);
      } catch (e) {
        expect(e).toBeInstanceOf(ProvisioningError);
        return e as ProvisioningError;
      }
      throw new Error("expected a refusal");
    };
    const e = bad({ ...raw, cores: 99 });
    expect(e.code).toBe("vm.field_invalid");
    expect(e.field).toBe("cores");
    expect(e.message).toContain("demo");
    expect(e.message).toContain("cores");
    expect(e.message).toContain("docs/provisioning.md");
    expect(bad({ ...raw, cores: 1.5 }).field).toBe("cores");
    expect(bad({ ...raw, name: "Web A" }).field).toBe("name");
    expect(bad({ flavor: "small", node: "node-a" }).field).toBe("name");
    expect(bad({ ...raw, flavor: "huge" }).field).toBe("flavor");
    expect(bad({ ...raw, node: "node-z" }).field).toBe("node");
    expect(bad({ ...raw, tags: ["a", "b", "c", "d"] }).field).toBe("tags");
    expect(bad({ ...raw, note: "x".repeat(81) }).field).toBe("note");
    expect(bad({ ...raw, surprise: 1 }).field).toBe("surprise");
    expect(bad({ ...raw, dhcp: "maybe" }).field).toBe("dhcp");
  });

  it("refuses an hv enum with no resolved options, and a name that is not a DNS label", () => {
    expect(() => normalizeValues(profile(), raw, {})).toThrow(/node/);
    expect(() => normalizeValues(profile(), { ...raw, name: "-x" }, opts)).toThrow(/name/);
  });
});

describe("escaping by format", () => {
  const p = profile();
  const render = (format: "hcl" | "json" | "yaml", text: string, v: Record<string, unknown>) =>
    renderTemplate({
      profile: p,
      format,
      template: text,
      values: { ...normalizeValues(p, { ...raw, ...v }, opts) },
    });

  it("hcl: escapes quotes, backslashes and interpolation; inserts numbers and bools bare", () => {
    const out = render(
      "hcl",
      'name = "{{name}}"\nnote = "{{note}}"\ncores = {{cores}}\ndhcp = {{dhcp}}',
      {
        note: 'say "hi" \\ ${evil} %{evil}',
      },
    );
    expect(out).toContain('note = "say \\"hi\\" \\\\ $${evil} %%{evil}"');
    expect(out).toContain("cores = 2");
    expect(out).toContain("dhcp = true");
  });

  it("hcl: a newline cannot be escaped and is refused naming the field", () => {
    expect(() => render("hcl", 'note = "{{note}}"', { note: "a\nb" })).toThrow(/note/);
    expect(() => render("hcl", 'note = "{{note}}"', { note: "a\u0000b" })).toThrow(/note/);
  });

  it("hcl: lists become quoted lists of escaped strings", () => {
    expect(render("hcl", "tags = {{tags}}", { tags: ['a"b', "c"] })).toBe('tags = ["a\\"b", "c"]');
  });

  it("json: strings are JSON strings, so a quote cannot end one", () => {
    const out = render("json", '{"note": {{note}}, "cores": {{cores}}}', { note: 'a"b\nc' });
    expect(JSON.parse(out)).toEqual({ note: 'a"b\nc', cores: 2 });
  });

  it("yaml: strings are quoted scalars and survive a round trip", async () => {
    const { parse } = await import("yaml");
    const out = render("yaml", "note: {{note}}\ntags: {{tags}}\ncores: {{cores}}", {
      note: "a: b # c\nd",
      tags: ["x: y", "- z"],
    });
    expect(parse(out)).toEqual({ note: "a: b # c\nd", tags: ["x: y", "- z"], cores: 2 });
  });

  it("an escaped value never changes the number of placeholders or runs a nested one", () => {
    const out = render("hcl", 'a = "{{note}}"\nb = "{{name}}"', { note: "{{name}}" });
    expect(out).toContain('a = "{{name}}"');
    expect(out).toContain('b = "web-a"');
  });

  it("a secret reference is left as written, never filled", () => {
    const out = render("yaml", "password: {{secret:VM_ROOT}}\nname: {{name}}", {});
    expect(out).toContain("password: {{secret:VM_ROOT}}");
    expect(out).toContain('name: "web-a"');
  });

  it("a field of the profile that is not in the values is refused, not left blank", () => {
    expect(() =>
      renderTemplate({
        profile: p,
        format: "hcl",
        template: "x = {{note}}",
        values: { name: "a" },
      }),
    ).toThrow(/note/);
  });
});

describe("placeholders in a template", () => {
  it("accepts fields and secret references, refuses an unknown name", () => {
    const p = profile();
    expect(() =>
      checkPlaceholders(p, "a {{name}} {{cores}} {{secret:ROOT_PW}}", "template"),
    ).not.toThrow();
    const err = (() => {
      try {
        checkPlaceholders(p, "a {{nope}}", "template");
      } catch (e) {
        return e as ProvisioningError;
      }
      return null;
    })();
    expect(err?.code).toBe("vm.field_invalid");
    expect(err?.message).toContain("nope");
    expect(err?.message).toContain("demo");
    expect(err?.message).toContain("docs/provisioning.md");
  });
});

describe("the proposal file and the cloud-init preview", () => {
  const p = profile();
  const values = normalizeValues(p, raw, opts);

  it("renders the path, content and a stable hash", () => {
    const a = renderProposalFile(p, 'name = "{{name}}"\n', values);
    const b = renderProposalFile(p, 'name = "{{name}}"\n', values);
    expect(a.path).toBe("vms/web-a.tf");
    expect(a.content).toBe('name = "web-a"\n');
    expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(a.sha256).toBe(b.sha256);
    expect(filePathFor(p, "web-a")).toBe("vms/web-a.tf");
    const nested = profile({ workspacePath: "infra/compute/" });
    expect(renderProposalFile(nested, "x", values).path).toBe("infra/compute/vms/web-a.tf");
    expect(filePathFor(nested, "web-a")).toBe("vms/web-a.tf");
  });

  it("renders cloud-init as yaml whatever the file format, with secrets only as references", () => {
    const ci = renderCloudInit(
      profile({ format: "json" }),
      "hostname: {{name}}\npassword: {{secret:ROOT_PW}}\n",
      values,
    );
    expect(ci.path).toBe("templates/init.yaml.tmpl");
    expect(ci.content).toBe('hostname: "web-a"\npassword: {{secret:ROOT_PW}}\n');
    expect(field(p, "name").type).toBe("string");
  });

  it("refuses a path that would leave the repository", () => {
    const q = { ...p, path: "vms/{name}.tf" };
    expect(() => filePathFor(q, "../x")).toThrow(ProvisioningError);
  });
});
