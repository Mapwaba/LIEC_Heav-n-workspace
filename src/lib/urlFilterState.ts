'use client';

import { useState, useEffect, useCallback } from 'react';

/**
 * Canonical URL-backed filter state hook (HF-02).
 * - URL query parameter is the canonical source of truth.
 * - Also mirrors to sessionStorage so navigating away to another module and returning restores the filter.
 * - Listens to browser `popstate` so Back/Forward navigation restores prior filter state.
 * - Never stores sensitive PII; validates against optional allowedValues to safely ignore invalid/obsolete params.
 */
export function usePersistentUrlParam(
  paramKey: string,
  defaultValue: string,
  allowedValues?: readonly string[]
): [string, (next: string) => void] {
  const sanitize = useCallback(
    (raw: string | null | undefined): string => {
      if (raw === null || raw === undefined) return defaultValue;
      const trimmed = String(raw);
      if (allowedValues && allowedValues.length > 0 && !allowedValues.includes(trimmed)) {
        return defaultValue;
      }
      return trimmed;
    },
    [defaultValue, allowedValues]
  );

  const readCurrent = useCallback((): string => {
    if (typeof window === 'undefined') return defaultValue;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has(paramKey)) {
        return sanitize(url.searchParams.get(paramKey));
      }
      const stored = sessionStorage.getItem(`liec_filter_${paramKey}`);
      if (stored !== null) {
        return sanitize(stored);
      }
    } catch {}
    return defaultValue;
  }, [paramKey, defaultValue, sanitize]);

  const [value, setValueState] = useState<string>(readCurrent);

  // Sync back to URL & sessionStorage when value changes
  const setValue = useCallback(
    (next: string) => {
      const clean = sanitize(next);
      setValueState(clean);
      if (typeof window === 'undefined') return;
      try {
        if (clean === defaultValue || clean === '') {
          sessionStorage.removeItem(`liec_filter_${paramKey}`);
        } else {
          sessionStorage.setItem(`liec_filter_${paramKey}`, clean);
        }
        const url = new URL(window.location.href);
        if (clean === defaultValue || clean === '') {
          url.searchParams.delete(paramKey);
        } else {
          url.searchParams.set(paramKey, clean);
        }
        const nextUrl = `${url.pathname}${url.searchParams.toString() ? `?${url.searchParams.toString()}` : ''}${url.hash}`;
        if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextUrl) {
          window.history.pushState({ liecWorkspaceSession: true }, '', nextUrl);
        }
      } catch {}
    },
    [paramKey, defaultValue, sanitize]
  );

  // Hydrate on mount if URL had no param but sessionStorage did, and listen to browser Back/Forward
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has(paramKey) && value !== defaultValue && value !== '') {
        url.searchParams.set(paramKey, value);
        const nextUrl = `${url.pathname}?${url.searchParams.toString()}${url.hash}`;
        window.history.replaceState({ liecWorkspaceSession: true }, '', nextUrl);
      }
    } catch {}

    const handlePopState = () => {
      const fromUrl = (() => {
        try {
          const u = new URL(window.location.href);
          return sanitize(u.searchParams.get(paramKey));
        } catch {
          return defaultValue;
        }
      })();
      setValueState(fromUrl);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [paramKey, defaultValue, value, sanitize]);

  return [value, setValue];
}
