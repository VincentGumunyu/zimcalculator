import { createId, nowIso } from '@/lib/utils';
import { SCHEMA_VERSION, type CalculatorHistoryEntry } from '@/types';
import type { EvaluationEffect } from '../model';

export * from './localStorageRepository';
export * from './types';

/** Builds a persistable history entry from a completed evaluation. */
export function createHistoryEntry(effect: EvaluationEffect): CalculatorHistoryEntry {
  return {
    id: createId(),
    schemaVersion: SCHEMA_VERSION,
    expression: effect.expression,
    result: effect.result,
    value: effect.value,
    createdAt: nowIso(),
  };
}

export { createLocalStorageHistoryRepository as createHistoryRepository } from './localStorageRepository';
