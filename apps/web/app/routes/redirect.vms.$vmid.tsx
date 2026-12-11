import { permanent } from "~/lib/redirects";
import type { Route } from "./+types/redirect.vms.$vmid";

export function loader({ request, params }: Route.LoaderArgs) {
  return permanent(request, `/estate/vms/${encodeURIComponent(params.vmid)}`);
}
