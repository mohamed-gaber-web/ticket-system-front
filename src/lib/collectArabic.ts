// Grow Path Collect — Arabic wording for the printed agreement forms
// (lib/collectAgreement.ts): dates, ordinals and amounts in words, plus the
// price-table maths. Pure; tested in collectArabic.test.ts.

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

/** "الأحد" */
export const arWeekday = (s: string) => DAYS[new Date(`${s}T00:00:00Z`).getUTCDay()] ?? '';

/** "17 مايو 2026" */
export const arLongDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

const ORDINALS = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
const ORDINAL_UNITS = ['الحادي', ...ORDINALS.slice(1, 9)];

/** "البند الأول" … "البند التاسع والعشرون", then "البند رقم 30". */
export const arClause = (n: number) => {
  if (n <= 10) return `البند ${ORDINALS[n - 1]}`;
  if (n < 20) return `البند ${ORDINAL_UNITS[n - 11]} عشر`;
  if (n === 20) return 'البند العشرون';
  return n < 30 ? `البند ${ORDINAL_UNITS[n - 21]} والعشرون` : `البند رقم ${n}`;
};

const ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
/** singular, dual, plural (after 3–10) */
const SCALES = [
  ['ألف', 'ألفان', 'آلاف'],
  ['مليون', 'مليونان', 'ملايين'],
  ['مليار', 'ملياران', 'مليارات'],
];

const under1000 = (n: number) => {
  const r = n % 100;
  const parts = [HUNDREDS[Math.floor(n / 100)]];
  if (r < 20) parts.push(ONES[r]);
  else parts.push(ONES[r % 10], TENS[Math.floor(r / 10)]);
  return parts.filter(Boolean).join(' و');
};

const scaled = (n: number, [one, two, many]: string[]) => {
  if (n === 1) return one;
  if (n === 2) return two;
  const r = n % 100;
  return `${under1000(n)} ${r >= 3 && r <= 10 ? many : one}`;
};

/** 1834 → "ألف وثمانمائة وأربعة وثلاثون"; cents are added as "33/100". */
export const arWords = (value: number): string => {
  const cents = Math.round(Math.abs(Number(value) || 0) * 100);
  let n = Math.floor(cents / 100);
  const parts: string[] = n % 1000 ? [under1000(n % 1000)] : [];
  n = Math.floor(n / 1000);
  for (let k = 0; n > 0 && k < SCALES.length; k++) {
    if (n % 1000) parts.unshift(scaled(n % 1000, SCALES[k]));
    n = Math.floor(n / 1000);
  }
  const whole = parts.join(' و') || 'صفر';
  return cents % 100 ? `${whole} و${String(cents % 100).padStart(2, '0')}/100` : whole;
};

/** "شهر", "شهرين", "ثلاثة أشهر", "اثنا عشر شهراً" */
export const arMonths = (n: number) => {
  if (n === 1) return 'شهر';
  if (n === 2) return 'شهرين';
  return n <= 10 ? `${arWords(n)} أشهر` : `${arWords(n)} شهراً`;
};

/** How often a payment is collected: "شهرية", "ربع سنوية"… */
export const arFrequency = (months: number) => ({ 1: 'شهرية', 3: 'ربع سنوية', 6: 'نصف سنوية', 12: 'سنوية' })[months] ?? 'دورية';

/** The length of an agreement: "سنة ميلادية", "سنتين ميلاديتين", else in months. */
export const arTerm = (months: number) => (months === 12 ? 'سنة ميلادية' : months === 24 ? 'سنتين ميلاديتين' : arMonths(months));

/** Whole months covered by start…end (both included), to the nearest month; no end = 12. */
export const monthsCovered = (start: string, end?: string | null) => {
  if (!start || !end) return 12;
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  return Math.max(1, Math.round((y2 - y1) * 12 + (m2 - m1) + (d2 + 1 - d1) / 30.4));
};

export interface PriceLine {
  name: string;
  qty: number;
  unitPrice: number;
}

/** Net total of the price lines after the discount — mirrors the backend's agreementTotal (utils/collect/rules.js). */
export const agreementTotal = ({ items, discountPct }: { items: Pick<PriceLine, 'qty' | 'unitPrice'>[]; discountPct: number }) =>
  Math.round(items.reduce((a, i) => a + i.qty * i.unitPrice, 0) * (100 - discountPct)) / 100;
