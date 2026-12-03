/**
 * Inline SVG icons.
 *
 * Hand written rather than imported from an icon package: the app must work
 * fully offline after first load, and a handful of paths is far smaller than a
 * dependency. Every icon is decorative, so `aria-hidden` is always set and the
 * accessible name comes from the surrounding control.
 */

import type { ReactNode } from 'react';

export interface IconProps {
  readonly className?: string;
}

const base = 'h-5 w-5';

function Svg({ className, children }: IconProps & { readonly children: ReactNode }) {
  return (
    <svg
      className={className ?? base}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function HistoryIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v5h5" />
      <path d="M12 7.5V12l3 1.8" />
    </Svg>
  );
}

export function AppearanceIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </Svg>
  );
}

export function CloseIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

export function TrashIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M4 7h16" />
      <path d="M10 11v6M14 11v6" />
      <path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
      <path d="M9 7V4h6v3" />
    </Svg>
  );
}

export function InformationIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 8h.01" />
    </Svg>
  );
}

/** Shield with an exclamation mark: the emergency destination. */
export function ShieldAlertIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 3l7 3v5.5c0 4-2.9 7.6-7 9-4.1-1.4-7-5-7-9V6z" />
      <path d="M12 9.5v4" />
      <path d="M12 16.5h.01" />
    </Svg>
  );
}

/** Padlock: something behind it is sealed. */
export function LockIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="4" y="10.5" width="16" height="10" rx="2" />
      <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
    </Svg>
  );
}

/** Tick: the alert reached its success state. */
export function CheckIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M4.5 12.5l5 5 10-11" />
    </Svg>
  );
}

/** Plus: something is added here — a file, an entry. */
export function PlusIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

/** Photograph: an image file. */
export function ImageIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M21 15.5l-4.5-4.5L7 20.5" />
    </Svg>
  );
}

/** Camcorder: a video file. */
export function VideoIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="2" y="6" width="13" height="12" rx="2" />
      <path d="M15 10.5l7-3.5v10l-7-3.5z" />
    </Svg>
  );
}

/** Page with a folded corner: a document. */
export function DocumentIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </Svg>
  );
}

/** Map pin: the control opens a map rather than a call. */
export function LocationIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 21.5c4.2-4.3 6.5-7.8 6.5-11a6.5 6.5 0 1 0-13 0c0 3.2 2.3 6.7 6.5 11z" />
      <circle cx="12" cy="10.3" r="2.4" />
    </Svg>
  );
}

/** Handset: a number on this screen can be dialled directly. */
export function PhoneIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
    </Svg>
  );
}

/** Downward arrow into a tray: the file is being kept on this device. */
export function DownloadIcon({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 3v12" />
      <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
      <path d="M4.5 20.5h15" />
    </Svg>
  );
}
