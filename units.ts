export interface UnitDef { label: string; step: number; min: number; decimals: boolean }

/** Single source of truth for selling units (also sent to the frontend). */
export const UNITS: Record<string, UnitDef> = {
  kg:         { label: 'كيلو',      step: 0.25, min: 0.25, decimals: true },
  half_kg:    { label: 'نصف كيلو',  step: 1,    min: 1,    decimals: false },
  quarter_kg: { label: 'ربع كيلو',  step: 1,    min: 1,    decimals: false },
  gram:       { label: 'جرام',      step: 50,   min: 50,   decimals: false },
  liter:      { label: 'لتر',       step: 0.5,  min: 0.5,  decimals: true },
  half_liter: { label: 'نصف لتر',   step: 1,    min: 1,    decimals: false },
  piece:      { label: 'قطعة',      step: 1,    min: 1,    decimals: false },
  pack:       { label: 'عبوة',      step: 1,    min: 1,    decimals: false },
  jar:        { label: 'برطمان',    step: 1,    min: 1,    decimals: false },
  bottle:     { label: 'زجاجة',     step: 1,    min: 1,    decimals: false },
};
export const MAX_QTY = 1000;
export const unitLabel = (u: string): string => UNITS[u]?.label ?? u;
export const isMultiple = (qty: number, step: number): boolean => {
  const r = qty / step;
  return Math.abs(r - Math.round(r)) < 1e-6;
};
