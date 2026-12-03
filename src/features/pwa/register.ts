/**
 * Service-worker registration.
 *
 * Registration is intentionally boring: it happens once per page load, only in
 * a browser that supports it, and it never forces an update or a reload. A new
 * worker installs beside the old one and takes over after the existing tabs
 * have gone, which avoids mixing two application versions in one session.
 */

export const SERVICE_WORKER_URL = '/sw.js';
export const SERVICE_WORKER_SCOPE = '/';

type ServiceWorkerContainerLike = Pick<ServiceWorkerContainer, 'register'>;

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;
let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let lastUpdateCheck = 0;

function defaultContainer(): ServiceWorkerContainerLike | undefined {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return undefined;
  }
  return navigator.serviceWorker;
}

/**
 * Registers the shell worker. Repeated calls share one registration attempt, so
 * a component that mounts twice (React Strict Mode, for example) cannot create
 * duplicate work. A failed attempt resets the memo so a later navigation can
 * try again.
 */
export function registerServiceWorker(
  container: ServiceWorkerContainerLike | undefined = defaultContainer(),
): Promise<ServiceWorkerRegistration | null> {
  if (container === undefined) {
    return Promise.resolve(null);
  }

  if (registrationPromise !== null) {
    return registrationPromise;
  }

  lastUpdateCheck = Date.now();

  registrationPromise = container
    .register(SERVICE_WORKER_URL, {
      scope: SERVICE_WORKER_SCOPE,
      // The browser must ask the server for the worker rather than trusting a
      // stale HTTP cache entry.
      updateViaCache: 'none',
    })
    .then((registration) => {
      const checkForUpdate = (): void => {
        if (document.visibilityState !== 'visible') {
          return;
        }
        const now = Date.now();
        if (now - lastUpdateCheck < UPDATE_CHECK_INTERVAL_MS) {
          return;
        }
        lastUpdateCheck = now;
        void registration.update().catch(() => undefined);
      };

      document.addEventListener('visibilitychange', checkForUpdate);
      return registration;
    })
    .catch(() => {
      registrationPromise = null;
      return null;
    });

  return registrationPromise;
}
