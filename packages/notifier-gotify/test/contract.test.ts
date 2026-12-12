import { notifierContract } from "@infra-plane/core/test/contract";
import { createGotifyNotifier } from "../src/index.js";
import {
  FIXTURE_TOKEN,
  REJECTED_TOKEN,
  startGotifyFixture,
} from "./fixtures/gotify-fixture-server.js";
import { closedPort } from "./ports.js";

notifierContract("notifier-gotify over the message API fixture", async () => {
  const fx = await startGotifyFixture();
  const make = (url: string, token: string) =>
    createGotifyNotifier({ name: "phone-example", baseUrl: url, token });
  const dead = await closedPort();
  return {
    notifier: make(fx.url, FIXTURE_TOKEN),
    unreachable: () => make(`http://127.0.0.1:${dead}`, FIXTURE_TOKEN),
    forbidden: () => make(fx.url, "wrong-token-do-not-leak"),
    invalid: () => make(fx.url, REJECTED_TOKEN),
    secret: "wrong-token-do-not-leak",
    cleanup: () => fx.close(),
  };
});
