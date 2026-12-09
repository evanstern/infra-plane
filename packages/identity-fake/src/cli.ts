// Starts the fake OIDC issuer from environment variables, for the demo stack.
import { startFakeIssuer } from "./issuer.js";

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} is required`);
    process.exit(1);
  }
  return value;
};

const port = Number(process.env.IP_FAKE_ISSUER_PORT ?? "9000");
const issuerUrl = process.env.IP_FAKE_ISSUER_URL;

const issuer = await startFakeIssuer({
  port,
  host: process.env.IP_FAKE_ISSUER_HOST ?? "127.0.0.1",
  ...(issuerUrl ? { issuerUrl } : {}),
  defaultLoginHint: process.env.IP_FAKE_ISSUER_DEFAULT_USER ?? "operator@example.internal",
  clients: [
    {
      clientId: required("IP_FAKE_ISSUER_CLIENT_ID"),
      clientSecret: required("IP_FAKE_ISSUER_CLIENT_SECRET"),
      redirectUris: [required("IP_FAKE_ISSUER_REDIRECT_URI")],
    },
  ],
});

console.log(`fake OIDC issuer listening at ${issuer.issuer}`);

const stop = (): void => {
  issuer.close().finally(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
