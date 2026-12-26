const DEFAULT_INPUT_LABEL = '满足天赋条件';

/** Return the canonical user-input metadata for a talent rule, including legacy data. */
export function talentInputOf(rule) {
  const input = rule?.input;
  if (input && typeof input === 'object' && typeof input.key === 'string' && input.key) {
    return {
      ...input,
      type: ['number', 'select'].includes(input.type) ? input.type : 'checkbox',
    };
  }
  if (typeof rule?.inputKey !== 'string' || !rule.inputKey) return null;
  return {
    key: rule.inputKey,
    type: 'checkbox',
    label: rule.inputLabel || DEFAULT_INPUT_LABEL,
    hint: rule.inputHint || '',
  };
}

/** Upgrade the old flat inputKey/inputLabel/inputHint fields when decoding older packages. */
export function normalizeTalentRule(rule) {
  const input = talentInputOf(rule);
  if (!input) return rule;
  if (rule.input && !Object.hasOwn(rule, 'inputKey')) return rule;
  const { inputKey, inputLabel, inputHint, ...rest } = rule;
  return { ...rest, input };
}
