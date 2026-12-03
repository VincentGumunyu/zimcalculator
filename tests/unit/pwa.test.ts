import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import manifest from '@/app/manifest';
import {
  PWA_APPLE_TOUCH_ICON,
  PWA_BACKGROUND_COLOR,
  PWA_DESCRIPTION,
  PWA_FAVICON,
  PWA_ICON_192,
  PWA_ICON_512,
  PWA_ICON_MASKABLE,
  PWA_ICONS,
  PWA_MANIFEST_PATH,
  PWA_THEME_COLOR,
  SERVICE_WORKER_SCOPE,
  SERVICE_WORKER_URL,
} from '@/features/pwa';

const publicDir = resolve(process.cwd(), 'public');

function publicFile(path: string): string {
  return resolve(publicDir, path.replace(/^\//, ''));
}

function pngDimensions(path: string): { width: number; height: number } {
  const buffer = readFileSync(path);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(buffer.subarray(0, 8).equals(signature)).toBe(true);
  expect(buffer.readUInt32BE(12)).toBe(0x49484452); // IHDR
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function faviconEntries(): readonly { width: number; height: number; bytes: number }[] {
  const buffer = readFileSync(publicFile(PWA_FAVICON));
  expect(buffer.readUInt16LE(0)).toBe(0);
  expect(buffer.readUInt16LE(2)).toBe(1);

  const count = buffer.readUInt16LE(4);
  expect(count).toBeGreaterThanOrEqual(2);

  return Array.from({ length: count }, (_, index) => {
    const offset = 6 + index * 16;
    const width = buffer.readUInt8(offset);
    const height = buffer.readUInt8(offset + 1);
    const bytes = buffer.readUInt32LE(offset + 8);
    const imageOffset = buffer.readUInt32LE(offset + 12);

    expect(bytes).toBeGreaterThan(0);
    expect(imageOffset + bytes).toBeLessThanOrEqual(buffer.length);
    expect(
      buffer.subarray(imageOffset, imageOffset + 8).equals(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ),
    ).toBe(true);

    return { width, height, bytes };
  });
}

function fakeRegistration(): ServiceWorkerRegistration {
  return { update: vi.fn().mockResolvedValue(undefined) } as unknown as ServiceWorkerRegistration;
}

async function loadRegistrationModule() {
  vi.resetModules();
  return import('@/features/pwa/register');
}

describe('web app manifest', () => {
  it('identifies the calculator and opens the public route in standalone mode', () => {
    const value = manifest();

    expect(PWA_MANIFEST_PATH).toBe('/manifest.webmanifest');
    expect(value.name).toBe('zimCalculator');
    expect(value.short_name).toBe('zimCalculator');
    expect(value.description).toBe(PWA_DESCRIPTION);
    expect(value.id).toBe('/');
    expect(value.start_url).toBe('/');
    expect(value.scope).toBe('/');
    expect(value.display).toBe('standalone');
    expect(value.orientation).toBe('portrait-primary');
    expect(value.background_color).toBe(PWA_BACKGROUND_COLOR);
    expect(value.theme_color).toBe(PWA_THEME_COLOR);
    expect(value.prefer_related_applications).toBe(false);
  });

  it('uses colours from the existing design system', () => {
    expect(PWA_THEME_COLOR).toBe('#4a2c5a');
    expect(PWA_BACKGROUND_COLOR).toBe('#f9f6f0');
  });

  it('lists an any-purpose 192 and 512 icon plus a dedicated maskable icon', () => {
    const value = manifest();
    const icons = value.icons ?? [];

    expect(icons).toHaveLength(3);
    expect(icons).toContainEqual({
      src: PWA_ICON_192,
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    });
    expect(icons).toContainEqual({
      src: PWA_ICON_512,
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    });
    expect(icons).toContainEqual({
      src: PWA_ICON_MASKABLE,
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    });
    expect(PWA_ICONS.some((icon) => icon.purpose === 'maskable')).toBe(true);
  });

  it('references icon files that exist at the stated dimensions', () => {
    const expected = [
      [PWA_ICON_192, 192],
      [PWA_ICON_512, 512],
      [PWA_ICON_MASKABLE, 512],
      [PWA_APPLE_TOUCH_ICON, 180],
    ] as const;

    for (const [path, size] of expected) {
      expect(pngDimensions(publicFile(path))).toEqual({ width: size, height: size });
    }
  });

  it('ships a multi-size favicon with embedded PNG frames', () => {
    const entries = faviconEntries();

    expect(entries.map((entry) => entry.width)).toEqual(expect.arrayContaining([16, 32, 48]));
    for (const entry of entries) {
      expect(entry.height).toBe(entry.width);
    }
  });
});

describe('service-worker registration', () => {
  it('does not register until asked', async () => {
    const module = await loadRegistrationModule();
    const register = vi.fn().mockResolvedValue(fakeRegistration());

    expect(register).not.toHaveBeenCalled();
    module.registerServiceWorker({ register });

    expect(register).toHaveBeenCalledTimes(1);
    expect(SERVICE_WORKER_URL).toBe('/sw.js');
    expect(SERVICE_WORKER_SCOPE).toBe('/');
  });

  it('registers the worker once with an uncached update check', async () => {
    const module = await loadRegistrationModule();
    const registration = fakeRegistration();
    const register = vi.fn().mockResolvedValue(registration);
    const container = { register };

    const first = module.registerServiceWorker(container);
    const second = module.registerServiceWorker(container);

    expect(first).toBe(second);
    await expect(first).resolves.toBe(registration);
    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
  });

  it('returns null when service workers are unavailable', async () => {
    const module = await loadRegistrationModule();

    await expect(module.registerServiceWorker(undefined)).resolves.toBeNull();
  });

  it('allows a later attempt after a failed registration', async () => {
    const module = await loadRegistrationModule();
    const registration = fakeRegistration();
    const register = vi
      .fn()
      .mockRejectedValueOnce(new Error('registration blocked'))
      .mockResolvedValueOnce(registration);

    await expect(module.registerServiceWorker({ register })).resolves.toBeNull();
    await expect(module.registerServiceWorker({ register })).resolves.toBe(registration);
    expect(register).toHaveBeenCalledTimes(2);
  });
});
