// Spec 076 T012: the form's pure parts: starting values, the request values, what is missing.
import type { ProvisioningProfileView } from "@infra-plane/contracts";
import { describe, expect, it } from "vitest";
import {
  cloneWords,
  initialForm,
  missingFields,
  proposalPath,
  provisionPath,
  refusedField,
  requestValues,
  templatesOn,
} from "../app/lib/provisioning";

const profile = {
  id: "demo-vm",
  label: "Demo VM",
  workspace: "compute",
  repo: "example/infra",
  base: "main",
  path: "vms/{name}.tf",
  format: "hcl",
  hasCloudInit: true,
  available: true,
  unavailableReason: null,
  fields: [
    { field: { name: "name", type: "string", help: "", required: true }, options: null },
    {
      field: {
        name: "node",
        type: "enum",
        help: "",
        required: true,
        enum: { source: "hv:nodes", values: [] },
      },
      options: ["node-a", "node-b"],
    },
    {
      field: {
        name: "disk",
        type: "enum",
        help: "",
        required: true,
        enum: { source: "hv:storages", values: [] },
      },
      options: ["local"],
    },
    { field: { name: "cores", type: "int", help: "", required: true, default: 2 }, options: null },
    { field: { name: "tags", type: "list", help: "", required: false }, options: null },
    {
      field: { name: "start", type: "bool", help: "", required: false, default: true },
      options: null,
    },
  ],
} as unknown as ProvisioningProfileView;

describe("provisioning form", () => {
  it("starts from defaults, the node the page asked for and a picker with one option", () => {
    expect(initialForm(profile, { node: "node-b" })).toEqual({
      name: "",
      node: "node-b",
      disk: "local",
      cores: "2",
      tags: "",
      start: true,
    });
    expect(initialForm(profile, { node: "elsewhere" }).node).toBe("");
  });

  it("builds typed values: numbers, a list of lines, a boolean, and leaves empty optionals out", () => {
    const form = {
      name: " web-a ",
      node: "node-a",
      disk: "local",
      cores: "4",
      tags: "a\n\n b ",
      start: false,
    };
    expect(requestValues(profile, form)).toEqual({
      name: "web-a",
      node: "node-a",
      disk: "local",
      cores: 4,
      tags: ["a", "b"],
      start: false,
    });
    expect(requestValues(profile, { ...form, tags: "", cores: "four" })).toMatchObject({
      cores: "four",
    });
    expect("tags" in requestValues(profile, { ...form, tags: "" })).toBe(false);
  });

  it("names the required fields that have no value", () => {
    expect(missingFields(profile, initialForm(profile))).toEqual({
      name: "A value is required",
      node: "A value is required",
    });
    expect(missingFields(profile, { ...initialForm(profile), name: "x", node: "node-a" })).toEqual(
      {},
    );
  });

  it("reads the field a refusal names", () => {
    expect(refusedField({ field: "cores" })).toBe("cores");
    expect(refusedField(undefined)).toBeNull();
    expect(refusedField({ field: 3 })).toBeNull();
  });

  it("addresses", () => {
    expect(provisionPath()).toBe("/provision");
    expect(provisionPath("node a")).toBe("/provision?node=node%20a");
    expect(proposalPath("urn:x/1")).toBe("/estate/vms/proposals/urn%3Ax%2F1");
  });

  it("lists a node's templates and says when clones are unknown", () => {
    const list = [
      { node: "n1", vmid: 2, name: "b", clones: [5] },
      { node: "n1", vmid: 1, name: "a", clones: null },
      { node: "n2", vmid: 3, name: "c", clones: [] },
    ];
    expect(templatesOn(list, "n1").map((t) => t.name)).toEqual(["a", "b"]);
    expect(cloneWords(list[1] as never, () => null)).toEqual({ known: false, names: [] });
    expect(cloneWords(list[0] as never, (id) => (id === 5 ? "web" : null))).toEqual({
      known: true,
      names: [{ vmid: 5, name: "web" }],
    });
  });
});
