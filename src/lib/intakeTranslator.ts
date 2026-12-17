import crypto from 'crypto';

export type DetectedLanguage = 'fr' | 'en' | 'und';
export type TranslationStatus = 'completed' | 'not_needed' | 'pending' | 'failed';

export interface TranslatableIntakeFields {
  current_activity?: string | null;
  budget_range?: string | null;
  program?: string | null;
}

export interface IntakeTranslationResult {
  original_language: DetectedLanguage;
  english_translations: Record<string, string> | null;
  translation_status: TranslationStatus;
  source_hash: string;
  translated_at: string | null;
  translation_error: string | null;
}

/**
 * Protected official school names & academic qualification codes.
 * These must NEVER be altered or mistranslated.
 */
export const PROTECTED_ACADEMIC_TERMS = [
  'ISCOM',
  'MyDigitalSchool',
  'IHECF',
  'IPAC Bachelor Factory',
  'MBway',
  'École Internationale Tunon',
  'ESMES Business School Lyon',
  'ESMES Business School',
  'BTS',
  'DUT',
  'Bac+1',
  'Bac+2',
  'Bac+3',
  'Bac+4',
  'Bac+5',
  'Bachelor',
  'MBA',
  'Master',
  'RNCP',
];

/**
 * Free, zero-cost deterministic translations for known structured French form values.
 * Never invents facts and preserves all amounts, currencies, school names, and qualification codes.
 */
const DETERMINISTIC_FR_TO_EN: Record<string, string> = {
  'non renseigné': 'Not provided',
  'non renseigne': 'Not provided',
  'candidat en ligne': 'Online Applicant',
  'lyon (exclusivement)': 'Lyon (Exclusively)',
  'rentrée 2027-2028': '2027-2028 Intake',
  'étudiant': 'Student',
  'etudiant': 'Student',
  'étudiante': 'Student',
  'etudiante': 'Student',
  'étudiant bac+2': 'Bac+2 Student',
  'etudiant bac+2': 'Bac+2 Student',
  'étudiant bac+3': 'Bac+3 Student',
  'etudiant bac+3': 'Bac+3 Student',
  'lycéen': 'High School Student',
  'lyceen': 'High School Student',
  'lycéenne': 'High School Student',
  'lyceenne': 'High School Student',
  'salarié': 'Employed',
  'salarie': 'Employed',
  'en recherche d\'emploi': 'Job Seeker',
  'sans emploi': 'Unemployed',
};

const FRENCH_MARKERS = [
  /\b(le|la|les|des|du|de|et|ou|pour|avec|dans|sur|en|au|aux|par|non|renseigné|étudiant|etudiant|lycéen|salarié|rentrée|formation|école|ecole|gestion|commerce|comptabilité|tourisme|événementiel|accueil|numérique|exclusivement|souhaite|intégrer|diplômé)\b/i,
  /[éèêëàâäîïôöùûüçœ]/i,
];

const ENGLISH_MARKERS = [
  /\b(the|and|or|for|with|in|on|at|student|employed|not provided|undergraduate|graduate|intake|exclusively|business|management|marketing|finance|digital|year|high school|job seeker)\b/i,
];

export function detectSubmissionLanguage(fields: TranslatableIntakeFields): DetectedLanguage {
  const combined = [fields.current_activity, fields.budget_range, fields.program]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' ')
    .trim();

  if (combined.length < 4) return 'und';

  const hasFrench = FRENCH_MARKERS.some((re) => re.test(combined));
  const hasEnglish = ENGLISH_MARKERS.some((re) => re.test(combined));

  if (hasFrench) return 'fr';
  if (hasEnglish) return 'en';
  return 'und';
}

export function computeTranslationSourceHash(fields: TranslatableIntakeFields): string {
  const canonical = JSON.stringify({
    current_activity: (fields.current_activity || '').trim(),
    budget_range: (fields.budget_range || '').trim(),
    program: (fields.program || '').trim(),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function deterministicTranslateField(value: string): { translated: string; resolved: boolean } {
  const trimmed = value.trim();
  if (!trimmed) return { translated: '', resolved: true };

  const exact = DETERMINISTIC_FR_TO_EN[trimmed.toLowerCase()];
  if (exact) return { translated: exact, resolved: true };

  // Monetary ranges with optional French suffix ("/ an" -> "/ year")
  if (/^[\d\s.,€$£+-]+(\s*(EUR|USD|XAF|XOF|FCFA|€))?(\s*\/\s*an)?$/i.test(trimmed)) {
    return {
      translated: trimmed.replace(/\/\s*an\b/gi, '/ year'),
      resolved: true,
    };
  }

  // If the field has no French markers (e.g. already English or official school/code only), keep verbatim
  const hasFrench = FRENCH_MARKERS.some((re) => re.test(trimmed));
  if (!hasFrench) {
    return { translated: trimmed, resolved: true };
  }

  // Official programme line containing a protected school name: translate known generic descriptors only
  const hasProtectedSchool = PROTECTED_ACADEMIC_TERMS.some((term) => trimmed.includes(term));
  if (hasProtectedSchool) {
    const normalized = trimmed
      .replace(/\bRSE\b/g, 'CSR')
      .replace(/\bCommunication et Création\b/gi, 'Communication & Creation')
      .replace(/\bTourisme, Hôtellerie et Événementiel\b/gi, 'Tourism, Hospitality & Events');
    // Only mark resolved if no untranslated French prose remains
    if (!/\b(souhaite|intégrer|je|nous|avec|pour|dans)\b/i.test(normalized)) {
      return { translated: normalized, resolved: true };
    }
  }

  return { translated: trimmed, resolved: false };
}

/**
 * Normalises applicant-submitted free-text fields into English without any paid API.
 * - Uses deterministic zero-cost normalisation for structured values.
 * - Optionally calls an approved self-hosted Argos/LibreTranslate endpoint if
 *   `SELF_HOSTED_LIBRETRANSLATE_URL` is configured (never a public shared endpoint).
 * - Never marks untranslated French free text as `completed`; marks it `pending` so
 *   staff see clearly that an approved self-hosted translation host is required.
 */
export async function normalizeIntakeToEnglish(
  fields: TranslatableIntakeFields
): Promise<IntakeTranslationResult> {
  const sourceHash = computeTranslationSourceHash(fields);
  const detectedLang = detectSubmissionLanguage(fields);

  if (detectedLang === 'en') {
    const copy: Record<string, string> = {};
    if (fields.current_activity?.trim()) copy.current_activity = fields.current_activity.trim();
    if (fields.budget_range?.trim()) copy.budget_range = fields.budget_range.trim();
    if (fields.program?.trim()) copy.program = fields.program.trim();

    return {
      original_language: 'en',
      english_translations: copy,
      translation_status: 'not_needed',
      source_hash: sourceHash,
      translated_at: new Date().toISOString(),
      translation_error: null,
    };
  }

  const translations: Record<string, string> = {};
  const unresolvedKeys: string[] = [];

  for (const key of ['current_activity', 'budget_range', 'program'] as const) {
    const val = fields[key]?.trim();
    if (!val) continue;
    const res = deterministicTranslateField(val);
    if (res.resolved) {
      translations[key] = res.translated;
    } else {
      unresolvedKeys.push(key);
    }
  }

  // If all fields were cleanly normalised deterministically, complete immediately at $0 cost
  if (unresolvedKeys.length === 0) {
    return {
      original_language: detectedLang,
      english_translations: Object.keys(translations).length > 0 ? translations : null,
      translation_status: detectedLang === 'und' ? 'not_needed' : 'completed',
      source_hash: sourceHash,
      translated_at: new Date().toISOString(),
      translation_error: null,
    };
  }

  // Optional self-hosted Argos/LibreTranslate endpoint (must be explicitly configured; never public)
  const selfHostedUrl = process.env.SELF_HOSTED_LIBRETRANSLATE_URL?.trim();
  if (!selfHostedUrl) {
    return {
      original_language: detectedLang,
      english_translations: Object.keys(translations).length > 0 ? translations : null,
      translation_status: 'pending',
      source_hash: sourceHash,
      translated_at: null,
      translation_error: 'Self-hosted Argos/LibreTranslate compute host not configured for free-text fields.',
    };
  }

  try {
    for (const key of unresolvedKeys) {
      const raw = fields[key as keyof TranslatableIntakeFields]?.trim() || '';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch(`${selfHostedUrl.replace(/\/$/, '')}/translate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ q: raw, source: detectedLang === 'fr' ? 'fr' : 'auto', target: 'en', format: 'text' }),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        if (typeof data?.translatedText === 'string' && data.translatedText.trim()) {
          translations[key] = data.translatedText.trim();
        } else {
          throw new Error('Empty translation response');
        }
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      original_language: detectedLang,
      english_translations: translations,
      translation_status: 'completed',
      source_hash: sourceHash,
      translated_at: new Date().toISOString(),
      translation_error: null,
    };
  } catch (err: any) {
    return {
      original_language: detectedLang,
      english_translations: Object.keys(translations).length > 0 ? translations : null,
      translation_status: 'failed',
      source_hash: sourceHash,
      translated_at: null,
      translation_error: `Self-hosted translation failed: ${err?.message || 'Unknown error'}`,
    };
  }
}

/**
 * Idempotency & preservation guard for bilingual intake translation retries:
 * - Never overwrites an already-completed or not_needed translation for the same source_hash.
 * - Permits retry only for pending or failed states (or when source content hash changed).
 */
export function canRetryIntakeTranslation(existing: {
  intake_translation_status?: string | null;
  intake_translation_source_hash?: string | null;
  intake_english_translations_json?: Record<string, string> | null;
}, incomingSourceHash: string): boolean {
  const status = String(existing.intake_translation_status || '').trim().toLowerCase();
  const sameHash = Boolean(existing.intake_translation_source_hash && existing.intake_translation_source_hash === incomingSourceHash);
  if (sameHash && (status === 'completed' || status === 'not_needed')) {
    return false;
  }
  return true;
}

/**
 * Safely merges a retry result without ever degrading an existing completed translation to failed.
 */
export function mergeTranslationRetryResult(
  existing: {
    intake_translation_status?: string | null;
    intake_translation_source_hash?: string | null;
    intake_english_translations_json?: Record<string, string> | null;
    intake_translated_at?: string | null;
  },
  candidate: IntakeTranslationResult
): IntakeTranslationResult {
  if (!canRetryIntakeTranslation(existing, candidate.source_hash)) {
    return {
      original_language: candidate.original_language,
      english_translations: existing.intake_english_translations_json || candidate.english_translations,
      translation_status: (existing.intake_translation_status as TranslationStatus) || 'completed',
      source_hash: existing.intake_translation_source_hash || candidate.source_hash,
      translated_at: existing.intake_translated_at || candidate.translated_at,
      translation_error: null,
    };
  }
  return candidate;
}
