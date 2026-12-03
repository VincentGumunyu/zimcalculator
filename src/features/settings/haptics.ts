/**
 * Vibration feedback.
 *
 * The Vibration API is not supported on all browsers (notably iOS Safari and
 * most desktop browsers), so every call is feature-detected and failures are
 * swallowed. Feedback is a nicety; it must never be a source of errors.
 */

export function supportsVibration(): boolean {
  return (
    typeof navigator !== 'undefined' && typeof (navigator as Navigator).vibrate === 'function'
  );
}

/**
 * Vibrates when the user has enabled haptics and the device supports it.
 * Returns whether the device actually accepted the request.
 */
export function vibrate(enabled: boolean, pattern: number | number[] = 12): boolean {
  if (!enabled || !supportsVibration()) {
    return false;
  }
  try {
    return (navigator as Navigator).vibrate(pattern) === true;
  } catch {
    return false;
  }
}
