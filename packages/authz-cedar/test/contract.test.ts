import { authorizationContract } from "@infra-plane/core/test/contract";
import { createCedarAuthorization } from "../src/index.js";

authorizationContract("authz-cedar", () => createCedarAuthorization(), { semantics: "roles" });
