import { landingRedirect } from "~/lib/redirects";

// `/` redirects to the first available section (spec 032 D2): the Inbox once it exists.
export function loader() {
  return landingRedirect();
}
