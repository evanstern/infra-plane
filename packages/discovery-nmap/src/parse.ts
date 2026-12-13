// Parses nmap's XML output (`-oX -`) into sightings. Only the facts the port carries are read: the
// address and MAC of each host that is up, its vendor and hostname, and its open TCP ports. nmap's
// XML is regular enough that attribute scanning over each <host> element is enough; no dependency.
import { normalizeMac, type Sighting } from "@infra-plane/core";

const attrs = (tag: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z_:-]+)="([^"]*)"/g)) {
    out[m[1] as string] = decode(m[2] as string);
  }
  return out;
};

const decode = (s: string): string =>
  s
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");

export const parseNmapXml = (xml: string, source: string, seenAt: Date): Sighting[] => {
  const out: Sighting[] = [];
  for (const host of xml.matchAll(/<host\b[^>]*>([\s\S]*?)<\/host>/g)) {
    const body = host[1] as string;
    const status = /<status\b[^>]*>/.exec(body);
    if (status && attrs(status[0]).state !== "up") continue;
    let ip: string | null = null;
    let mac: string | null = null;
    let vendor: string | null = null;
    for (const a of body.matchAll(/<address\b[^>]*>/g)) {
      const at = attrs(a[0]);
      if (at.addrtype === "ipv4" && at.addr) ip = at.addr;
      else if (at.addrtype === "mac" && at.addr) {
        mac = normalizeMac(at.addr);
        vendor = at.vendor && at.vendor !== "" ? at.vendor : null;
      }
    }
    if (ip === null && mac === null) continue;
    const hn = /<hostname\b[^>]*>/.exec(body);
    const hostname = hn ? (attrs(hn[0]).name ?? null) : null;
    const ports: number[] = [];
    let probed = false;
    if (/<ports\b/.test(body)) probed = true;
    for (const p of body.matchAll(/<port\b[^>]*>[\s\S]*?<\/port>/g)) {
      const head = attrs((/<port\b[^>]*>/.exec(p[0]) as RegExpExecArray)[0]);
      const state = /<state\b[^>]*>/.exec(p[0]);
      if (head.protocol === "tcp" && state && attrs(state[0]).state === "open") {
        const n = Number(head.portid);
        if (Number.isInteger(n)) ports.push(n);
      }
    }
    out.push({
      mac,
      ip,
      hostname: hostname === "" ? null : hostname,
      vendor,
      ...(probed ? { ports: [...new Set(ports)].sort((x, y) => x - y) } : {}),
      seenAt,
      source,
    });
  }
  return out;
};
