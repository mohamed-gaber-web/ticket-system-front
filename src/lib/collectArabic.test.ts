import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { agreementTotal, arClause, arFrequency, arLongDate, arMonths, arTerm, arWeekday, arWords, monthsCovered } from './collectArabic.ts';

describe('Arabic wording of the agreement forms', () => {
  it('writes amounts in words', () => {
    assert.equal(arWords(0), 'صفر');
    assert.equal(arWords(16), 'ستة عشر');
    assert.equal(arWords(1834), 'ألف وثمانمائة وأربعة وثلاثون');
    assert.equal(arWords(22008), 'اثنان وعشرون ألف وثمانية');
    assert.equal(arWords(2000), 'ألفان');
    assert.equal(arWords(5200), 'خمسة آلاف ومائتان');
    assert.equal(arWords(103000), 'مائة وثلاثة آلاف');
    assert.equal(arWords(4200000), 'أربعة ملايين ومائتان ألف');
    assert.equal(arWords(1833.33), 'ألف وثمانمائة وثلاثة وثلاثون و33/100');
    assert.equal(arWords(99.999), 'مائة');
  });

  it('writes dates and weekdays', () => {
    assert.equal(arWeekday('2026-03-24'), 'الثلاثاء');
    assert.equal(arWeekday('2026-05-17'), 'الأحد');
    assert.equal(arLongDate('2026-05-17'), '17 مايو 2026');
  });

  it('numbers the clauses', () => {
    assert.equal(arClause(1), 'البند الأول');
    assert.equal(arClause(10), 'البند العاشر');
    assert.equal(arClause(11), 'البند الحادي عشر');
    assert.equal(arClause(16), 'البند السادس عشر');
    assert.equal(arClause(20), 'البند العشرون');
    assert.equal(arClause(21), 'البند الحادي والعشرون');
    assert.equal(arClause(30), 'البند رقم 30');
  });

  it('describes periods', () => {
    assert.equal(arMonths(3), 'ثلاثة أشهر');
    assert.equal(arFrequency(3), 'ربع سنوية');
    assert.equal(arTerm(12), 'سنة ميلادية');
    assert.equal(monthsCovered('2026-05-17', '2027-05-16'), 12);
    assert.equal(monthsCovered('2026-01-01', '2026-06-30'), 6);
    assert.equal(monthsCovered('2026-01-31', '2026-02-27'), 1);
    assert.equal(monthsCovered('2026-05-17', null), 12);
  });

  it('totals the price lines after the discount', () => {
    assert.equal(agreementTotal({ items: [{ qty: 1, unitPrice: 9100 }], discountPct: 20 }), 7280);
    assert.equal(agreementTotal({ items: [{ qty: 12, unitPrice: 1834 }], discountPct: 0 }), 22008);
    assert.equal(agreementTotal({ items: [{ qty: 3, unitPrice: 33.33 }], discountPct: 10 }), 89.99);
  });
});
