import { notFound } from 'next/navigation';

/**
 * Direct URL access to `/vault` is intentionally disabled.
 *
 * Returning a neutral 404 keeps this path indistinguishable from any
 * non-existent URL and never exposes private-area copy or unlock instructions.
 */
export default function VaultPage() {
  notFound();
}
