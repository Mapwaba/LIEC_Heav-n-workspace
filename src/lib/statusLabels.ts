export type WorkspaceLang = 'en' | 'fr';

const STATUS_LABEL_MAP: Record<string, { en: string; fr: string }> = {
  nouveau: { en: 'New', fr: 'Nouveau' },
  new: { en: 'New', fr: 'Nouveau' },
  archived: { en: 'Archived', fr: 'Archivé' },
  'archivé': { en: 'Archived', fr: 'Archivé' },
  archive: { en: 'Archived', fr: 'Archivé' },
  qualified: { en: 'Qualified', fr: 'Qualifié' },
  'qualifié': { en: 'Qualified', fr: 'Qualifié' },
  'qualifiée': { en: 'Qualified', fr: 'Qualifiée' },
  'en cours (jalon 1)': { en: 'In Progress (Milestone 1)', fr: 'En cours (Jalon 1)' },
  'en cours': { en: 'In Progress', fr: 'En cours' },
  'in progress': { en: 'In Progress', fr: 'En cours' },
  convertie: { en: 'Converted', fr: 'Convertie' },
  converti: { en: 'Converted', fr: 'Converti' },
  converted: { en: 'Converted', fr: 'Converti' },
  contacted: { en: 'Contacted', fr: 'Contacté' },
  'contacté': { en: 'Contacted', fr: 'Contacté' },
  'refusé': { en: 'Rejected', fr: 'Refusé' },
  'refusée': { en: 'Rejected', fr: 'Refusée' },
  rejected: { en: 'Rejected', fr: 'Refusé' },
};

/**
 * Translates internal `demandes.status` values into standardized bilingual display labels
 * without ever modifying the underlying database status value.
 */
export function getApplicationStatusLabel(status: string | null | undefined, lang: WorkspaceLang): string {
  const raw = (status || 'Nouveau').trim();
  const normalized = raw.toLowerCase();
  const entry = STATUS_LABEL_MAP[normalized];
  if (entry) {
    return lang === 'en' ? entry.en : entry.fr;
  }
  return raw;
}

export function isArchivedStatus(status: string | null | undefined, isArchivedFlag?: boolean | null): boolean {
  if (isArchivedFlag === true) return true;
  const normalized = (status || '').trim().toLowerCase();
  return normalized === 'archived' || normalized === 'archivé';
}
