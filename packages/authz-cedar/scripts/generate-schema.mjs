// Writes policies/generated.cedarschema from the operation registry (ADR-0133). Run after a build:
//   pnpm --filter @infra-plane/authz-cedar run generate
// A test fails when the committed file is stale.
import { writeFileSync } from "node:fs";
import { operationRegistry, toolActionSpecs } from "@infra-plane/core";
import { generatedSchemaText } from "../dist/index.js";

const out = new URL("../policies/generated.cedarschema", import.meta.url);
writeFileSync(out, generatedSchemaText(toolActionSpecs(operationRegistry.list)));
console.log(`wrote ${out.pathname}`);
