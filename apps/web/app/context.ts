import type { WebLoadContext } from "@infra-plane/core";
import { createContext } from "react-router";

/** Router context key for the server-provided load context. Set in server.ts, read by loaders. */
export const webContext = createContext<WebLoadContext>();
