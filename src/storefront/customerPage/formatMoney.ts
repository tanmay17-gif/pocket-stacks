// Formats an integer amount in minor units in the storefront currency (REQ-4.3).
// The number of minor-unit digits comes from Intl, so JPY has 0 and USD 2.

function fractionDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

export function formatMinorUnits(amount: number, currency: string): string {
  const digits = fractionDigits(currency)
  const major = amount / 10 ** digits
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(major)
  } catch {
    // Unknown currency code: plain number followed by the code.
    return `${major.toFixed(digits)} ${currency}`
  }
}
