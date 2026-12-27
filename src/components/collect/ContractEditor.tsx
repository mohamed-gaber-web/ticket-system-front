import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { useAppDispatch, useAppSelector } from '@/redux/hooks/hooks';
import { collectChanged, openDrawer, openEditor } from '@/redux/slices/collectSlice';
import { createContract, getCollectCustomers, getContract, getNextContractNo, updateContract } from '@/api/collectApi';
import { CURRENCIES, LAYOUT_LABELS, SCOPE_HINT, apiError, money, n0 } from '@/lib/collect';
import { DEFAULT_SUBJECT } from '@/lib/collectAgreement';
import { agreementTotal } from '@/lib/collectArabic';
import { billingSummary, generateInstallments, type DraftInstallment } from '@/lib/collectCalc';
import { Field, INPUT, Loading, Modal, Select, TEXTAREA, TableBox, TD, TH, Warning } from '@/components/collect/CollectUi';
import { ContractPdfDialog } from '@/components/collect/ContractPdfDialog';
import type { AgreementLayout, ContractDetail, ContractType, Currency, Customer } from '@/types/collect.types';

// Grow Path Collect — the contract editor (§9.5): contract fields, the
// installment schedule (generated from the type, or edited by hand) and the
// scope / special terms. A new contract opens its PDF preview after saving.

interface Row extends Omit<DraftInstallment, 'amount'> {
  key: string;
  amount: string;
  paid: number;
}

interface PriceRow {
  key: string;
  name: string;
  qty: string;
  unitPrice: string;
}

/** The Arabic agreement forms' own fields, as typed. */
interface AgreementDraft {
  issueDate: string;
  subject: string;
  system: string;
  signerTitle: string;
  items: PriceRow[];
  discountPct: string;
}

interface Form {
  no: string;
  customer: string;
  type: string;
  name: string;
  value: string;
  currency: Currency;
  startDate: string;
  endDate: string;
  deliveryDate: string;
  scope: string;
  notes: string;
}

const EMPTY: Form = { no: '', customer: '', type: '', name: '', value: '', currency: 'USD', startDate: '', endDate: '', deliveryDate: '', scope: '', notes: '' };

const BLANK_AGREEMENT: AgreementDraft = { issueDate: '', subject: '', system: '', signerTitle: '', items: [], discountPct: '' };

const agreementLayout = (t?: ContractType | null): AgreementLayout | null => (t?.layout && t.layout !== 'standard' ? t.layout : null);

/** The contract value the price lines add up to (null while there are none). */
const pricedValue = (a: AgreementDraft) =>
  a.items.length
    ? agreementTotal({ items: a.items.map((i) => ({ qty: Number(i.qty) || 0, unitPrice: Number(i.unitPrice) || 0 })), discountPct: Number(a.discountPct) || 0 })
    : null;

let rowSeq = 0;
const toRows = (list: DraftInstallment[]): Row[] => list.map((i) => ({ ...i, key: `r${++rowSeq}`, amount: String(i.amount), paid: 0 }));

export function ContractEditor() {
  const dispatch = useAppDispatch();
  const editorId = useAppSelector((s) => s.collect.ui.editorId);
  const types = useAppSelector((s) => s.collect.meta?.types ?? []);
  const isNew = editorId === 'new';
  const open = !!editorId;

  const [form, setForm] = useState<Form>(EMPTY);
  const [agreement, setAgreement] = useState<AgreementDraft>(BLANK_AGREEMENT);
  const [rows, setRows] = useState<Row[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pdfFor, setPdfFor] = useState<string | null>(null);
  const [original, setOriginal] = useState<ContractDetail | null>(null);

  const hasPayments = rows.some((r) => r.paid > 0);
  const type = types.find((t) => t.id === form.type) ?? null;
  const layout = agreementLayout(type);
  const priced = layout ? pricedValue(agreement) : null;

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    (async () => {
      try {
        const list = await getCollectCustomers(true);
        if (!live) return;
        setCustomers(list);
        if (isNew) {
          const no = await getNextContractNo();
          if (!live) return;
          setOriginal(null);
          setForm({ ...EMPTY, no });
          setAgreement(BLANK_AGREEMENT);
          setRows([]);
        } else if (editorId) {
          const d = await getContract(editorId);
          if (!live) return;
          setOriginal(d);
          setForm({
            no: d.no,
            customer: d.customer.id,
            type: d.typeId,
            name: d.name,
            value: String(d.value),
            currency: d.currency,
            startDate: d.startDate,
            endDate: d.endDate ?? '',
            deliveryDate: d.deliveryDate ?? '',
            scope: d.scope,
            notes: d.notes,
          });
          const a = d.agreement;
          setAgreement(
            a
              ? {
                  issueDate: a.issueDate ?? '',
                  subject: a.subject,
                  system: a.system,
                  signerTitle: a.signerTitle,
                  items: a.items.map((i) => ({ key: `r${++rowSeq}`, name: i.name, qty: String(i.qty), unitPrice: String(i.unitPrice) })),
                  discountPct: a.discountPct ? String(a.discountPct) : '',
                }
              : BLANK_AGREEMENT,
          );
          setRows(d.installments.map((i) => ({ _id: i.id, key: i.id, name: i.name, dueDate: i.dueDate, amount: String(i.amount), paid: i.paid })));
        }
      } catch (e) {
        toast.error(apiError(e, 'Could not load the contract'));
        dispatch(openEditor(null));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [open, isNew, editorId, dispatch]);

  const close = () => dispatch(openEditor(null));
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  /** Price lines drive the contract value, so the two can never disagree. */
  const changeAgreement = (patch: Partial<AgreementDraft>) => {
    const next = { ...agreement, ...patch };
    setAgreement(next);
    const v = pricedValue(next);
    if (v !== null) set('value', String(v));
  };
  const setItem = (key: string, patch: Partial<PriceRow>) => changeAgreement({ items: agreement.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) });

  const regenerate = (f: Form = form, t = type) => {
    if (!t || hasPayments) return;
    setRows(toRows(generateInstallments({ value: Number(f.value) || 0, startDate: f.startDate, endDate: f.endDate, deliveryDate: f.deliveryDate }, t)));
  };

  const changeType = (id: string) => {
    const t = types.find((x) => x.id === id) ?? null;
    const prevType = types.find((x) => x.id === form.type);
    const next = { ...form, type: id };
    // Prefill the scope from the type while it is still the previous type's default (or empty).
    if (t && (!form.scope.trim() || form.scope === prevType?.defaultScope)) next.scope = t.defaultScope;
    setForm(next);
    // The general manager signs the implementation agreements; the others use the title in Settings.
    if (agreementLayout(t) === 'implementation' && !agreement.signerTitle) setAgreement((x) => ({ ...x, signerTitle: 'المدير العام' }));
    if (!hasPayments && next.startDate && Number(next.value) > 0) regenerate(next, t);
  };

  const changeCustomer = (id: string) => {
    const c = customers.find((x) => x.id === id);
    setForm((f) => ({ ...f, customer: id, currency: hasPayments ? f.currency : c?.currency ?? f.currency }));
  };

  const sum = rows.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const value = Number(form.value) || 0;
  const diff = Math.round((value - sum) * 100) / 100;

  const missing = useMemo(() => {
    if (!form.customer) return 'Choose the customer';
    if (!form.type) return 'Choose the contract type';
    if (!form.name.trim()) return 'Enter the contract name';
    if (layout === 'integration' && !agreement.system.trim()) return 'Enter the system being integrated';
    if (layout && agreement.items.some((i) => !i.name.trim() || !(Number(i.qty) > 0) || !(Number(i.unitPrice) >= 0))) return 'Complete the price lines';
    if (layout && !(Number(agreement.discountPct || 0) >= 0 && Number(agreement.discountPct || 0) <= 100)) return 'The discount must be between 0 and 100%';
    if (!(value > 0)) return 'Enter the contract value';
    if (!form.startDate) return 'Choose the start date';
    if (form.endDate && form.endDate < form.startDate) return 'The end date is before the start date';
    if (rows.some((r) => !r.name.trim() || !r.dueDate || !(Number(r.amount) >= 0))) return 'Complete the installment details';
    return null;
  }, [form, value, rows, layout, agreement]);

  const save = async () => {
    if (missing) return;
    setSaving(true);
    const body = {
      ...form,
      value,
      agreement: layout
        ? {
            issueDate: agreement.issueDate || null,
            subject: agreement.subject.trim(),
            system: agreement.system.trim(),
            signerTitle: agreement.signerTitle.trim(),
            items: agreement.items.map((i) => ({ name: i.name.trim(), qty: Number(i.qty), unitPrice: Number(i.unitPrice) })),
            discountPct: agreement.items.length ? Number(agreement.discountPct) || 0 : 0,
          }
        : null,
      installments: rows.map((r) => ({ ...(r._id ? { _id: r._id } : {}), name: r.name, dueDate: r.dueDate, amount: Number(r.amount) || 0 })),
    };
    try {
      const res = isNew ? await createContract(body) : await updateContract(editorId!, body);
      toast.success(res.message ?? 'Saved');
      void dispatch(collectChanged());
      dispatch(openEditor(null));
      dispatch(openDrawer(res.data.id));
      if (isNew) setPdfFor(res.data.id);
    } catch (e) {
      toast.error(apiError(e, 'Could not save the contract'));
    } finally {
      setSaving(false);
    }
  };

  const currencyLocked = hasPayments && !!original;

  return (
    <>
      <Modal
        open={open}
        onClose={close}
        xwide
        title={isNew ? 'New contract' : `Edit contract ${form.no}`}
        footer={
          <>
            <Button onClick={() => void save()} disabled={saving || loading || !!missing} title={missing ?? undefined}>
              {saving && <Loader2 className="animate-spin" />} {isNew ? 'Create contract' : 'Save changes'}
            </Button>
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            {missing && !loading && <span className="text-xs text-on-surface-variant">{missing}</span>}
          </>
        }
      >
        {loading ? (
          <Loading rows={5} />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Contract number" htmlFor="ce-no">
                <input id="ce-no" className={INPUT} value={form.no} onChange={(e) => set('no', e.target.value)} />
              </Field>
              <Field label="Customer" htmlFor="ce-customer" required>
                <Select id="ce-customer" value={form.customer} onChange={(e) => changeCustomer(e.target.value)}>
                  <option value="">Choose the customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Contract type" htmlFor="ce-type" required>
                <Select id="ce-type" value={form.type} onChange={(e) => changeType(e.target.value)}>
                  <option value="">Choose the type</option>
                  {types
                    .filter((t) => t.active || t.id === form.type)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <Field label="Contract name" htmlFor="ce-name" required className="sm:col-span-2 lg:col-span-3">
                <input id="ce-name" className={INPUT} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. D365 F&O implementation — Finance" />
              </Field>
              <Field label="Total value" htmlFor="ce-value" required hint={priced !== null ? 'Total of the price lines, before VAT' : layout ? 'Before VAT' : undefined}>
                <input id="ce-value" readOnly={priced !== null} type="number" min={0} step="any" className={INPUT} value={form.value} onChange={(e) => set('value', e.target.value)} />
              </Field>
              <Field label="Currency" htmlFor="ce-cur" hint={currencyLocked ? 'The currency can’t change once payments are recorded' : undefined}>
                <Select id="ce-cur" value={form.currency} disabled={currencyLocked} onChange={(e) => set('currency', e.target.value as Currency)}>
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Start date" htmlFor="ce-start" required>
                <input id="ce-start" type="date" className={INPUT} value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
              </Field>
              <Field label="End date" htmlFor="ce-end" hint={type?.billingMode === 'recurring' && !form.endDate ? 'Empty = 12 months' : undefined}>
                <input id="ce-end" type="date" className={INPUT} value={form.endDate} min={form.startDate || undefined} onChange={(e) => set('endDate', e.target.value)} />
              </Field>
              {type?.billingMode === 'phases' && (
                <Field label="Expected delivery date" htmlFor="ce-delivery">
                  <input id="ce-delivery" type="date" className={INPUT} value={form.deliveryDate} onChange={(e) => set('deliveryDate', e.target.value)} />
                </Field>
              )}
            </div>
            {type && <p className="text-xs text-on-surface-variant">Billing: {billingSummary(type)}</p>}

            {layout && (
              <section className="space-y-3 rounded-[0.75rem] bg-surface-container-low p-3">
                <h3 className="gpc-h text-sm font-semibold text-on-surface">{LAYOUT_LABELS[layout]}</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Agreement date" htmlFor="ce-issue" hint="Empty = the day it is printed">
                    <input id="ce-issue" type="date" className={INPUT} value={agreement.issueDate} onChange={(e) => changeAgreement({ issueDate: e.target.value })} />
                  </Field>
                  {layout === 'integration' && (
                    <Field label="System being integrated" htmlFor="ce-system" required>
                      <input id="ce-system" className={INPUT} value={agreement.system} onChange={(e) => changeAgreement({ system: e.target.value })} placeholder="e.g. Gedia" />
                    </Field>
                  )}
                  <Field label={layout === 'sla' ? 'Supported software' : 'Service to deliver'} htmlFor="ce-subject">
                    <input
                      id="ce-subject"
                      dir="auto"
                      className={INPUT}
                      value={agreement.subject}
                      onChange={(e) => changeAgreement({ subject: e.target.value })}
                      placeholder={DEFAULT_SUBJECT[layout](agreement.system.trim())}
                    />
                  </Field>
                  <Field label="Our signatory’s title" htmlFor="ce-signer-title" hint="Empty = the title in Settings">
                    <input id="ce-signer-title" dir="auto" className={INPUT} value={agreement.signerTitle} onChange={(e) => changeAgreement({ signerTitle: e.target.value })} />
                  </Field>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="me-auto text-xs text-on-surface-variant">
                    {agreement.items.length ? 'Price table' : `No price lines — the table prints one line with the ${layout === 'sla' ? 'monthly price × months' : 'contract value'}.`}
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={hasPayments && !agreement.items.length}
                    title={hasPayments && !agreement.items.length ? 'Payments are already recorded' : undefined}
                    onClick={() =>
                      changeAgreement({
                        items: [
                          ...agreement.items,
                          {
                            key: `r${++rowSeq}`,
                            name: layout === 'sla' ? 'SLA Subscription' : form.name,
                            qty: layout === 'sla' ? '12' : '1',
                            unitPrice: agreement.items.length ? '0' : String(layout === 'sla' ? Math.round((value / 12) * 100) / 100 : value),
                          },
                        ],
                      })
                    }
                  >
                    <Plus /> Price line
                  </Button>
                </div>
                {agreement.items.length > 0 && (
                  <>
                    <TableBox>
                      <table className="w-full min-w-[560px] text-sm">
                        <thead>
                          <tr className="border-b border-outline-variant/40">
                            <th className={TH}>Product</th>
                            <th className={TH}>{layout === 'sla' ? 'Months' : 'Quantity'}</th>
                            <th className={TH}>Unit price</th>
                            <th className={TH}>Total</th>
                            <th className={TH}>
                              <span className="sr-only">Delete</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {agreement.items.map((i) => (
                            <tr key={i.key}>
                              <td className="px-1 py-1">
                                <input aria-label="Product" className={INPUT} value={i.name} onChange={(e) => setItem(i.key, { name: e.target.value })} />
                              </td>
                              <td className="w-28 px-1 py-1">
                                <input aria-label="Quantity" type="number" min={0} step="any" className={INPUT} value={i.qty} onChange={(e) => setItem(i.key, { qty: e.target.value })} />
                              </td>
                              <td className="w-36 px-1 py-1">
                                <input aria-label="Unit price" type="number" min={0} step="any" className={INPUT} value={i.unitPrice} onChange={(e) => setItem(i.key, { unitPrice: e.target.value })} />
                              </td>
                              <td className={cn(TD, 'w-32 tabular-nums')}>{money((Number(i.qty) || 0) * (Number(i.unitPrice) || 0), form.currency)}</td>
                              <td className={cn(TD, 'w-10 px-1')}>
                                <Button size="icon-sm" variant="ghost" aria-label="Delete price line" onClick={() => changeAgreement({ items: agreement.items.filter((x) => x.key !== i.key) })}>
                                  <Trash2 className="text-error" />
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableBox>
                    <Field label="Discount %" htmlFor="ce-discount" className="max-w-40">
                      <input id="ce-discount" type="number" min={0} max={100} step="any" className={INPUT} value={agreement.discountPct} onChange={(e) => changeAgreement({ discountPct: e.target.value })} />
                    </Field>
                  </>
                )}
              </section>
            )}

            <section className="space-y-2 rounded-[0.75rem] bg-surface-container-low p-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="gpc-h me-auto text-sm font-semibold text-on-surface">Installments</h3>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!type || hasPayments || !form.startDate || !(value > 0)}
                  title={hasPayments ? 'Payments are already recorded' : undefined}
                  onClick={() => regenerate()}
                >
                  <RefreshCw /> Generate from contract type
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRows((r) => [...r, { key: `r${++rowSeq}`, name: `Installment ${r.length + 1}`, dueDate: form.startDate, amount: String(Math.max(0, diff)), paid: 0 }])}
                >
                  <Plus /> Manual installment
                </Button>
              </div>
              <p className={cn('text-xs font-semibold tabular-nums', Math.abs(diff) > 0.5 ? 'text-error' : 'text-emerald-700 dark:text-emerald-300')}>
                Installments total {money(sum, form.currency)} of {money(value, form.currency)}
                {Math.abs(diff) > 0.5 ? ` · difference ${n0(diff)}` : ' ✓'}
              </p>
              {rows.length === 0 ? (
                <p className="py-3 text-center text-sm text-on-surface-variant">No installments yet — choose the type, value and dates, then “Generate”, or save and they are generated automatically.</p>
              ) : (
                <TableBox>
                  <table className="w-full min-w-[560px] text-sm">
                    <thead>
                      <tr className="border-b border-outline-variant/40">
                        <th className={TH}>Description</th>
                        <th className={TH}>Due date</th>
                        <th className={TH}>Amount</th>
                        <th className={TH}>
                          <span className="sr-only">Delete</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, idx) => {
                        const upd = (patch: Partial<Row>) => setRows((list) => list.map((x, k) => (k === idx ? { ...x, ...patch } : x)));
                        return (
                          <tr key={r.key}>
                            <td className="px-1 py-1">
                              <input aria-label="Description" className={INPUT} value={r.name} onChange={(e) => upd({ name: e.target.value })} />
                            </td>
                            <td className="w-44 px-1 py-1">
                              <input aria-label="Due date" type="date" className={INPUT} value={r.dueDate} onChange={(e) => upd({ dueDate: e.target.value })} />
                            </td>
                            <td className="w-40 px-1 py-1">
                              <input aria-label="Amount" type="number" min={0} step="any" className={INPUT} value={r.amount} onChange={(e) => upd({ amount: e.target.value })} />
                            </td>
                            <td className={cn(TD, 'w-10 px-1')}>
                              <Button
                                size="icon-sm"
                                variant="ghost"
                                aria-label="Delete installment"
                                title={r.paid > 0 ? 'It has recorded payments' : 'Delete installment'}
                                disabled={r.paid > 0}
                                onClick={() => setRows((list) => list.filter((_, k) => k !== idx))}
                              >
                                <Trash2 className="text-error" />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </TableBox>
              )}
              {hasPayments && <Warning>Some installments have payments: they can’t be deleted and the schedule can’t be regenerated.</Warning>}
            </section>

            <div className="grid gap-3 lg:grid-cols-2">
              <Field label="Scope of work & deliverables" htmlFor="ce-scope" hint={layout ? SCOPE_HINT : 'One item per line — printed in the “Subject Matter and Scope of Work” clause'}>
                <textarea id="ce-scope" dir="auto" rows={layout ? 14 : 6} className={TEXTAREA} value={form.scope} onChange={(e) => set('scope', e.target.value)} />
              </Field>
              <Field label="Special terms for this contract" htmlFor="ce-notes" hint="Printed as a clause of its own">
                <textarea id="ce-notes" dir="auto" rows={6} className={TEXTAREA} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
              </Field>
            </div>
          </>
        )}
      </Modal>
      <ContractPdfDialog contractId={pdfFor} open={!!pdfFor} onClose={() => setPdfFor(null)} />
    </>
  );
}
