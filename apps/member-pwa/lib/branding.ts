export const DEFAULT_BRAND_THEME = {
  primaryColor: '#0f172a',
  secondaryColor: '#111827',
  accentColor: '#34d399',
  backgroundColor: '#080d18',
  surfaceColor: '#121a2b',
  textColor: '#f8fafc',
} as const;

const HEX = /^#[0-9a-f]{6}$/i;

export function safeBrandTheme(value: unknown): Record<string, string> {
  const source =
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};

  return Object.fromEntries(
    Object.entries(DEFAULT_BRAND_THEME).map(([key, fallback]) => [
      key,
      typeof source[key] === 'string' && HEX.test(source[key]) ? source[key] : fallback,
    ]),
  );
}
