import type { AngleMode, SupportedLanguage, ThemePreference } from './common';

export interface ApplicationSettings {
  readonly schemaVersion: number;
  readonly theme: ThemePreference;
  /** Vibration feedback on key press, where the device supports it. */
  readonly hapticsEnabled: boolean;
  /** Minutes of inactivity before the private area locks. 0 disables. */
  readonly autoLockMinutes: number;
  readonly language: SupportedLanguage;
  /** Angle unit used by sin, cos and tan. */
  readonly angleMode: AngleMode;
  readonly updatedAt: string;
}
