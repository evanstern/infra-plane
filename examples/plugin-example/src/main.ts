// Runs the example plugin: `node dist/main.js [port]`, or PORT in the environment (default 8787).
// An optional bearer token is read from the variable named by PLUGIN_TOKEN_ENV (default
// EXAMPLE_PLUGIN_TOKEN); with none set the plugin is open, which suits loopback only.
import { startExamplePlugin } from "./index.js";

const port = Number(process.argv[2] ?? process.env.PORT ?? 8787);
const token = process.env[process.env.PLUGIN_TOKEN_ENV ?? "EXAMPLE_PLUGIN_TOKEN"];
const host = process.env.HOST ?? "127.0.0.1";
const running = await startExamplePlugin(port, { host, ...(token ? { token } : {}) });
console.log(`example plugin listening on ${running.url}`);
