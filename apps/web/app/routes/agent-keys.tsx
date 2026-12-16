// Agent keys are a section of Settings, under Access (spec 163 D7). The old address stays and
// leads there, so links, bookmarks and the docs keep working.
import { redirect } from "react-router";

export function loader() {
  return redirect("/settings?open=agent-keys", 302);
}
