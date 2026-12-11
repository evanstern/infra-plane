import { permanent } from "~/lib/redirects";
import type { Route } from "./+types/redirect.backups";

export function loader({ request }: Route.LoaderArgs) {
  return permanent(request, "/estate/reports/backups");
}
