/** Shared named constants to avoid magic literals across services and webviews. */

/** Debounce delay for search input in all webviews (ms). */
export const DEBOUNCE_MS = 300;

/** Interval between automatic update checks (ms). */
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** GlobalState key used to persist the last update check timestamp. */
export const LAST_UPDATE_CHECK_KEY = 'alPackagist.lastUpdateCheck';

/** Fallback version dropdown options shown before the CDN catalog loads. */
export const FALLBACK_VERSIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'latest', label: 'Latest' },
  { value: '27', label: 'BC 27 (2025 W2)' },
  { value: '26', label: 'BC 26 (2025 W1)' },
  { value: '25', label: 'BC 25 (2024 W2)' },
  { value: '24', label: 'BC 24 (2024 W1)' },
  { value: '23', label: 'BC 23 (2023 W2)' },
  { value: '22', label: 'BC 22 (2023 W1)' },
  { value: '21', label: 'BC 21 (2022 W2)' },
  { value: '20', label: 'BC 20 (2022 W1)' },
  { value: '19', label: 'BC 19 (2021 W2)' },
  { value: '18', label: 'BC 18 (2021 W1)' },
];

/** Fallback country dropdown options shown before the CDN catalog loads. */
export const FALLBACK_COUNTRIES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'all', label: 'All countries' },
  { value: 'w1', label: 'W1 (World)' },
  { value: 'us', label: 'US - United States' },
  { value: 'gb', label: 'GB - United Kingdom' },
  { value: 'au', label: 'AU - Australia' },
  { value: 'ca', label: 'CA - Canada' },
  { value: 'de', label: 'DE - Germany' },
  { value: 'fr', label: 'FR - France' },
  { value: 'nl', label: 'NL - Netherlands' },
  { value: 'dk', label: 'DK - Denmark' },
  { value: 'it', label: 'IT - Italy' },
  { value: 'es', label: 'ES - Spain' },
  { value: 'at', label: 'AT - Austria' },
  { value: 'be', label: 'BE - Belgium' },
  { value: 'ch', label: 'CH - Switzerland' },
  { value: 'nz', label: 'NZ - New Zealand' },
  { value: 'se', label: 'SE - Sweden' },
  { value: 'no', label: 'NO - Norway' },
  { value: 'fi', label: 'FI - Finland' },
];
