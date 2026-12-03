/* -------------------------------------------------------------------------- */
/* Safety plan                                                                 */
/* -------------------------------------------------------------------------- */

/** Groups used by the safety-plan checklists. */
export type SafetyPlanChecklistGroup = 'personal' | 'documents' | 'places';

export interface SafetyPlanChecklistItem {
  readonly id: string;
  readonly label: string;
  readonly group: SafetyPlanChecklistGroup;
  /** Free text the user can attach. Never required. */
  readonly detail: string;
  readonly done: boolean;
}

export interface SafePlace {
  readonly id: string;
  readonly label: string;
  /** Intentionally free text: the user decides how much detail to record. */
  readonly description: string;
  readonly meetingArrangement: string;
}

export interface SafetyPlan {
  readonly id: string;
  readonly schemaVersion: number;
  readonly items: readonly SafetyPlanChecklistItem[];
  readonly safePlaces: readonly SafePlace[];
  /** Labels of people the user would contact. Never phone numbers. */
  readonly safeContactPreferences: string;
  /** Notes about how the user intends to seek help. */
  readonly helpSeekingPlan: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}
