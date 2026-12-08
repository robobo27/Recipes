import type { Ingredient, UnitDisplayMode } from './types.js';

const FRACTIONS: Array<{ val: number; str: string }> = [
  { val: 1 / 8, str: '1/8' },
  { val: 1 / 4, str: '1/4' },
  { val: 1 / 3, str: '1/3' },
  { val: 3 / 8, str: '3/8' },
  { val: 1 / 2, str: '1/2' },
  { val: 5 / 8, str: '5/8' },
  { val: 2 / 3, str: '2/3' },
  { val: 3 / 4, str: '3/4' },
  { val: 7 / 8, str: '7/8' },
];

export function formatFraction(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  const whole = Math.floor(value + 1e-6);
  const rem = value - whole;

  if (rem < 0.03) {
    return String(whole);
  }
  if (rem > 0.97) {
    return String(whole + 1);
  }

  for (const frac of FRACTIONS) {
    if (Math.abs(rem - frac.val) <= 0.03) {
      return whole > 0 ? `${whole} ${frac.str}` : frac.str;
    }
  }

  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function formatDecimal(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 100) return String(Math.round(value));
  if (value >= 10) {
    const rounded = Math.round(value * 2) / 2;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '');
  }
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '');
}

export function scaleQuantity(qty: number | null | undefined, scale: number): number | null {
  if (qty == null || !Number.isFinite(qty)) return null;
  if (!Number.isFinite(scale) || scale <= 0) return qty;
  return qty * scale;
}

function formatQtyPart(
  qty: number | null | undefined,
  unit: string | null | undefined,
  text: string | null | undefined,
  scale: number,
  useFraction: boolean
): string {
  if (qty != null && Number.isFinite(qty)) {
    if (Math.abs(scale - 1) < 1e-6 && text && text.trim().length > 0) {
      return text.trim();
    }
    const scaled = qty * scale;
    const numStr = useFraction ? formatFraction(scaled) : formatDecimal(scaled);
    return unit && unit.trim().length > 0 ? `${numStr} ${unit.trim()}` : numStr;
  }
  if (text && text.trim().length > 0) {
    return text.trim();
  }
  return '';
}

export function formatIngredient(
  ingredient: Ingredient,
  scale = 1,
  mode: UnitDisplayMode = 'dual'
): { primary: string; secondary: string; full: string } {
  const usPart = formatQtyPart(ingredient.usQty, ingredient.usUnit, ingredient.usText, scale, true);
  const metricPart = formatQtyPart(
    ingredient.metricQty,
    ingredient.metricUnit,
    ingredient.metricText,
    scale,
    false
  );

  const namePart = [ingredient.name.trim(), ingredient.prepNote?.trim()]
    .filter((s): s is string => Boolean(s && s.length > 0))
    .join(', ');

  if (!usPart && !metricPart) {
    const fallback = ingredient.rawText?.trim() || namePart;
    return { primary: fallback, secondary: '', full: fallback };
  }

  if (mode === 'us') {
    const qty = usPart || metricPart;
    const full = namePart ? `${qty} ${namePart}` : qty;
    return { primary: qty, secondary: '', full };
  }

  if (mode === 'metric') {
    const qty = metricPart || usPart;
    const full = namePart ? `${qty} ${namePart}` : qty;
    return { primary: qty, secondary: '', full };
  }

  // dual mode
  if (usPart && metricPart) {
    const qty = `${usPart} (${metricPart})`;
    const full = namePart ? `${qty} ${namePart}` : qty;
    return { primary: usPart, secondary: metricPart, full };
  }

  const single = usPart || metricPart;
  const full = namePart ? `${single} ${namePart}` : single;
  return { primary: single, secondary: '', full };
}

export function estimateMetricFromUs(
  qty: number,
  unit: string,
  ingredientName = ''
): { qty: number; unit: string } | null {
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const u = unit.toLowerCase().replace(/\./g, '').trim();
  const n = ingredientName.toLowerCase();

  // Weight units
  if (u === 'oz' || u === 'ounce' || u === 'ounces') {
    return { qty: Math.round(qty * 28.35), unit: 'g' };
  }
  if (u === 'lb' || u === 'lbs' || u === 'pound' || u === 'pounds') {
    const g = qty * 453.6;
    return g >= 1000
      ? { qty: Math.round((g / 1000) * 100) / 100, unit: 'kg' }
      : { qty: Math.round(g), unit: 'g' };
  }
  if (u === 'stick' || u === 'sticks') {
    return { qty: Math.round(qty * 113), unit: 'g' };
  }

  // Fluid / volume units
  const isLiquid =
    /\b(water|milk|cream|broth|stock|oil|juice|wine|vinegar|vanilla|extract|coffee|espresso|sauce|syrup|honey|milk)\b/.test(
      n
    );

  if (u === 'fl oz') {
    return { qty: Math.round(qty * 30), unit: 'mL' };
  }
  if (u === 'tsp' || u === 'teaspoon' || u === 'teaspoons') {
    if (isLiquid) return { qty: Math.round(qty * 5 * 10) / 10, unit: 'mL' };
    const density = n.includes('salt') ? 6 : n.includes('baking') ? 5 : 4.5;
    return { qty: Math.round(qty * density * 10) / 10, unit: 'g' };
  }
  if (u === 'tbsp' || u === 'tbs' || u === 'tablespoon' || u === 'tablespoons') {
    if (isLiquid) return { qty: Math.round(qty * 15), unit: 'mL' };
    const density = n.includes('butter') ? 14 : n.includes('sugar') ? 12.5 : 10;
    return { qty: Math.round(qty * density * 10) / 10, unit: 'g' };
  }
  if (u === 'cup' || u === 'cups' || u === 'c') {
    if (isLiquid) return { qty: Math.round(qty * 240), unit: 'mL' };
    if (n.includes('flour')) return { qty: Math.round(qty * 125), unit: 'g' };
    if (n.includes('cocoa')) return { qty: Math.round(qty * 90), unit: 'g' };
    if (n.includes('brown sugar')) return { qty: Math.round(qty * 215), unit: 'g' };
    if (n.includes('powdered sugar') || n.includes('confectioner')) {
      return { qty: Math.round(qty * 120), unit: 'g' };
    }
    if (n.includes('sugar')) return { qty: Math.round(qty * 200), unit: 'g' };
    if (n.includes('butter')) return { qty: Math.round(qty * 227), unit: 'g' };
    if (n.includes('oat')) return { qty: Math.round(qty * 90), unit: 'g' };
    if (n.includes('cheese')) return { qty: Math.round(qty * 115), unit: 'g' };
    return { qty: Math.round(qty * 240), unit: 'mL' };
  }
  if (u === 'pint' || u === 'pt') {
    return { qty: Math.round(qty * 473), unit: 'mL' };
  }
  if (u === 'quart' || u === 'qt') {
    return { qty: Math.round(qty * 946), unit: 'mL' };
  }
  return null;
}

export function estimateUsFromMetric(
  qty: number,
  unit: string,
  ingredientName = ''
): { qty: number; unit: string } | null {
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const u = unit.toLowerCase().replace(/\./g, '').trim();
  const n = ingredientName.toLowerCase();

  if (u === 'kg') {
    return { qty: Math.round(qty * 2.2046 * 4) / 4, unit: 'lb' };
  }
  if (u === 'g' || u === 'gram' || u === 'grams') {
    if (qty >= 450) return { qty: Math.round((qty / 453.6) * 4) / 4, unit: 'lb' };
    if (n.includes('butter') || qty >= 28) {
      return { qty: Math.round((qty / 28.35) * 4) / 4, unit: 'oz' };
    }
    const tsp = qty / 5;
    if (tsp <= 3) return { qty: Math.round(tsp * 4) / 4, unit: 'tsp.' };
    return { qty: Math.round((qty / 15) * 4) / 4, unit: 'Tbs' };
  }
  if (u === 'l' || u === 'liter' || u === 'liters') {
    return { qty: Math.round((qty * 1000) / 240 * 4) / 4, unit: 'cup' };
  }
  if (u === 'ml' || u === 'milliliter' || u === 'milliliters') {
    if (qty >= 120) return { qty: Math.round((qty / 240) * 8) / 8, unit: 'cup' };
    if (qty >= 15) return { qty: Math.round((qty / 15) * 4) / 4, unit: 'Tbs' };
    return { qty: Math.round((qty / 5) * 4) / 4, unit: 'tsp.' };
  }
  return null;
}

export interface TimerChip {
  label: string;
  seconds: number;
}

export function extractTimerChips(text: string): TimerChip[] {
  const chips: TimerChip[] = [];
  const seen = new Set<string>();
  const regex =
    /\b(\d+(?:\.\d+)?)(?:\s*(?:to|-|–)\s*(\d+(?:\.\d+)?))?\s*(hours?|hrs?|hr|minutes?|mins?|min|seconds?|secs?|sec)\b/gi;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const low = parseFloat(match[1]);
    const high = match[2] ? parseFloat(match[2]) : null;
    const unitRaw = match[3].toLowerCase();
    if (!Number.isFinite(low)) continue;
    const targetVal = high != null && Number.isFinite(high) ? low : low;

    let seconds = 0;
    let shortUnit = 'min';
    if (unitRaw.startsWith('h')) {
      seconds = Math.round(targetVal * 3600);
      shortUnit = 'hr';
    } else if (unitRaw.startsWith('s')) {
      seconds = Math.round(targetVal);
      shortUnit = 'sec';
    } else {
      seconds = Math.round(targetVal * 60);
      shortUnit = 'min';
    }

    if (seconds <= 0) continue;
    const label = high != null ? `${low}–${high} ${shortUnit}` : `${low} ${shortUnit}`;
    const key = `${label}:${seconds}`;
    if (!seen.has(key)) {
      seen.add(key);
      chips.push({ label, seconds });
    }
  }
  return chips;
}

export function parseDurationMinutes(text: string): number | null {
  const chips = extractTimerChips(text);
  if (chips.length === 0) return null;
  return Math.max(1, Math.round(chips[0].seconds / 60));
}
