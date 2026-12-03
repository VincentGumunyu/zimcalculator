import type { MetadataRoute } from 'next';
import {
  PWA_BACKGROUND_COLOR,
  PWA_DESCRIPTION,
  PWA_ICONS,
  PWA_THEME_COLOR,
} from '@/features/pwa/config';

/**
 * The web app manifest.
 *
 * It describes the calculator only. The private area is deliberately absent:
 * installing the calculator must not advertise that a safety area exists.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'zimCalculator',
    short_name: 'zimCalculator',
    description: PWA_DESCRIPTION,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: PWA_BACKGROUND_COLOR,
    theme_color: PWA_THEME_COLOR,
    lang: 'en',
    dir: 'ltr',
    categories: ['utilities', 'productivity'],
    prefer_related_applications: false,
    icons: PWA_ICONS.map((icon) => ({
      src: icon.src,
      sizes: icon.sizes,
      type: icon.type,
      purpose: icon.purpose,
    })),
  };
}
