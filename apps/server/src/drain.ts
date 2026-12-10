// Shutdown wait: let in-flight work finish, but never wait past the grace period.

/** Resolves when all `work` has settled or after `graceMs`, whichever is first. */
export const drain = (work: readonly Promise<unknown>[], graceMs: number): Promise<void> => {
  let timer: NodeJS.Timeout | undefined;
  const grace = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, graceMs);
    timer.unref();
  });
  return Promise.race([Promise.allSettled(work).then(() => undefined), grace]).finally(() =>
    clearTimeout(timer),
  );
};
