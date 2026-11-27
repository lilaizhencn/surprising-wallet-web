import { getIntlLocale } from '../i18n';

type ParsedDecimal = {
  value: bigint;
  scale: number;
};

function parseDecimal(value: unknown): ParsedDecimal | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') return null;
  const text = String(value).trim();
  if (text.length > 256) return null;
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,3}))?$/.exec(text);
  if (!match) return null;
  const exponent = Number(match[4] ?? '0'); // Only the bounded exponent, never the amount.
  if (Math.abs(exponent) > 78) return null;
  const rawDigits = match[2] + (match[3] ?? '');
  const rawScale = (match[3]?.length ?? 0) - exponent;
  const digits = rawScale < 0 ? rawDigits + '0'.repeat(-rawScale) : rawDigits;
  const scale = Math.max(0, rawScale);
  const magnitude = BigInt(digits);
  const signed = match[1] === '-' && magnitude !== 0n ? -magnitude : magnitude;
  return { value: signed, scale };
}

function decimalToString({ value, scale }: ParsedDecimal): string {
  if (value === 0n) return '0';
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString();
  if (scale <= 0) {
    return `${negative ? '-' : ''}${digits}`;
  }
  const padded = digits.padStart(scale + 1, '0');
  const whole = padded.slice(0, -scale);
  const fraction = padded.slice(-scale).replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** Exact arbitrary-precision decimal addition for financial balances and valuations. */
export function sumDecimals(values: Iterable<unknown>): string {
  let totalValue = 0n;
  let totalScale = 0;
  for (const item of values) {
    const parsed = parseDecimal(item);
    if (!parsed) continue;
    if (parsed.scale > totalScale) {
      totalValue *= 10n ** BigInt(parsed.scale - totalScale);
      totalScale = parsed.scale;
    }
    const factor = totalScale > parsed.scale ? 10n ** BigInt(totalScale - parsed.scale) : 1n;
    totalValue += parsed.value * factor;
  }
  return decimalToString({ value: totalValue, scale: totalScale });
}

/** Exact arbitrary-precision decimal comparison (-1 | 0 | 1); unparseable values default to 0. */
export function compareDecimals(left: unknown, right: unknown): -1 | 0 | 1 {
  const a = parseDecimal(left) ?? { value: 0n, scale: 0 };
  const b = parseDecimal(right) ?? { value: 0n, scale: 0 };
  const scale = Math.max(a.scale, b.scale);
  const av = a.value * (10n ** BigInt(scale - a.scale));
  const bv = b.value * (10n ** BigInt(scale - b.scale));
  return av < bv ? -1 : av > bv ? 1 : 0;
}

/** Keep every supplied decimal unit; missing financial data is never presented as zero. */
export function formatAmount(value: unknown) {
  const parsed = parseDecimal(value);
  if (!parsed) return '—';
  const negative = parsed.value < 0n;
  const digits = (negative ? -parsed.value : parsed.value).toString();
  const padded = parsed.scale > 0 ? digits.padStart(parsed.scale + 1, '0') : digits;
  const whole = parsed.scale > 0 ? padded.slice(0, -parsed.scale) : padded;
  const fraction = parsed.scale > 0 ? padded.slice(-parsed.scale).replace(/0+$/, '') : '';
  const formatter = new Intl.NumberFormat(getIntlLocale(), { maximumFractionDigits: 0 });
  const separator = new Intl.NumberFormat(getIntlLocale()).formatToParts(1.1).find((part) => part.type === 'decimal')?.value ?? '.';
  return `${negative ? '-' : ''}${formatter.format(BigInt(whole))}${fraction ? separator + fraction : ''}`;
}

export function formatDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(getIntlLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function queryString(values: Record<string, string | number | undefined | null>) {
  const search = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  });
  const result = search.toString();
  return result ? `?${result}` : '';
}
