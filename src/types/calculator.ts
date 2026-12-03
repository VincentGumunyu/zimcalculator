/**
 * A completed calculation shown in the history list.
 *
 * Deliberately contains no personal information, so it is the only record in
 * the application that is stored unencrypted.
 */
export interface CalculatorHistoryEntry {
  readonly id: string;
  readonly schemaVersion: number;
  /** Human readable expression using × ÷, e.g. `2+3×4`. */
  readonly expression: string;
  /** Formatted result with digit grouping, e.g. `14`. */
  readonly result: string;
  /** Canonical machine readable value, e.g. `14` or `-3.5`. */
  readonly value: string;
  readonly createdAt: string;
}
