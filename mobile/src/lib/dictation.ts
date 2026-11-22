export const languages = [
  { code: 'en-US', short: 'EN', name: 'English' },
  { code: 'pt-BR', short: 'PT', name: 'Portuguese (Brazil)' },
] as const;
export type Language = (typeof languages)[number]['code'];

export function parseLanguage(value: string | null): Language {
  return languages.find((item) => item.code === value)?.code ?? 'en-US';
}

export function nextLanguage(current: Language): Language {
  const index = languages.findIndex((item) => item.code === current);
  return languages[(index + 1) % languages.length].code;
}

export function languageInfo(code: Language) {
  return languages.find((item) => item.code === code) ?? languages[0];
}

const normalize = (locale: string) => locale.replace('_', '-').toLowerCase();

export function hasLocale(installed: string[], code: Language): boolean {
  return installed.some((locale) => normalize(locale) === normalize(code));
}

/**
 * Android's continuous recognizer reports speech as a series of final
 * segments followed by the phrase it is still hearing.
 */
export function spokenText(finals: string[], interim: string): string {
  return [...finals, interim]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ');
}

export function joinDictation(base: string, spoken: string): string {
  if (!spoken) return base;
  if (!base || /\s$/.test(base)) return base + spoken;
  return `${base} ${spoken}`;
}

/** A recognition error as expo-speech-recognition reports it. */
export type RecognitionError = {
  error: string;
  message: string;
  code?: number;
};
const quietErrors = new Set(['aborted', 'no-speech', 'speech-timeout']);
/**
 * What a recognition error means for one screen; null to ignore it.
 * Recognition events reach every mounted screen (home → Hermes → agent keeps
 * all three), so only the screen that is dictating reacts. `missing` offers
 * the language's offline model download.
 */
export function dictationError(
  event: RecognitionError,
  screen: {
    dictating: boolean;
    /** The user asked to stop; Android may report that as a client error. */
    stopping: boolean;
    language: Language;
    /** Android's ERROR_LANGUAGE_NOT_SUPPORTED: the engine lacks the language. */
    unsupportedCode: number;
  },
): { missing: Language } | { message: string } | null {
  if (!screen.dictating || screen.stopping || quietErrors.has(event.error))
    return null;
  if (
    event.error === 'language-not-supported' &&
    event.code !== screen.unsupportedCode
  )
    return { missing: screen.language };
  const name = languageInfo(screen.language).name;
  return {
    message:
      event.error === 'language-not-supported'
        ? `This phone's offline speech engine does not support ${name}.`
        : event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? 'Herd Remote needs microphone access to dictate. Allow it in Android Settings › Apps › Herd Remote › Permissions.'
          : `Dictation stopped: ${event.message}`,
  };
}
