// Date/time display for the participant app. Follows the app language so a Finnish
// participant sees 30.11. and 17.02, not 11/30 and 5:02 PM.
export function localeFor(language: string): string {
  return language === 'fi' ? 'fi-FI' : 'en-GB';
}

export function formatTime(value: string | number | Date, language: string): string {
  return new Date(value).toLocaleTimeString(localeFor(language), { hour: '2-digit', minute: '2-digit' });
}

export function formatDate(value: string | number | Date, language: string): string {
  return new Date(value).toLocaleDateString(localeFor(language), { day: 'numeric', month: 'numeric', year: 'numeric' });
}

/** Whole numbers with the language's digit grouping: 1 234 or 1,234. */
export function formatCount(value: number, language: string): string {
  return new Intl.NumberFormat(localeFor(language)).format(value);
}
