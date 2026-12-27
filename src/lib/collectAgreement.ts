import { contractPdfFileName, esc, isSaudi } from '@/lib/collectDocument';
import { arClause, arFrequency, arLongDate, arMonths, arTerm, arWeekday, arWords, monthsCovered } from '@/lib/collectArabic';
import type { AgreementLayout, CollectSettings, ContractDetail } from '@/types/collect.types';

// Grow Path Collect — the printable Arabic agreements (implementation,
// integration, SLA), laid out like the company's own signed forms: a cover, a
// table of contents, the parties, the numbered clauses and the signatures.
// Like lib/collectDocument.ts this returns one self-contained HTML document
// that the browser prints. The clause texts come from the contract type
// (Settings › Contract types) or the contract's own copy; only the wording
// that wraps contract data is written here.
//
// Page numbers can't be printed in the table of contents: browsers have no way
// to know on which page a heading lands.

const DOTS = '....................';

const NAVY = '#002059';

export const DEFAULT_SUBJECT: Record<AgreementLayout, (system: string) => string> = {
  implementation: () => 'Dynamic365 Finance and Operation Implementation',
  integration: (system) => (system ? `${system} integration with D365` : ''),
  sla: () => 'Dynamic 365 Finance and Operation',
};

/** Steps printed beside each phase of the implementation payment table. */
const PHASE_STEPS: Record<string, string[]> = {
  'Analysis Phase Completion': ['Kick Off Meeting and plan', 'Business analysis', 'Master data Preparation'],
  'Execution Phase Completion': ['System Setup and configuration', 'Sample master data uploading', 'Test Script FDD'],
  'UAT Phase Completion': ['Training', 'User Acceptance Test (UAT)'],
  'Go Live Phase Completion': ['Uploading Live Master data', 'Go live and operation'],
};

/** Installment names of the integration type, as its Arabic form words them. */
const ARABIC_PHASES: Record<string, string> = {
  'Advance payment': 'دفعة مقدمة',
  'After project delivery': 'بعد تسليم المشروع',
};

const lines = (s: unknown) =>
  String(s ?? '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

const usd = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** "$1,834" — cents only when there are some. */
const usdShort = (v: number) => usd(v).replace(/\.00$/, '');
const ltr = (s: string) => `<bdi dir="ltr">${s}</bdi>`;
const slashDate = (s: string) => s.split('-').map(Number).join('/');
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 1000) / 10}%` : '—');

/** Reading direction of a line, from its first letter. */
const dirOf = (s: string) => (/^[^A-Za-z\u0600-\u06FF]*[A-Za-z]/.test(s) ? 'ltr' : 'rtl');

/** Escaped text with **bold**. */
const rich = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

const ARABIC = /[\u0600-\u06FF]/;
/** "شركة X" for an Arabic name that doesn't already say what it is. */
const withCompany = (name: string) => (!ARABIC.test(name) || /^(شركة|مؤسسة|مجموعة|جمعية|هيئة|مصنع|مكتب)/.test(name) ? name : `شركة ${name}`);

/**
 * The scope of work, written line by line: "# title", "## subtitle",
 * "- bullet", "1. item", "| cell | cell |" (first row = header), **bold**.
 */
const renderScope = (text: string) => {
  const out: string[] = [];
  let table: string[][] = [];
  let list: { tag: 'ul' | 'ol'; dir: string; start: number; items: string[] } | null = null;
  const flush = () => {
    if (table.length) {
      const [head, ...body] = table;
      const row = (cells: string[], tag: string) => `<tr>${head.map((_, i) => `<${tag}>${rich(cells[i] ?? '')}</${tag}>`).join('')}</tr>`;
      out.push(
        `<table class="grid${body.length <= 12 ? ' keep' : ''}" dir="${dirOf(head.join(' '))}"><thead>${row(head, 'th')}</thead><tbody>${body.map((r) => row(r, 'td')).join('')}</tbody></table>`,
      );
      table = [];
    }
    if (list) {
      out.push(`<${list.tag} dir="${list.dir}"${list.tag === 'ol' ? ` start="${list.start}"` : ''}>${list.items.map((i) => `<li>${i}</li>`).join('')}</${list.tag}>`);
      list = null;
    }
  };
  const item = (tag: 'ul' | 'ol', body: string, start = 1) => {
    const dir = dirOf(body);
    if (table.length || (list && (list.tag !== tag || list.dir !== dir))) flush();
    list ??= { tag, dir, start, items: [] };
    list.items.push(rich(body));
  };
  for (const raw of text.split('\n')) {
    const x = raw.trim();
    if (x.startsWith('|')) {
      if (list) flush();
      table.push(x.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
      continue;
    }
    const heading = /^(#{1,2})\s+(.+)$/.exec(x);
    const bullet = /^[-•]\s+(.+)$/.exec(x);
    const numbered = /^(\d+)[.)]\s+(.+)$/.exec(x);
    if (bullet) item('ul', bullet[1]);
    else if (numbered) item('ol', numbered[2], Number(numbered[1]));
    else {
      flush();
      if (heading) out.push(`<h${heading[1].length + 2} dir="${dirOf(heading[2])}">${rich(heading[2])}</h${heading[1].length + 2}>`);
      else if (x) out.push(`<p dir="${dirOf(x)}">${rich(x)}</p>`);
    }
  }
  flush();
  return out.join('');
};

/** The full printable agreement. */
export function buildAgreementHtml(c: ContractDetail, s: CollectSettings, layout: AgreementLayout, today: string, assetBase = ''): string {
  const p = s.document;
  const us = p.ar ?? {};
  const k = c.customerDetail;
  const them = k?.ar ?? {};
  const t = c.type;
  const own = c.document;
  const a = c.agreement;
  const sa = isSaudi(c);
  const sla = layout === 'sla';

  const issued = a?.issueDate || today;
  const system = a?.system || '';
  const subject = a?.subject || DEFAULT_SUBJECT[layout](system) || c.name;
  const signerTitle = a?.signerTitle || us.signerTitle || p.signerTitle;
  const company = us.legalName || p.legalName;
  const customer = withCompany(them.name || k?.name || c.customer.name);
  const customerSigner = them.signer || k?.signer || k?.contactName;
  const customerTitle = them.signerTitle || k?.signerTitle;
  const months = monthsCovered(c.startDate, c.endDate);
  const monthly = Math.round((c.value / months) * 100) / 100;
  const period = t?.periodMonths ?? 3;

  const clauses = (own ? own.clauses : t?.form?.clauses ?? []).filter((cl) => cl.title.trim() || cl.body.trim());
  const notes = lines(c.notes);
  // The contract's special terms go just before the closing clause.
  if (notes.length) clauses.splice(Math.max(0, clauses.length - 1), 0, { title: 'شروط خاصة بهذا التعاقد', body: notes.join('\n') });
  const fixed = sla ? 3 : 5;

  const vars: Record<string, string> = {
    first_party: company,
    customer,
    customer_en: k?.name ?? c.customer.name,
    subject,
    system: system || DOTS,
    system_code: system.replace(/[^A-Za-z0-9]/g, '') || 'System',
    law: sa ? 'الأنظمة المعمول بها في المملكة العربية السعودية' : 'القانون بجمهورية مصر العربية',
    courts: sa ? 'المحاكم المختصة بالمملكة العربية السعودية' : 'المحاكم المصرية المختصة',
    governing_law: sa ? 'الأنظمة السعودية' : 'القانون المصري',
    dispute_venue: sa ? 'المحاكم المختصة بالمملكة العربية السعودية' : 'محاكم محافظة القاهرة',
    clause_count: arWords(fixed + clauses.length),
    monthly_price: usdShort(monthly).slice(1),
    monthly_words: arWords(monthly),
    period: arMonths(period),
    period_label: arFrequency(period),
    period_months: String(period),
    uplift_pct: String(t?.renewalUpliftPct ?? 0),
    contract_no: c.no,
    contract: c.name,
    contract_value: usd(c.value),
    start_date: arLongDate(c.startDate),
    end_date: c.endDate ? arLongDate(c.endDate) : DOTS,
    company: s.company,
    contact: k?.contactName || DOTS,
    account_manager: k?.accountManager || DOTS,
  };
  const F = (x: string) => x.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, name: string) => vars[name] ?? all);

  const blocks: string[] = [];
  const toc: { id: string; label: string }[] = [];
  let n = 0;
  const section = (title: string, body: string, extra = '') => {
    n++;
    const label = sla ? `المادة رقم ${n} - ${title}` : `${arClause(n)} - ${title}`;
    toc.push({ id: `c${n}`, label });
    blocks.push(`<section><h2 id="c${n}"><span>${esc(label)}</span>${extra}</h2>${body}</section>`);
  };
  const paras = (L: string[]) => L.map((x) => `<p>${rich(F(x))}</p>`).join('');
  const numbered = (L: string[], start = 1) => (L.length ? `<ol start="${start}">${L.map((x) => `<li>${rich(F(x))}</li>`).join('')}</ol>` : '');

  // ── Parties ────────────────────────────────────────────────────────────────
  const party = (ord: string, name: string, alias: string, o: { legalForm?: string; cr?: string; crOffice?: string; taxNo?: string; address?: string }, signer?: string, title?: string) =>
    `<p><b><u>${ord}: ${esc(name)}</u></b> ويشار إليها في هذه الاتفاقية بـ: ${alias} وهي ${esc(o.legalForm || `شركة ${DOTS}`)} بموجب سجل تجاري رقم (${ltr(esc(o.cr || DOTS))}) <b>صادر من ${esc(
      o.crOffice || DOTS,
    )}</b> وبطاقة ضريبية ${ltr(esc(o.taxNo || DOTS))} والكائن مقرها/ ${esc(o.address || DOTS)} ويمثلها في هذه الاتفاقية:</p><div class="rep"><b>الأستاذ/ ${esc(signer || DOTS)}</b><b>بصفته / ${esc(title || DOTS)}</b></div>`;
  blocks.push(
    `<section><h1>مقدمـــــــة</h1><p>إنه في يوم ${arWeekday(issued)} الموافق ${ltr(slashDate(issued))} تحررت هذه الاتفاقية والمشار اليها فيما بعد بـ "اتفاقية" سارية المفعول ومتفق عليها بين كل من:</p>${party(
      'اولاً',
      company,
      '"الشركة" او "المورد" او "الطرف الأول"',
      { legalForm: us.legalForm || p.legalForm, cr: us.cr || p.cr, crOffice: us.crOffice || p.crOffice, taxNo: us.taxNo || p.taxNo, address: us.address || p.address },
      us.signer || p.signer,
      signerTitle,
    )}${party(
      'ثانياً',
      `السادة/ ${customer}`,
      '"الطرف الثاني" أو "متلقي الخدمة"',
      { legalForm: them.legalForm || k?.legalForm, cr: k?.cr, crOffice: them.crOffice || k?.crOffice, taxNo: k?.taxNo, address: them.address || k?.address },
      customerSigner,
      customerTitle,
    )}</section>`,
  );

  const preamble = paras(lines(own ? own.preamble : t?.form?.preamble));
  if (sla) {
    blocks.push(`<section><h3>موضوع الاتفاقية:</h3>${preamble}</section>`);
    blocks.push(
      `<section><h3>مدة التعاقد:</h3><p>هذه الإتفاقية سارية لمدة ${arTerm(months)} تبدأ من تاريخ ${arLongDate(c.startDate)}${c.endDate ? ` الى تاريخ ${arLongDate(c.endDate)}` : ''}</p></section>`,
    );
  } else {
    blocks.push(`<section><h3>تمهيد:</h3>${preamble}</section>`);
    section('التمهيد', '<p>يعتبر التمهيد جزء لا يتجزأ من هذا العقد ومكملًا ومتمماً له</p>');
    section(
      'الاتفاق',
      `<p>اتفق الطرفان على أن يقوم الطرف الأول بعمل <b>${ltr(esc(subject))}</b> للطرف الثاني وطبقا لاحتياجات العميل والمواصفات الفنية وأجزاء النظام الموضحة بالعرض الفني والمالي المقدم للطرف الثاني${
        layout === 'implementation' ? ' مع تقديم التراخيص اللازمة لتشغيل مستخدمين البرنامج' : ''
      }</p>`,
    );
  }

  // ── Prices ─────────────────────────────────────────────────────────────────
  const items = a?.items?.length ? a.items : [sla ? { name: 'SLA Subscription', qty: months, unitPrice: monthly } : { name: c.name, qty: 1, unitPrice: c.value }];
  const gross = items.reduce((x, i) => x + i.qty * i.unitPrice, 0);
  const discountPct = a?.items?.length ? a.discountPct : 0;
  const vatPct = Number(sa ? p.vatSA : p.vatEG) || 0;
  const vat = Math.round(c.value * vatPct) / 100;
  const money = sla ? usdShort : usd;
  // One generated line shows the contract value itself, so rounding never prints another total.
  const lineTotal = (i: { qty: number; unitPrice: number }) => (a?.items?.length ? i.qty * i.unitPrice : c.value);
  const sumRow = (label: string, v: string, cls = '') => `<tr class="sum ${cls}"><td colspan="4">${label}</td><td>${v}</td></tr>`;
  const priceTable = `<table class="price" dir="ltr"><thead><tr><th class="or">Item#</th><th>Product</th><th>${sla ? 'Months' : 'QTY'}</th><th>Unit Price</th><th>Total Selling</th></tr></thead><tbody>${items
    .map((i, x) => `<tr><td>${x + 1}</td><td class="pr">${esc(i.name)}</td><td>${i.qty}</td><td>${money(i.unitPrice)}</td><td>${money(lineTotal(i))}</td></tr>`)
    .join('')}${discountPct ? sumRow(`Discount ${discountPct}%`, money(gross - c.value), 'disc') : ''}${
    sla
      ? items.length > 1 || discountPct
        ? sumRow('TOTAL', money(c.value))
        : ''
      : `${sumRow('TOTAL', money(c.value))}${vatPct ? sumRow(`VAT ${vatPct}%`, money(vat)) + sumRow('Total After VAT', money(c.value + vat)) : ''}`
  }</tbody></table>`;

  // ── Payment ────────────────────────────────────────────────────────────────
  const terms = [...lines(own ? own.typeTerms : t?.paymentTerms), ...lines(own?.payTerms)];
  const bank = lines(p.bank);
  const bankHtml = bank.length ? `<p><b>بيانات الحساب البنكي للطرف الأول:</b><br>${bank.map((x) => `<bdi>${esc(x)}</bdi>`).join('<br>')}</p>` : '';
  const plan = [...c.installments]
    .sort((x, y) => x.dueDate.localeCompare(y.dueDate))
    .map((i) => ({ name: i.name.replace(/\s*\d+(\.\d+)?%$/, ''), share: pct(i.amount, c.value) }));

  if (sla) {
    section(
      'مقابل خدمات الدعم الفني',
      `<ul><li>العملة المستخدمة في هذه الاتفاقية هي (الجنيه المصري – دولار أمريكي) وذلك بناء على إتفاق مسبق بين الشركتين قبل وقت الدفع بإسبوعين.</li></ul>${priceTable}`,
    );
    section('شروط السداد', numbered(terms) + bankHtml);
  } else {
    section(
      'أجر التراخيص والخدمات',
      `<p><b>أسعار خدمات التطبيق التشغيلية:-</b></p>${layout === 'implementation' ? '<ul><li><b>خدمات التطبيق والتشغيل (Implementation Services)</b></li></ul>' : ''}${priceTable}`,
    );
    const planHtml =
      layout === 'integration'
        ? `<ul class="plan">${plan.map((i) => `<li><b>${ltr(i.share)} ${esc(ARABIC_PHASES[i.name] ?? i.name)}</b></li>`).join('')}</ul>`
        : `<table class="phases" dir="ltr"><thead><tr><th colspan="2">Description</th><th class="or">Percentage</th></tr></thead>${plan
            .map((i) => {
              const steps = PHASE_STEPS[i.name] ?? [i.name];
              return `<tbody>${steps
                .map(
                  (x, j) =>
                    `<tr>${j ? '' : `<td class="ph" rowspan="${steps.length}">${esc(i.name)}</td>`}<td>${esc(x)}</td>${j ? '' : `<td class="pc" rowspan="${steps.length}">${i.share}</td>`}</tr>`,
                )
                .join('')}</tbody>`;
            })
            .join('')}</table>`;
    section('طريقة السداد', numbered(terms.slice(0, 1)) + planHtml + numbered(terms.slice(1), 2) + bankHtml);
  }

  // ── Scope, then the form's own clauses ─────────────────────────────────────
  section(
    sla ? 'نطاق العمل محل العقد' : 'نطاق العمل بالمشروع',
    `<div class="scope">${renderScope(F(c.scope || t?.defaultScope || ''))}</div>`,
    sla ? '<small dir="ltr">TECHNICAL PROPOSAL</small>' : '',
  );
  for (const cl of clauses) {
    const L = lines(cl.body);
    section(F(cl.title), L.length > 1 ? numbered(L) : paras(L));
  }

  // ── Signatures ─────────────────────────────────────────────────────────────
  const ourSigner = us.signer || p.signer;
  const dash = ltr(issued.split('-').map(Number).reverse().join('-'));
  const signRow = (label: string, x?: string, y?: string) => `<tr><td>${label} ${esc(x || DOTS)}</td><td>${label} ${esc(y || DOTS)}</td></tr>`;
  // Kept on the same page as the closing clause.
  const closing = blocks.pop();
  blocks.push(
    `<div class="last">${closing}${sla
      ? `<table class="sign bare"><tbody><tr class="hd"><td><u>الطرف الأول / First Party</u></td><td><u>الطرف الثاني / Second Party</u></td></tr>${signRow('الاسم:', ourSigner, customerSigner)}${signRow('الوظيفة:', signerTitle, customerTitle)}<tr><td>التوقيع: ${DOTS}</td><td>التوقيع: ${DOTS}</td></tr></tbody></table>`
      : `<table class="sign"><tbody><tr class="hd"><td>الطرف الأول<br>${esc(company)}</td><td>الطرف الثاني<br>${esc(customer)}</td></tr>${signRow('الإسم :-', ourSigner, customerSigner)}${signRow('الوظيفة :-', signerTitle, customerTitle)}<tr><td>التاريخ :- ${dash}</td><td>التاريخ :- ${dash}</td></tr><tr><td>التوقيع :- ${DOTS}</td><td>التوقيع :- ${DOTS}</td></tr></tbody></table>`}</div>`,
  );

  // ── Cover, contents and page frame ─────────────────────────────────────────
  const title = own?.title || t?.form?.title || t?.name || '';
  const asset = (f: string) => esc(`${assetBase}/collect/${f}`);
  const impl = layout === 'implementation';
  const cover = impl
    ? `<div class="cover" dir="ltr"><img src="${asset('agreement-cover-implementation.jpg')}" alt=""><div class="ct">${esc(title)}</div><div class="cd"><span>Presented Date:</span><b>${issued
        .split('-')
        .map(Number)
        .reverse()
        .join(' - ')}</b><span>Presented To:</span><b><bdi>${esc(k?.name ?? c.customer.name)}</bdi></b><span>Presented By:</span><b>Grow Path</b></div></div>`
    : `<div class="cover"><img src="${asset('agreement-cover.jpg')}" alt=""><div class="cb"><div class="t">${esc(title)}</div><div>بين كلا من</div><div class="t">${esc(company)}</div><div>و</div><div class="t">${esc(customer)}</div></div></div>`;
  const tocHtml = `<section class="toc"><h2 class="th"><span>${sla ? 'المحتـــــوي' : 'جدول المحتويات'}</span></h2>${toc.map((x) => `<a href="#${x.id}">${esc(x.label)}</a>`).join('')}</section>`;

  // Pre-printed / plain paper: keep the margins, leave our artwork out.
  const designed = (p.paper || 'designed') === 'designed';
  const top = designed ? (impl ? 32 : 29) : p.paper === 'preprinted' ? Number(p.topMm) || 0 : 16;
  const bottom = designed ? (impl ? 6 : 33) : p.paper === 'preprinted' ? Math.max(0, (Number(p.bottomMm) || 0) - 9) : 6;
  const navyFoot = designed && !impl;
  const contact = [p.phone, p.web, lines(p.footAddr).at(-1)].filter(Boolean);
  const frame = !designed
    ? ''
    : impl
      ? `<div class="lh"><div class="bar"><img src="${asset('agreement-band-logo.png')}" alt="Grow Path"></div></div>`
      : `<div class="lh"><img class="pg" src="${asset('agreement-page.png')}" alt="Grow Path"><div class="contact" dir="ltr">${contact.map((x) => `<span>${esc(x)}</span>`).join('')}</div></div>`;

  const css = `
@page {
  size: A4;
  margin: 0 0 9mm 0;
  @bottom-center { content: counter(page); font: 9pt "Open Sans", Arial, sans-serif; color: ${navyFoot ? '#fff' : '#6B7686'}; ${navyFoot ? `background: ${NAVY};` : ''} }
}
@page :first { margin: 0; @bottom-center { content: none; background: none; } }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; }
body { font-family: "Open Sans", "Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif; font-size: 12.5px; line-height: 1.85; color: #111; background: #fff; }
b { font-weight: 700; }
p { margin: 0 0 7px; text-align: justify; orphans: 2; widows: 2; }
p[dir=ltr], li, .grid p { text-align: start; }
h1 { font-size: 16px; text-align: center; text-decoration: underline; margin: 0 0 12px; }
h2 { font-size: 14px; margin: 18px 0 8px; break-after: avoid; }
h2 > span { text-decoration: underline; text-underline-offset: 4px; }
h3, h4 { font-size: 13.5px; margin: 14px 0 6px; break-after: avoid; }
h4 { font-size: 13px; }
ol, ul { margin: 0 0 8px; padding-inline-start: 24px; }
li { margin-bottom: 4px; orphans: 2; widows: 2; }
.rep { display: flex; gap: 60px; margin: 2px 0 16px; }
table { width: 100%; border-collapse: collapse; margin: 8px 0 14px; font-size: 12px; line-height: 1.5; }
tr { break-inside: avoid; }
thead { display: table-header-group; }
.price th, .price td, .phases th, .phases td { border: 1px solid #222; padding: 5px 9px; text-align: center; }
.price th, .phases th { background: ${NAVY}; color: #fff; }
.price th.or, .phases th.or { background: #ED7D31; }
.price .pr, .price th:nth-child(2) { text-align: left; }
.price td { font-weight: 600; white-space: nowrap; }
.price td.pr { white-space: normal; }
.price .sum td { background: #F2F2F2; }
.price .disc td { color: #E00000; }
.phases tbody, .keep, .last, section:has(> .price) { break-inside: avoid; }
.phases td { text-align: left; font-weight: 600; }
.phases td.ph { width: 26%; text-align: center; color: ${NAVY}; }
.phases td.pc { width: 18%; text-align: center; }
.grid th { background: #1F4E79; color: #fff; }
.grid th, .grid td { border: 1px solid #C9D3DF; padding: 5px 9px; text-align: start; vertical-align: middle; }
.grid tbody tr:nth-child(odd) td { background: rgba(222, 235, 247, .45); }
.sign { margin-top: 20px; table-layout: fixed; break-inside: avoid; font-weight: 700; font-size: 13px; }
.sign td { border: 1px solid #333; padding: 11px 10px; }
.sign .hd td { text-align: center; padding: 6px; }
.sign.bare td { border: 0; }
.toc { break-after: page; padding-top: 8mm; }
.toc .th { text-align: center; color: #2F5C9E; font-weight: 400; font-size: 18px; margin: 0 0 18px; }
.toc .th > span { text-decoration: none; }
.toc a { display: block; padding: 5px 2px; color: #111; text-decoration: none; border-bottom: 1px dotted #9AA5B1; }
${
  sla
    ? `h2 { display: flex; justify-content: space-between; align-items: center; background: #0F6FC6; color: #fff; font-weight: 400; font-size: 16px; padding: 4px 10px; border-block: 2px solid #0B5AA3; }
h2 > span { text-decoration: none; }
h2 small { font-size: 12px; letter-spacing: 1px; }
.toc .th { justify-content: center; color: #fff; font-size: 15px; }
section > h3 { text-decoration: underline; }
.scope h3 { background: #C9E1FA; padding: 4px 8px; letter-spacing: 1px; }
.scope h4 { text-decoration: underline; }
.grid th { background: #0A2540; text-align: center; }
.grid td:first-child { font-weight: 600; color: #0A2540; }
.grid td:nth-child(2) { background: #DFF0FE !important; color: #1F5FE0; font-weight: 600; text-align: center; }
.scope h3:first-child + p + .grid td:nth-child(2) { background: none !important; color: #111; font-weight: 400; }`
    : ''
}
.cover { position: relative; z-index: 2; width: 210mm; height: 296.8mm; overflow: hidden; background: #fff; break-after: page; }
.cover img { position: absolute; inset: 0; width: 100%; height: 100%; }
.cover .cb { position: absolute; left: 10.5%; width: 80%; top: 20%; height: 26%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; color: #fff; font-size: 17px; line-height: 1.7; padding: 0 8mm; }
.cover .cb .t { font-size: 23px; font-weight: 700; }
.cover .ct { position: absolute; left: 4.6%; top: 37.5%; width: 43%; font-size: 21px; line-height: 1.4; font-weight: 700; color: #1F497D; }
.cover .cd { position: absolute; left: 3.5%; top: 57%; width: 40%; display: flex; flex-direction: column; font-size: 16px; line-height: 1.4; color: #000; }
.cover .cd b { font-size: 25px; margin-bottom: 22px; }
.sheet { position: relative; }
.frame { width: 100%; margin: 0; font-size: inherit; line-height: inherit; position: relative; z-index: 1; }
.frame > thead > tr > td, .frame > tfoot > tr > td { padding: 0; }
.frame > tbody > tr { break-inside: auto; }
.frame > tbody > tr > td { padding: 0 19mm; }
.sp-top { height: ${top}mm; } .sp-bot { height: ${bottom}mm; }
.lh { position: fixed; top: 0; left: 0; width: 210mm; height: 288mm; overflow: hidden; z-index: 0; }
.lh .pg { position: absolute; top: 0; left: 0; width: 210mm; height: 297mm; }
.lh .bar { height: 23.5mm; background: #052558; }
.lh .bar img { position: absolute; left: 17mm; top: 3.4mm; height: 17mm; }
.lh .contact { position: absolute; left: 12mm; right: 12mm; bottom: 3mm; display: flex; justify-content: space-between; color: #fff; font-weight: 700; font-size: 12.5px; }
@media screen {
  body { background: #E6E9EE; }
  .cover, .sheet { width: 210mm; margin: 12px auto; box-shadow: 0 2px 12px rgba(15, 27, 45, .15); background: #fff; }
  .lh { position: absolute; height: 23.5mm; ${impl ? '' : 'height: 25mm;'} }
  .lh .contact { display: none; }
  .sp-bot { height: 8mm; }
}`;

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>${esc(contractPdfFileName(c))}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Arabic:wght@400;600;700&family=Open+Sans:wght@400;600;700&display=swap">
<style>${css}</style>
</head>
<body>
${cover}
<div class="sheet">
${frame}
<table class="frame">
<thead><tr><td><div class="sp-top"></div></td></tr></thead>
<tfoot><tr><td><div class="sp-bot"></div></td></tr></tfoot>
<tbody><tr><td>
${tocHtml}
${blocks.join('\n')}
</td></tr></tbody>
</table>
</div>
</body>
</html>`;
}
