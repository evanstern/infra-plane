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
