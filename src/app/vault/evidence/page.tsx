import { notFound } from 'next/navigation';

/** Direct URL access is disabled; return a neutral 404. */
export default function EvidencePage() {
  notFound();
}
