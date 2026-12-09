import * as build from "virtual:react-router/server-build";
import type { WebLoadContext, WebRequestHandler } from "@infra-plane/core";
import { createRequestHandler, RouterContextProvider, type ServerBuild } from "react-router";
import { webContext } from "./app/context";

/** Wraps the built React Router app. The Hono server calls it with the raw request. */
export function createWebHandler(): WebRequestHandler {
  const handler = createRequestHandler(build as unknown as ServerBuild);
  return (request: Request, context: WebLoadContext) => {
    const provider = new RouterContextProvider();
    provider.set(webContext, context);
    return handler(request, provider);
  };
}
