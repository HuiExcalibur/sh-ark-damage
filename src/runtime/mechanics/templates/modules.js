import { conditionInputLayers, conditionInputOn } from '../condition-inputs.js';

function condition(rule, context) {
  if (rule.when === 'always') return true;
  if (rule.when === 'hpAbove') {
    const { hpPercent = 100 } = context;
    return Number.isFinite(hpPercent) && hpPercent >= 0 && hpPercent <= 100 ? hpPercent > rule.threshold : null;
  }
  if (rule.when === 'targetAir' || rule.when === 'groundInRange') {
    const flag = context[rule.when];
    return typeof flag === 'boolean' ? flag : null;
  }
  return null;
}

function traitEffect(rule, key, context) {
  const match = condition(rule, context);
  if (match === false) return { empty: true };
  if (rule.status === 'review' || match === null) {
    return { missing: rule.missing ?? '未计入模组特性（生命条件未知）' };
  }
  const hp = context.hpPercent ?? 100;
  const source = rule.when === 'hpAbove'
    ? `${hp === 100 ? '按自身满生命计算' : `自身生命 ${hp}%`}，模组特性（高于 ${rule.threshold}%）攻速 +${rule.value}`
    : `模组特性 · ${rule.text}`;
  return {
    effect: { id: `module.${key}.trait`, type: rule.type, mode: rule.mode, value: rule.value, source },
    feature: rule.feature,
  };
}

const trait = { resolve({ rule, key, context }) { return traitEffect(rule, key, context); } };
export function registerModules(builder) {
  builder.register('module.trait.self-stat', trait);
  builder.register('module.trait.hp-threshold', trait);
  builder.register('module.trait.air-attack-scale', trait);
  builder.register('module.trait.ground-aspd', trait);
  builder.register('module.trait.review-penetration', trait);
  builder.register('module.trait.unmodeled', { resolve() { return { empty: true }; } });
  builder.register('module.special-penetration', {
    featureRank: 30,
    intrinsic({ rule, panel }) {
      return {
        phase: 6,
        effects: [{
          type: rule.type, mode: rule.mode, value: rule.value,
          source: `模组 · ${panel.module.name} · ${rule.source}`,
        }],
        feature: rule.shareFeature,
        ...(rule.clearMissing ? { clearMissing: rule.clearMissing } : {}),
      };
    },
  });
  builder.register('module.special-component', {
    intrinsic({ rule }) {
      return { components: [rule.component] };
    },
  });
  builder.register('module.conditional-effect', {
    featureRank: 45,
    intrinsic({ rule, panel, context }) {
      const raw = context?.talentInputs?.[rule.input.key];
      const numeric = rule.input.type === 'number';
      const layers = numeric ? conditionInputLayers(rule.input, null, raw) : 1;
      if (!numeric && !conditionInputOn(rule.input, raw, context)) {
        return { missing: [`未勾选「${rule.input?.label ?? '满足模组条件'}」，未计入「${rule.name}」`] };
      }
      if (rule.components) return { components: rule.components(layers, context, panel), feature: rule.shareFeature };
      if (numeric && !layers) return { feature: rule.shareFeature };
      return {
        phase: 5,
        effects: rule.effects.map(effect => ({
          ...effect,
          ...(numeric ? { value: effect.value * layers } : {}),
          source: `模组 · ${panel.module.name} · ${effect.source ?? rule.name}${numeric ? ` × ${layers} 层` : ''}`,
        })),
        feature: rule.shareFeature,
      };
    },
  });
}
