export interface EvaluatedMilestone {
  num: number;
  label?: string;
  title?: string;
  status: string;
  tone: string;
  completed_at: string | null;
  completion_date_recorded: boolean;
  [key: string]: any;
}

/**
 * Evaluates a single milestone as of a finalized reporting cutoff date.
 * - Excludes milestone completions occurring AFTER cutoffDate (reports as EN COURS, completed_at: null).
 * - Preserves legacy completed milestones without timestamps as completed_at: null, completion_date_recorded: false
 *   (never invents or estimates historical dates).
 */
export function evaluateMilestoneAtCutoff(
  jalon: Record<string, any>,
  mode: string,
  cutoffDate: Date | null
): EvaluatedMilestone {
  const isCompleted = jalon.tone === 'done' || String(jalon.status || '').toUpperCase() === 'VALIDÉ';
  const rawCompletedAt = typeof jalon.completed_at === 'string' && jalon.completed_at.trim() ? jalon.completed_at.trim() : null;

  if (mode === 'finalised' && cutoffDate && rawCompletedAt) {
    const completedDt = new Date(rawCompletedAt);
    if (!Number.isNaN(completedDt.getTime()) && completedDt > cutoffDate) {
      return {
        ...jalon,
        num: Number(jalon.num) || 0,
        status: 'EN COURS',
        tone: 'active',
        completed_at: null,
        completion_date_recorded: false,
      };
    }
  }

  if (isCompleted) {
    return {
      ...jalon,
      num: Number(jalon.num) || 0,
      status: jalon.status || 'VALIDÉ',
      tone: 'done',
      completed_at: rawCompletedAt,
      completion_date_recorded: Boolean(rawCompletedAt),
    };
  }

  return {
    ...jalon,
    num: Number(jalon.num) || 0,
    status: jalon.status || 'À VENIR',
    tone: jalon.tone || 'upcoming',
    completed_at: null,
    completion_date_recorded: false,
  };
}

/**
 * Evaluates student closure status as of a reporting cutoff date.
 * A student closed AFTER cutoffDate is counted as Active (null) as of that cutoff.
 */
export function evaluateClosureAtCutoff(
  closureStatus: string | null | undefined,
  closedAt: string | Date | null | undefined,
  mode: string,
  cutoffDate: Date | null
): 'CLOSED_COMPLETE' | 'CLOSED_INCOMPLETE' | 'CLOSED_ADMINISTRATIVE' | null {
  const norm = String(closureStatus || '').trim().toUpperCase();
  if (norm !== 'CLOSED_COMPLETE' && norm !== 'CLOSED_INCOMPLETE' && norm !== 'CLOSED_ADMINISTRATIVE') return null;

  if (mode === 'finalised' && cutoffDate && closedAt) {
    const closedDt = new Date(closedAt);
    if (!Number.isNaN(closedDt.getTime()) && closedDt > cutoffDate) {
      return null;
    }
  }
  return norm;
}

export function computeClosureCounts(
  rows: Array<{ closure_status?: string | null; closed_at?: string | Date | null }>,
  mode: string,
  cutoffDate: Date | null
): {
  active_students_count: number;
  closed_complete_count: number;
  closed_incomplete_count: number;
  closed_administrative_count: number;
} {
  let active = 0;
  let complete = 0;
  let incomplete = 0;
  let administrative = 0;
  for (const row of rows) {
    const effective = evaluateClosureAtCutoff(row.closure_status, row.closed_at, mode, cutoffDate);
    if (effective === 'CLOSED_COMPLETE') complete++;
    else if (effective === 'CLOSED_INCOMPLETE') incomplete++;
    else if (effective === 'CLOSED_ADMINISTRATIVE') administrative++;
    else active++;
  }
  return {
    active_students_count: active,
    closed_complete_count: complete,
    closed_incomplete_count: incomplete,
    closed_administrative_count: administrative,
  };
}
