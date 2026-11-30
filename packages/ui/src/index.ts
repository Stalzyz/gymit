/** Shared design-system utilities. Components are added in Phase 0 UI work. */
export const cn = (...values: Array<string | false | null | undefined>): string =>
  values.filter((value): value is string => Boolean(value)).join(' ');

export const formatMoney = (amountInPaiseOrUnits: string, currency = 'INR'): string =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(Number(amountInPaiseOrUnits));
