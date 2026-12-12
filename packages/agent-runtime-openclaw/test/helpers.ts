import { createOpenClawFixture, type OpenClawFixture } from "../src/index.js";

export interface Harness {
  readonly fixture: OpenClawFixture;
  readonly options: { url: string; token: string; agent: string };
  close(): Promise<void>;
}

export const startFixture = async (): Promise<Harness> => {
  const fixture = createOpenClawFixture();
  const { url } = await fixture.listen();
  return {
    fixture,
    options: { url, token: fixture.token, agent: "agent-example" },
    close: () => fixture.close(),
  };
};
