import { Link } from "react-router";

/**
 * The Reports link row on the Estate page: Backups, Health, Storage, Drift and Logs. The route's HydrateFallback
 * and the loaded page both render it, so the links show before and after the page loads (D21).
 */
export function EstateReportsNav() {
  return (
    <nav aria-label="Reports" className="flex gap-4 text-sm">
      <Link to="/estate/reports/backups" className="underline-offset-2 hover:underline">
        Backups report
      </Link>
      <Link to="/estate/reports/health" className="underline-offset-2 hover:underline">
        Health report
      </Link>
      <Link to="/estate/reports/storage" className="underline-offset-2 hover:underline">
        Storage report
      </Link>
      <Link to="/estate/reports/drift" className="underline-offset-2 hover:underline">
        Drift report
      </Link>
      <Link to="/estate/reports/logs" className="underline-offset-2 hover:underline">
        Logs report
      </Link>
    </nav>
  );
}
