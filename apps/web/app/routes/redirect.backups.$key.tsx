import { backupKeyTarget, permanent } from "~/lib/redirects";
import type { Route } from "./+types/redirect.backups.$key";

export function loader({ request, params }: Route.LoaderArgs) {
  return permanent(request, backupKeyTarget(params.key));
}
