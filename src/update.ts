// Looking for a new version of the app. The browser does it only when the page is loaded, and iOS brings a Home
// Screen app back as it was left, without loading it again. So the app looks whenever it comes back to the front.

/** Waits before trying again. A phone that was just picked up often has no connection for the first seconds. */
const RETRY_MS = [2000, 5000, 15_000];

/**
 * A function that runs `look`, and again after a while as long as it fails and the app is in front. A new call
 * replaces the one before it: iOS may have frozen that one half way, and it must not block the next.
 */
export function retrying(look: () => Promise<unknown>, inFront: () => boolean): () => Promise<void> {
  let latest = 0;
  return async () => {
    const mine = ++latest;
    for (const wait of [0, ...RETRY_MS]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      if (mine !== latest || !inFront()) return;
      try {
        await look();
        return;
      } catch {
        // no connection: try again, or leave it until the app comes to the front the next time
      }
    }
  };
}

export function lookForUpdates(registration: ServiceWorkerRegistration) {
  const check = retrying(() => registration.update(), () => document.visibilityState === 'visible');
  document.addEventListener('visibilitychange', check);
  addEventListener('pageshow', check);
  addEventListener('online', check);
}
