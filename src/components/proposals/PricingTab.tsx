import { useMemo } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppDispatch } from '@/redux/hooks/hooks';
import {
  addImplGroup,
  addImplLine,
  addLicense,
  removeImplGroup,
  removeImplLine,
  removeLicense,
  setField,
  setImplGroupDiscount,
  setLicenseField,
  setNotes,
  updateImplGroup,
  updateImplLine,
  updateLicense,
} from '@/redux/slices/proposalBuilderSlice';
import { discountOverLimit, formatUsd, groupDiscountPct, needsApproval, proposalTotals, termLabel } from '@/lib/proposalMath';
import { personName, type Proposal, type ProposalCatalog, type ProposalOpportunity } from '@/types/proposal.types';
import LinesTextarea from './LinesTextarea';
import { Box, Field, NativeSelect, NumberInput, Pill, RailSection, RemoveButton, fieldCls } from './builderUi';

const groupBy = <T,>(list: T[], key: (x: T) => string) => {
  const m = new Map<string, T[]>();
  list.forEach((x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]));
  return [...m];
};

export default function PricingTab({ proposal, catalog, canEdit }: { proposal: Proposal; catalog: ProposalCatalog; canEdit: boolean }) {
  const dispatch = useAppDispatch();
  const max = catalog.settings.maxDiscount;
  const t = useMemo(() => proposalTotals(proposal), [proposal]);
  const termEmpty = !(Number(proposal.licenses.termMonths) > 0) && !(Number(proposal.licenses.termDays) > 0);
  const services = groupBy(catalog.services.filter((s) => s.active), (s) => s.category);
  const skus = groupBy(catalog.skus.filter((s) => s.active), (s) => s.family || 'Other');
  const opp = typeof proposal.opportunity === 'object' ? (proposal.opportunity as ProposalOpportunity) : null;
  const users = opp?.expectedUsers || 1;
  const over = discountOverLimit(proposal, max);
  const waiting = needsApproval(proposal);

  const addService = (g: number, code: string) => {
    if (!code) return;
    if (code === '__custom') {
      dispatch(addImplLine({ g, line: { serviceId: '', name: 'New item', qty: 1, unitPrice: 0 } }));
      return;
    }
    const s = catalog.services.find((x) => x.code === code);
    if (s) dispatch(addImplLine({ g, line: { serviceId: s.code, name: s.name, qty: 1, unitPrice: s.price || 0 } }));
  };

  const addSku = (code: string) => {
    const s = catalog.skus.find((x) => x.code === code);
    if (s) dispatch(addLicense({ skuId: s.code, name: s.name, skuCode: s.skuCode, qty: users, pricePerUserMonth: s.pricePerUserMonth }));
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Currency">
          <input className={fieldCls} value="USD ($)" readOnly disabled />
        </Field>
        <Field label="VAT %">
          <NumberInput value={proposal.vat} max={100} step={0.5} ariaLabel="VAT percent" disabled={!canEdit} onChange={(v) => dispatch(setField({ key: 'vat', value: v }))} />
        </Field>
      </div>

      <RailSection
        title="Implementation tables"
        hint={'One table per legal entity, like "LT Implementation". Columns: description · qty · unit price. Each table has its own discount; 0 = no discount.'}
      >
        {proposal.implementation.groups.map((g, gi) => (
          <Box key={gi}>
            <div className="grid grid-cols-[minmax(0,1fr)_2rem] gap-1.5">
              <input
                className={`${fieldCls} font-semibold`}
                value={g.title}
                aria-label="Table title"
                disabled={!canEdit}
                onChange={(e) => dispatch(updateImplGroup({ g: gi, title: e.target.value }))}
              />
              <RemoveButton label="Remove table" onClick={() => dispatch(removeImplGroup(gi))} disabled={!canEdit} />
            </div>
            {g.lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_3.5rem_6rem_2rem] gap-1.5">
                <input
                  className={fieldCls}
                  value={l.name}
                  title={l.name}
                  aria-label="Description"
                  disabled={!canEdit}
                  onChange={(e) => dispatch(updateImplLine({ g: gi, i, patch: { name: e.target.value } }))}
                />
                <NumberInput value={l.qty} ariaLabel="Quantity" disabled={!canEdit} onChange={(v) => dispatch(updateImplLine({ g: gi, i, patch: { qty: v } }))} />
                <NumberInput value={l.unitPrice} ariaLabel="Unit price (USD)" disabled={!canEdit} onChange={(v) => dispatch(updateImplLine({ g: gi, i, patch: { unitPrice: v } }))} />
                <RemoveButton label="Remove line" onClick={() => dispatch(removeImplLine({ g: gi, i }))} disabled={!canEdit} />
              </div>
            ))}
            {canEdit && (
              <NativeSelect value="" ariaLabel="Add a service" onChange={(v) => addService(gi, v)}>
                <option value="">+ Add a service from the price list…</option>
                {services.map(([cat, list]) => (
                  <optgroup key={cat} label={cat}>
                    {list.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.name}
                        {s.price ? ` · ${formatUsd(s.price, 0)}` : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value="__custom">Custom line…</option>
              </NativeSelect>
            )}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Field label="Discount % (this table)" className="w-36">
                <NumberInput
                  value={groupDiscountPct(proposal.implementation, g)}
                  max={100}
                  step={0.5}
                  ariaLabel={`Discount percent for ${g.title}`}
                  disabled={!canEdit}
                  onChange={(v) => dispatch(setImplGroupDiscount({ g: gi, value: v }))}
                />
              </Field>
              <div className="text-right text-xs text-on-surface-variant tabular-nums">
                {(t.groups[gi]?.disc ?? 0) > 0 && <p>Discount: −{formatUsd(t.groups[gi].disc)}</p>}
                <p>
                  Total after VAT: <b className="text-on-surface">{formatUsd(t.groups[gi]?.total ?? 0)}</b>
                </p>
              </div>
            </div>
          </Box>
        ))}
        {canEdit && (
          <Button type="button" variant="outline" size="sm" onClick={() => dispatch(addImplGroup())}>
            <Plus /> Implementation table
          </Button>
        )}
      </RailSection>

      <RailSection title="Microsoft licenses" hint="Columns: users · $ per user / month. The PDF shows the yearly unit price.">
        {proposal.licenses.lines.map((l, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_3.5rem_5rem_2rem] items-center gap-1.5">
            <div className="min-w-0 text-sm text-on-surface">
              <span className="block truncate" title={l.name}>
                {l.name}
              </span>
              <small className="block truncate text-[11px] text-on-surface-variant">{l.skuCode || 'SKU code not set'}</small>
            </div>
            <NumberInput value={l.qty} ariaLabel="Users" disabled={!canEdit} onChange={(v) => dispatch(updateLicense({ i, patch: { qty: v } }))} />
            <NumberInput value={l.pricePerUserMonth} ariaLabel="Price per user per month (USD)" disabled={!canEdit} onChange={(v) => dispatch(updateLicense({ i, patch: { pricePerUserMonth: v } }))} />
            <RemoveButton label="Remove license" onClick={() => dispatch(removeLicense(i))} disabled={!canEdit} />
          </div>
        ))}
        {!proposal.licenses.lines.length && <p className="text-xs text-on-surface-variant">No licenses.</p>}
        {canEdit && (
          <NativeSelect value="" ariaLabel="Add a Microsoft SKU" onChange={addSku}>
            <option value="">+ Add a Microsoft SKU…</option>
            {skus.map(([fam, list]) => (
              <optgroup key={fam} label={fam}>
                {list.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name} · ${s.pricePerUserMonth}/mo
                  </option>
                ))}
              </optgroup>
            ))}
          </NativeSelect>
        )}
        {/* Step 1 — Microsoft's eligibility discount: ticked = eligible, which
            reveals its %; unticked = not eligible (0%). */}
        <div className="space-y-2.5 rounded-xl border border-outline-variant/30 p-3">
          <label className="flex items-center gap-2 text-sm text-on-surface">
            <input
              type="checkbox"
              checked={proposal.licenses.eligibilityDiscount}
              disabled={!canEdit}
              onChange={(e) => {
                const value = e.target.checked;
                dispatch(setLicenseField({ key: 'eligibilityDiscount', value }));
                if (!value) dispatch(setLicenseField({ key: 'eligibilityDiscountPct', value: 0 }));
              }}
              className="h-4 w-4 shrink-0 rounded accent-primary focus-visible:ring-[2px] focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
            />
            <span className="font-medium">Eligible for Microsoft discount</span>
            <Pill tone={proposal.licenses.eligibilityDiscount ? 'ok' : 'info'}>
              {proposal.licenses.eligibilityDiscount ? 'Eligible' : 'Not eligible'}
            </Pill>
          </label>
          {proposal.licenses.eligibilityDiscount && (
            <>
              <Field label="Microsoft discount %" className="max-w-[12rem]">
                <NumberInput
                  value={proposal.licenses.eligibilityDiscountPct}
                  max={100}
                  step={0.5}
                  ariaLabel="Microsoft discount percent"
                  disabled={!canEdit}
                  onChange={(v) => dispatch(setLicenseField({ key: 'eligibilityDiscountPct', value: v }))}
                />
              </Field>
              <div className="space-y-0.5 text-xs tabular-nums text-on-surface-variant">
                <div className="flex justify-between gap-2">
                  <span>License total</span>
                  <span>{formatUsd(t.licSum)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Microsoft discount ({proposal.licenses.eligibilityDiscountPct}%)</span>
                  <span>−{formatUsd(t.licEligDisc)}</span>
                </div>
                <div className="flex justify-between gap-2 font-semibold text-on-surface">
                  <span>Total after Microsoft discount</span>
                  <span>{formatUsd(t.licBase)}</span>
                </div>
              </div>
            </>
          )}
        </div>
        {/* Step 2 — the last discount, applied to the total after Microsoft's. */}
        <div className="grid grid-cols-2 gap-3">
          <Field label={proposal.licenses.eligibilityDiscount ? 'Final discount % (after Microsoft)' : 'License discount %'}>
            <NumberInput value={proposal.licenses.discountPct} max={100} step={0.5} ariaLabel="License discount percent" disabled={!canEdit} onChange={(v) => dispatch(setLicenseField({ key: 'discountPct', value: v }))} />
          </Field>
        </div>
        {/* Billing term = months + days; each day is 1/30 of the monthly price. */}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Billing term (months)">
            <NumberInput
              value={proposal.licenses.termMonths}
              min={0}
              max={120}
              step={1}
              ariaLabel="Billing term in months"
              disabled={!canEdit}
              onChange={(v) => dispatch(setLicenseField({ key: 'termMonths', value: Math.max(0, Math.round(v) || 0) }))}
            />
          </Field>
          <Field label="Days">
            <NumberInput
              value={proposal.licenses.termDays ?? 0}
              min={0}
              max={30}
              step={1}
              ariaLabel="Billing term extra days"
              disabled={!canEdit}
              onChange={(v) => dispatch(setLicenseField({ key: 'termDays', value: Math.min(30, Math.max(0, Math.round(v) || 0)) }))}
            />
          </Field>
        </div>
        <p className={`text-xs ${termEmpty ? 'text-error' : 'text-on-surface-variant'}`}>
          {termEmpty
            ? 'Enter months or days — with neither, the price uses 12 months.'
            : `Term: ${termLabel(proposal.licenses)} · each day = monthly price ÷ 30`}
        </p>
      </RailSection>

      <RailSection title="Notes under the budget">
        <LinesTextarea
          value={proposal.notes}
          rows={3}
          ariaLabel="Notes under the budget"
          placeholder="e.g. 100 hours customization for every project (For free)"
          disabled={!canEdit}
          onChange={(lines) => dispatch(setNotes(lines))}
        />
      </RailSection>

      <RailSection title="Discount">
        {over && waiting ? (
          <Pill tone="warn">Discount above the {max}% limit — shown to the approving admin</Pill>
        ) : over ? (
          <Pill tone="ok">Discount above the limit, approved by {personName(proposal.approvedBy)}</Pill>
        ) : (
          <Pill tone="ok">Discount within the {max}% limit</Pill>
        )}
        <p className="text-xs text-on-surface-variant">
          Every proposal needs an admin's approval before the PDF can be downloaded or emailed. Saving a change to an approved
          proposal sends it back to Draft, to be approved again.
        </p>
      </RailSection>

      <div className="space-y-1 rounded-xl bg-surface-container-low p-3 text-sm tabular-nums">
        <div className="flex justify-between gap-2">
          <span className="text-on-surface-variant">Implementation (incl. VAT)</span>
          <span>{formatUsd(t.implementation)}</span>
        </div>
        {t.licEligDisc > 0 && (
          <>
            <div className="flex justify-between gap-2 text-xs text-on-surface-variant">
              <span>Microsoft discount ({proposal.licenses.eligibilityDiscountPct}%)</span>
              <span>−{formatUsd(t.licEligDisc)}</span>
            </div>
            <div className="flex justify-between gap-2 text-xs text-on-surface-variant">
              <span>Total after Microsoft discount</span>
              <span>{formatUsd(t.licBase)}</span>
            </div>
          </>
        )}
        {t.licDisc > 0 && (
          <>
            <div className="flex justify-between gap-2 text-xs text-on-surface-variant">
              <span>
                {t.licEligDisc > 0 ? 'Final discount' : 'License discount'} ({proposal.licenses.discountPct}%)
              </span>
              <span>−{formatUsd(t.licDisc)}</span>
            </div>
            <div className="flex justify-between gap-2 text-xs text-on-surface-variant">
              <span>Licenses after discount</span>
              <span>{formatUsd(t.licNet)}</span>
            </div>
          </>
        )}
        <div className="flex justify-between gap-2">
          <span className="text-on-surface-variant">Licenses (incl. VAT)</span>
          <span>{formatUsd(t.licenses)}</span>
        </div>
        <div className="flex justify-between gap-2 border-t border-outline-variant/40 pt-1 text-base font-extrabold text-on-surface">
          <span>Grand total</span>
          <span>{formatUsd(t.grand)}</span>
        </div>
      </div>
    </div>
  );
}
