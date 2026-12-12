import { imageUpdateSourceContract } from "@infra-plane/core/test/contract";
import { createFakeDesiredState } from "@infra-plane/desired-fake";
import { createRegistrySource } from "../src/index.js";
import { startFakeRegistry } from "./fake-registry.js";

imageUpdateSourceContract("image-updates-registry", async () => {
  const reg = await startFakeRegistry({ repos: { "team/web": ["1.0.0", "1.1.0", "latest"] } });
  const ds = createFakeDesiredState({
    id: "iac",
    stacks: [
      {
        host: "node-a",
        stack: "shop",
        units: [{ name: "web", image: `${reg.host}/team/web:1.0.0` }],
      },
    ],
  });
  const good = createRegistrySource({ id: "reg", desiredState: ds, plainHttp: true });
  let down = false;
  const port: typeof good = {
    describe: () => good.describe(),
    listFindings: (d) =>
      down
        ? createRegistrySource({
            id: "reg",
            desiredState: createFakeDesiredState({
              id: "iac",
              stacks: [
                {
                  host: "node-a",
                  stack: "shop",
                  units: [{ name: "web", image: "127.0.0.1:1/team/web:1.0.0" }],
                },
              ],
            }),
            plainHttp: true,
          }).listFindings(d)
        : good.listFindings(d),
  };
  return {
    port,
    expected: { id: "reg", adapter: "registry", proposes: false },
    expectedIds: [`${reg.host}/team/web@1.1.0`],
    async breakSource() {
      down = true;
      return async () => {
        down = false;
      };
    },
    cleanup: () => reg.close(),
  };
});
