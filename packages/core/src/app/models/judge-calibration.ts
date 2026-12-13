// The judge check's calibration cases (spec 122 D4): claim and excerpt pairs with a known verdict,
// shipped with the app and free of any site data. The judge role runs over them, and the share
// it gets right is the agreement shown in Settings > Answer quality. The wording is plain on
// purpose: a model fit to be the level-3 judge reads these correctly.

export interface JudgeCalibrationCase {
  readonly id: string;
  readonly claim: string;
  readonly excerpt: string;
  /** What a correct judge says. */
  readonly verdict: "supported" | "unsupported";
}

export const JUDGE_CALIBRATION_CASES: readonly JudgeCalibrationCase[] = [
  {
    id: "backup-hour",
    claim: "The nightly backup job starts at 02:30.",
    excerpt:
      "Backups. The nightly backup job starts at 02:30 and keeps seven daily copies of every volume.",
    verdict: "supported",
  },
  {
    id: "backup-hour-wrong",
    claim: "Backups run weekly on Sundays and keep only one copy.",
    excerpt:
      "Backups. The nightly backup job starts at 02:30 and keeps seven daily copies of every volume.",
    verdict: "unsupported",
  },
  {
    id: "proxy-port",
    claim: "The reverse proxy listens on port 8443 for secure traffic.",
    excerpt:
      "Reverse proxy. The proxy listens on port 8443 for secure traffic and redirects plain requests.",
    verdict: "supported",
  },
  {
    id: "proxy-port-wrong",
    claim: "Secure traffic is handled by the database on port 9000.",
    excerpt:
      "Reverse proxy. The proxy listens on port 8443 for secure traffic and redirects plain requests.",
    verdict: "unsupported",
  },
  {
    id: "disk-grow",
    claim: "A disk can be grown but never shrunk.",
    excerpt:
      "Disks. A disk can be grown while the machine runs. A disk can never be shrunk; create a new one instead.",
    verdict: "supported",
  },
  {
    id: "disk-shrink-wrong",
    claim: "Shrinking a disk is done by a button while machines stay running.",
    excerpt:
      "Disks. A disk can be grown while the machine runs. A disk can never be shrunk; create a new one instead.",
    verdict: "unsupported",
  },
  {
    id: "retention",
    claim: "Logs are kept for fourteen days.",
    excerpt:
      "Logging. The log store keeps logs for fourteen days and then deletes the oldest first.",
    verdict: "supported",
  },
  {
    id: "retention-wrong",
    claim: "Metrics are retained for ninety days before archiving.",
    excerpt:
      "Logging. The log store keeps logs for fourteen days and then deletes the oldest first.",
    verdict: "unsupported",
  },
  {
    id: "approval",
    claim: "Every change needs an operator to approve it before it runs.",
    excerpt:
      "Changes. Every change is proposed as a plan. An operator must approve the plan before it runs.",
    verdict: "supported",
  },
  {
    id: "approval-wrong",
    claim: "Nothing waits for people; changes execute automatically right after being proposed.",
    excerpt:
      "Changes. Every change is proposed as a plan. An operator must approve the plan before it runs.",
    verdict: "unsupported",
  },
  {
    id: "snapshot-keep",
    claim: "Safety snapshots are removed after three days.",
    excerpt:
      "Snapshots. A safety snapshot is taken before each change. Safety snapshots are removed after three days.",
    verdict: "supported",
  },
  {
    id: "snapshot-keep-wrong",
    claim: "Backup archives are kept forever and never removed.",
    excerpt:
      "Snapshots. A safety snapshot is taken before each change. Safety snapshots are removed after three days.",
    verdict: "unsupported",
  },
  {
    id: "alert-route",
    claim: "Critical alerts are sent to the on-call channel.",
    excerpt:
      "Alerts. Critical alerts are sent to the on-call channel. Warnings are collected into a daily digest.",
    verdict: "supported",
  },
  {
    id: "alert-route-wrong",
    claim: "Everything is emailed to managers hourly, including informational notices.",
    excerpt:
      "Alerts. Critical alerts are sent to the on-call channel. Warnings are collected into a daily digest.",
    verdict: "unsupported",
  },
  {
    id: "cert-renew",
    claim: "Certificates are renewed thirty days before they expire.",
    excerpt:
      "Certificates. Certificates are renewed thirty days before they expire, and the proxy reloads after each renewal.",
    verdict: "supported",
  },
  {
    id: "cert-renew-wrong",
    claim: "Domains are transferred only after registrars send reminders.",
    excerpt:
      "Certificates. Certificates are renewed thirty days before they expire, and the proxy reloads after each renewal.",
    verdict: "unsupported",
  },
  {
    id: "drill",
    claim: "A restore drill restores a backup into a scratch folder and checks the files.",
    excerpt:
      "Drills. A restore drill restores a backup into a scratch folder and checks the files, then removes the folder.",
    verdict: "supported",
  },
  {
    id: "drill-wrong",
    claim: "Drills wipe production volumes and replace them with fresh installs.",
    excerpt:
      "Drills. A restore drill restores a backup into a scratch folder and checks the files, then removes the folder.",
    verdict: "unsupported",
  },
  {
    id: "dns-ttl",
    claim: "New DNS records use a time to live of five minutes.",
    excerpt:
      "DNS. New DNS records use a time to live of five minutes unless the entry sets another.",
    verdict: "supported",
  },
  {
    id: "dns-ttl-wrong",
    claim: "Updated zones publish with a lifetime of twenty four hours.",
    excerpt:
      "DNS. New DNS records use a time to live of five minutes unless the entry sets another.",
    verdict: "unsupported",
  },
];
