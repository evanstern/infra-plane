// The `plugins` realm section / `IP_PLUGINS_FILE` (spec 126, D3): the out-of-process adapter plugins
// an operator runs, each reached by address. A bearer token is named by an environment variable
// (`tokenEnv`), never written in the file (ADR-0002, ADR-0115).
import { z } from "zod";

/** The name a port's `plugin:` field refers to. */
export const pluginNameSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, {
    error:
      "must be 1 to 64 letters, digits, dots, dashes or underscores, starting with a letter or digit",
  })
  .meta({ description: "The plugin's name; ports refer to it with `plugin`." });

export const pluginEntrySchema = z
  .strictObject({
    name: pluginNameSchema,
    url: z.string().meta({ description: "The plugin's MCP endpoint (http or https)." }),
    tokenEnv: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, { error: "must be an environment variable name" })
      .meta({ description: "The variable that holds the bearer token. Never the token itself." })
      .optional(),
    deadlineMs: z
      .number()
      .int()
      .min(100)
      .max(120_000)
      .meta({ description: "Bound on one call to the plugin, in milliseconds (default 10000)." })
      .optional(),
  })
  .meta({ description: "One plugin." });
export type PluginEntry = z.infer<typeof pluginEntrySchema>;

export const pluginsFileSchema = z
  .array(pluginEntrySchema)
  .meta({ description: "Out-of-process adapter plugins (docs/plugins.md)." });
export type PluginsFile = z.infer<typeof pluginsFileSchema>;

// --- Settings view (spec 126 D8) -------------------------------------------------------------

/** One port source that an out-of-process plugin fills, as the configuration names it. */
export const pluginUseSchema = z.object({
  port: z.enum(["checks", "logs", "metrics", "expiry"]),
  /** The health source, log store or expiry source name in its own configuration. */
  source: z.string(),
});
export type PluginUse = z.infer<typeof pluginUseSchema>;

/** The outcome of one `plugin.describe`. Never carries a payload beyond the declared names. */
export const pluginCheckSchema = z.object({
  ok: z.boolean(),
  at: z.string(),
  /** The plugin's own name and version as it declared them; null when it could not be described. */
  pluginName: z.string().nullable(),
  version: z.string().nullable(),
  protocol: z.number().int().nullable(),
  ports: z.array(z.string()),
  /** The reason, naming the plugin and never a payload or token; null on success. */
  error: z.string().nullable(),
});
export type PluginCheck = z.infer<typeof pluginCheckSchema>;

export const pluginViewSchema = z.object({
  name: z.string(),
  /** The host (and port) of the plugin's URL; the path and any credentials are left out. */
  host: z.string(),
  usedBy: z.array(pluginUseSchema),
  /** The last Check made since start-up; null before the first. */
  lastCheck: pluginCheckSchema.nullable(),
});
export type PluginView = z.infer<typeof pluginViewSchema>;

export const pluginsViewSchema = z.object({ plugins: z.array(pluginViewSchema) });
export type PluginsView = z.infer<typeof pluginsViewSchema>;
