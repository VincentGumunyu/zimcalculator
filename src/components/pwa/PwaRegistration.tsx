'use client';

import { useEffect } from 'react';
import { registerServiceWorker } from '@/features/pwa';

/**
 * Registers the offline worker after hydration.
 *
 * It renders nothing. Keeping registration out of the server bundle means a
 * browser without service-worker support simply never asks for one.
 */
export function PwaRegistration() {
  useEffect(() => {
    void registerServiceWorker();
  }, []);

  return null;
}
