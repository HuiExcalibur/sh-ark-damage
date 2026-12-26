/**
 * Conditional effects default to their maximum benefit. A false value or an
 * explicit layer count is stored only when the user narrows the assumption;
 * a missing value means "condition met" / "maximum layers".
 */
let defaultMode = 'full';

export function setConditionDefaultMode(mode) {
  defaultMode = mode === 'conservative' ? 'conservative' : 'full';
}

export function getConditionDefaultMode() {
  return defaultMode;
}

export function conditionInputOn(input, raw, context = {}) {
  if (raw === true) return true;
  if (raw === false) return false;
  if (defaultMode === 'conservative') return false;
  if (typeof input?.defaultWhen === 'function') return input.defaultWhen(context) === true;
  return input?.default !== false;
}

// 塔露拉 S3 的波数与同波追加数在缺省时必须采用随窗口时长变化的默认值，而非上限；
// 斩业星熊 S3 的主动关闭时点缺省为 32 秒（自然结束），满收益与保守模式均不使用 0。
const DEFAULT_ON_MISSING_KEYS = new Set([
  'char_4247_oxi:skill:sk3:normalWaves',
  'char_4247_oxi:skill:sk3:overloadWaves',
  'char_4247_oxi:skill:sk3:normalExtra',
  'char_4247_oxi:skill:sk3:overloadExtra',
  'char_1044_hsgma2:skill:sk3:closeAt',
]);

export function conditionInputLayers(input, selected, raw) {
  const floor = input?.min ?? 0;
  const ceiling = Math.max(floor, selected?.max ?? input?.max ?? 99);
  if (!Number.isFinite(raw) && (input?.key?.endsWith(':explicitCount') || DEFAULT_ON_MISSING_KEYS.has(input?.key))) raw = input.default;
  if (!Number.isFinite(raw) && defaultMode === 'conservative') return floor;
  const value = Number.isFinite(raw) ? Math.floor(raw) : ceiling;
  return Math.max(floor, Math.min(ceiling, value));
}

export function automaticCounts(state) {
  if (!state.talentInputs) return state;
  const inputs = Object.entries(state.talentInputs).filter(([key]) => !key.endsWith(':explicitCount'));
  if (inputs.length === Object.keys(state.talentInputs).length) return state;
  const next = { ...state };
  if (inputs.length) next.talentInputs = Object.fromEntries(inputs);
  else delete next.talentInputs;
  return next;
}

/** Resolve a mutually exclusive condition state from a known option set. */
export function conditionInputOption(input, raw) {
  const options = Array.isArray(input?.options) ? input.options : [];
  const values = new Set(options.map((option) => option?.value).filter((value) => typeof value === 'string'));
  if (typeof raw === 'string' && values.has(raw)) return raw;
  const fallback = defaultMode === 'conservative' ? input?.conservative : input?.default;
  if (typeof fallback === 'string' && values.has(fallback)) return fallback;
  return options[0]?.value ?? '';
}
