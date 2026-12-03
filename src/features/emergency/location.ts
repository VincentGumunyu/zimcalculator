/**
 * Position reporting, on the user's terms.
 *
 * A position is requested only after the user asks for it, and only the
 * coordinates are used: plain digits that any maps application can read. No
 * mapping service is queried by this application, so asking for a location does
 * not tell anybody where the user is until they send the message themselves.
 *
 * Every failure is reported as a sentence the user can act on, because "location
 * unavailable" in an emergency tells them nothing about whether to keep trying.
 */

export const LOCATION_TIMEOUT_MS = 10_000;

export type LocationOutcome =
  | {
      readonly status: 'shared';
      readonly text: string;
      readonly latitude: number;
      readonly longitude: number;
    }
  | {
      readonly status: 'denied' | 'unavailable' | 'timeout' | 'unsupported';
      readonly detail: string;
    };

export function formatCoordinates(latitude: number, longitude: number): string {
  // Five decimal places is about one metre: more would be false precision from
  // a consumer receiver.
  return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
}

export async function requestLocation(
  timeoutMs: number = LOCATION_TIMEOUT_MS,
): Promise<LocationOutcome> {
  if (typeof navigator === 'undefined' || navigator.geolocation === undefined) {
    return {
      status: 'unsupported',
      detail: 'This browser cannot report a position. Your message can still be sent without it.',
    };
  }

  return new Promise<LocationOutcome>((resolve) => {
    let settled = false;
    const settle = (outcome: LocationOutcome): void => {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(guard);
      resolve(outcome);
    };

    // A browser that never calls back must not leave the screen waiting: the
    // request itself has a timeout, but a suspended tab can ignore it.
    const guard = window.setTimeout(() => {
      settle({
        status: 'timeout',
        detail: 'Getting a position took too long. Your message can still be sent without it.',
      });
    }, timeoutMs + 1_000);

    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          settle({
            status: 'shared',
            text: formatCoordinates(position.coords.latitude, position.coords.longitude),
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
        },
        (error) => {
          settle(describePositionError(error));
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs },
      );
    } catch {
      settle({
        status: 'unsupported',
        detail: 'This browser cannot report a position. Your message can still be sent without it.',
      });
    }
  });
}

function describePositionError(error: GeolocationPositionError): LocationOutcome {
  switch (error.code) {
    case 1:
      return {
        status: 'denied',
        detail: 'Your phone refused the request, so no position was added. Your message can still be sent.',
      };
    case 3:
      return {
        status: 'timeout',
        detail: 'Getting a position took too long. Your message can still be sent without it.',
      };
    default:
      return {
        status: 'unavailable',
        detail: 'No position was available — this usually means there is no signal. Your message can still be sent without it.',
      };
  }
}
