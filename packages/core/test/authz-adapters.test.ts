import { createFakeAuthorization, createLegacyAuthorization } from "../src/index.js";
import { authorizationContract } from "./contract/index.js";

authorizationContract("legacy", () => createLegacyAuthorization(), { semantics: "any" });
authorizationContract("fake", () => createFakeAuthorization(), { semantics: "any" });
