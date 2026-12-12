import { createPaperclipFixture, type PaperclipFixture } from "../src/index.js";

/** A clock that moves one second per call, so every timestamp is distinct and ordered. */
export const tickingClock = (start = Date.UTC(2026, 11, 12, 9, 0, 0)): (() => Date) => {
  let t = start;
  return () => {
    t += 1000;
    return new Date(t);
  };
};

export interface Harness {
  readonly fixture: PaperclipFixture;
  readonly url: string;
  readonly options: {
    baseUrl: string;
    apiKey: string;
    company: string;
    agent: string;
    project: string;
  };
  close(): Promise<void>;
}

export const startFixture = async (): Promise<Harness> => {
  const fixture = createPaperclipFixture({ now: tickingClock() });
  const { url } = await fixture.listen();
  return {
    fixture,
    url,
    options: {
      baseUrl: url,
      apiKey: fixture.apiKey,
      company: fixture.company,
      agent: "agent-example",
      project: "project-example",
    },
    close: () => fixture.close(),
  };
};
