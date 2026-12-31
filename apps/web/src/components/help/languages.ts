export const HELP_LANGUAGE_NAME = { en: 'English', hi: 'हिन्दी', te: 'తెలుగు' } as const;
export type HelpLanguageCode = keyof typeof HELP_LANGUAGE_NAME;
export const READ_IN: Record<HelpLanguageCode, string> = { en: 'Read in English', hi: 'हिंदी में पढ़ें', te: 'తెలుగులో చదవండి' };
