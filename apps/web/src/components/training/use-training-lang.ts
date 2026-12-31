'use client';
import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '@/i18n/provider';

export const TRAINING_LANGS = { en: 'English', hi: 'हिन्दी', te: 'తెలుగు' } as const;
export type TrainingLang = keyof typeof TRAINING_LANGS;
const KEY = 'flv.training.lang';

/** Per-viewer content language: the one chosen here, else the language of the site. Falls back to English. */
export function useTrainingLang(): [TrainingLang, (l: TrainingLang) => void] {
  const [lang, setLangState] = useState<TrainingLang>(useLocale());
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(KEY);
      if (v && v in TRAINING_LANGS) setLangState(v as TrainingLang);
    } catch {
      /* storage unavailable — stay on the language of the site */
    }
  }, []);
  const setLang = useCallback((l: TrainingLang) => {
    setLangState(l);
    try {
      window.localStorage.setItem(KEY, l);
    } catch {
      /* ignore */
    }
  }, []);
  return [lang, setLang];
}
