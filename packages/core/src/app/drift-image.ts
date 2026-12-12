// Image reference comparison for drift (spec 056 research R4): refs compare after normalising an
// implicit `:latest` and the `docker.io/library/` prefix; a digest pin compares by digest when the
// runtime reports one. Pure.

const DOCKER_HUB = /^(?:index\.)?docker\.io\//;

/** `app` -> `app:latest`; `docker.io/library/app:2` -> `app:2`. A digest is kept as written. */
export const normalizeImageRef = (ref: string): string => {
  let r = ref.trim();
  let digest = "";
  const at = r.indexOf("@");
  if (at >= 0) {
    digest = r.slice(at);
    r = r.slice(0, at);
  }
  if (DOCKER_HUB.test(r)) {
    r = r.replace(DOCKER_HUB, "");
    if (r.startsWith("library/")) r = r.slice("library/".length);
  }
  // A tag is a colon after the last slash; a colon before it is a registry port.
  const lastSlash = r.lastIndexOf("/");
  const hasTag = r.indexOf(":", lastSlash + 1) >= 0;
  if (!hasTag && digest === "") r = `${r}:latest`;
  return `${r}${digest}`;
};

/** The `sha256:...` part of a reference, or null. */
export const digestOf = (ref: string): string | null => {
  const at = ref.indexOf("@");
  return at >= 0 ? ref.slice(at + 1) : null;
};

const withoutDigest = (ref: string): string => {
  const at = ref.indexOf("@");
  return at >= 0 ? ref.slice(0, at) : ref;
};

const repoOf = (ref: string): string => {
  const r = normalizeImageRef(withoutDigest(ref));
  const lastSlash = r.lastIndexOf("/");
  const colon = r.indexOf(":", lastSlash + 1);
  return colon >= 0 ? r.slice(0, colon) : r;
};

const hasExplicitTag = (ref: string): boolean => {
  const r = withoutDigest(ref);
  return r.indexOf(":", r.lastIndexOf("/") + 1) >= 0;
};

/** A reference that still holds a variable (`${TAG}`, `$TAG`): it cannot be compared as written. */
export const hasVariable = (ref: string): boolean => ref.includes("$");

export interface RunningImage {
  readonly ref: string;
  readonly digest: string | null;
}

/**
 * Whether the declared reference names the running image. A declared digest is compared with the
 * running reference's digest, else with the digest the runtime reports; when the runtime says
 * neither, the references decide, digest set aside.
 */
export const sameImage = (declared: string, running: RunningImage): boolean => {
  const dd = digestOf(declared);
  if (dd !== null) {
    const rd = digestOf(running.ref) ?? running.digest;
    if (rd !== null) return dd === rd;
    // Nothing to compare the digest with: a pin with no tag names the repository alone.
    if (!hasExplicitTag(declared)) return repoOf(declared) === repoOf(running.ref);
  }
  return (
    normalizeImageRef(withoutDigest(declared)) === normalizeImageRef(withoutDigest(running.ref))
  );
};

/** How a running image shows in a finding: the ref, with the digest when a digest decided. */
export const showRunning = (declared: string, running: RunningImage): string => {
  const dd = digestOf(declared);
  if (dd !== null && digestOf(running.ref) === null && running.digest !== null) {
    return `${running.ref}@${running.digest}`;
  }
  return running.ref;
};
