// Jobs that run on a timer. A mistake in a timer reaches nobody who could catch it, so without this
// one failed write (a full disk, say) would stop the whole server, and again a minute after it restarts.

const failed = (what: string, err: unknown) => console.error(`Couldn't ${what}:`, err);

/** Wraps a timer's job so a failure is logged and the next run tries again. `what` finishes "Couldn't ...". */
export const safely = (what: string, job: () => unknown) => () => {
  try {
    const running = job();
    if (running instanceof Promise) running.catch((err) => failed(what, err));
  } catch (err) {
    failed(what, err);
  }
};

/** Runs a job every `ms`, without keeping the process open for it. Returns the timer, to stop it. */
export function every(ms: number, what: string, job: () => unknown) {
  const timer = setInterval(safely(what, job), ms);
  timer.unref();
  return timer;
}
