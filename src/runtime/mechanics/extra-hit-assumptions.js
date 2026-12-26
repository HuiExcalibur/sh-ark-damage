import { conditionInputLayers, conditionInputOn, getConditionDefaultMode } from './condition-inputs.js';
import { getModule } from '../data/prts-dataset.js';
import { levelValue, isCurrentPackage } from './assumption-helpers.js';

const SWIRE2_COIN_SCALES = [0.8, 0.85, 0.9, 1, 1.05, 1.1, 1.2, 1.3, 1.4, 1.5];
const APHRIS_RELAY_SCALES = [0.2, 0.2, 0.2, 0.25, 0.25, 0.25, 0.3, 0.3, 0.3, 0.3];
const NARANT2_COMEBACK_SCALES = [1.4, 1.45, 1.5, 1.55, 1.6, 1.65, 1.7, 1.8, 1.9, 2];
const NARANT3_PROJECTILE_SCALES = [1.3, 1.35, 1.4, 1.45, 1.5, 1.55, 1.6, 1.65, 1.7, 1.75];
const NARANT3_RECOVERY_SCALES = [1.2, 1.2, 1.2, 1.3, 1.3, 1.3, 1.4, 1.45, 1.5, 1.6];
export function extraSkillHitAssumptions(key, level, state) {
  const inputs = state?.talentInputs;
  if (key === 'char_1033_swire2:sk3') {
    const input = {
      type: 'number', key: 'char_1033_swire2:skill:sk3:explicitCount',
      label: '关闭技能后金币弹道命中当前目标次数',
      min: 0, max: 10, step: 1, default: 10, unit: '次',
      hint: '关闭技能后每枚消耗的金币按当前等级倍率各造成一次物理伤害；按命中当前目标的有效次数填 0–10，默认按金币上限 10 次。主击二连击保留不重复乘，不计金币获取、随机索敌、击退与其他目标。',
    };
    const count = conditionInputLayers(input, null, inputs?.[input.key]);
    return [{
      name: '千金一掷', input,
      component: () => count > 0 ? {
        id: 'swire2-coin', name: '千金一掷 · 金币弹道', kind: 'additional', damageType: 'physical',
        base: { ref: 'finalAtk', scale: levelValue(level, SWIRE2_COIN_SCALES) },
        trigger: { type: 'explicitCount', count },
      } : [],
    }];
  }
  if (key === 'char_1034_jesca2:sk3') {
    const input = {
      type: 'number', key: 'char_1034_jesca2:skill:sk3:explicitCount',
      label: '机动盾牌触发的炮弹有效命中次数',
      min: 0, max: 20, step: 1, default: 1, unit: '次',
      hint: '技能期间机动盾牌存在时立刻发射不耗弹本体炮击，每枚按 250% 攻击力物理伤害结算；按实际有效炮击次数填 0–20，默认 1 次用于按弹药轮数折算每轮期望，不推算盾牌部署与冷却。',
    };
    const count = conditionInputLayers(input, null, inputs?.[input.key]);
    const prob = count / 20;
    return [{
      name: '饱和迸射', input,
      component: () => count > 0 ? {
        id: 'jesca2-extra-bomb', name: '饱和迸射 · 机动盾牌炮击', kind: 'additional', damageType: 'physical',
        base: { ref: 'finalAtk', scale: 2.5 }, trigger: { type: 'onAttack' }, hits: 1, prob,
      } : [],
    }];
  }
  if (key === 'char_1041_angel2:sk3') {
    const input = {
      type: 'number', key: 'char_1041_angel2:skill:sk3:explicitCount',
      label: '投递坐标溅射命中当前目标次数',
      min: 0, max: 1, step: 1, default: 0, unit: '次',
      hint: '投递坐标存在且覆盖当前目标时另有一次物理溅射；按 250% 攻击力物理伤害结算，不乘 10 轮。填 1 计入、0 不计，默认 0，不推算投递部署与坐标位置。',
    };
    const count = conditionInputLayers(input, null, inputs?.[input.key]);
    return [{
      name: '使命必达！', input,
      component: () => count > 0 ? {
        id: 'angel2-splash', name: '使命必达！ · 投递坐标溅射', kind: 'additional', damageType: 'physical',
        base: { ref: 'finalAtk', scale: 2.5 }, trigger: { type: 'explicitCount', count },
      } : [],
    }];
  }
  if (key === 'char_4229_aphris:sk3') {
    const input = {
      type: 'number', key: 'char_4229_aphris:skill:sk3:explicitCount',
      label: '攻击经过中继器有效命中次数',
      min: 0, max: 20, step: 1, default: 20, unit: '次',
      hint: '攻击经过中继器后按当前等级额外造成一次法术伤害；按实际有效经过次数填 0–20，默认全部 20 次，并按弹药轮数取每轮期望，不推算中继器部署与攻击路径。',
    };
    const count = conditionInputLayers(input, null, inputs?.[input.key]);
    const prob = count / 20;
    return [{
      name: '混沌的本质', input,
      component: () => count > 0 ? {
        id: 'aphris-relay-hit', name: '混沌的本质 · 中继器额外法伤', kind: 'additional', damageType: 'arts',
        base: { ref: 'finalAtk', scale: levelValue(level, APHRIS_RELAY_SCALES) },
        trigger: { type: 'onAttack' }, hits: 1, prob,
      } : [],
    }];
  }
  if (key === 'char_4138_narant:sk2') {
    const input = {
      type: 'number', key: 'char_4138_narant:skill:sk2:explicitCount',
      label: '折返再次命中当前目标次数',
      min: 0, max: 29, step: 1, default: 29, unit: '次',
      hint: '投射物折返时按当前等级倍率再次造成物理伤害；按有效再次命中当前目标的次数填 0–29，默认按及时回收上界 29 次，不推算回收耗时与额外目标。',
    };
    const count = conditionInputLayers(input, null, inputs?.[input.key]);
    return [{
      name: '恶魇', input,
      component: () => count > 0 ? {
        id: 'narant2-comeback', name: '恶魇 · 折返命中', kind: 'additional', damageType: 'physical',
        base: { ref: 'finalAtk', scale: levelValue(level, NARANT2_COMEBACK_SCALES) },
        trigger: { type: 'explicitCount', count },
      } : [],
    }];
  }
  if (key === 'char_4138_narant:sk3') {
    const extraInput = {
      type: 'number', key: 'char_4138_narant:skill:sk3:explicitCount',
      label: '每轮额外命中当前目标的投射物数',
      min: 0, max: 2, step: 1, default: 0, unit: '枚',
      hint: '每轮发射 3 枚投射物，已计入主击 1 枚；按其余实际命中当前目标的投射物数填 0–2，默认不计额外命中，不假设三枚同目标，每枚按当前等级攻击倍率独立扣防。',
    };
    const recoveryInput = {
      type: 'number', key: 'char_4138_narant:skill:sk3:recoveryHits',
      label: '回收伤害有效命中次数',
      min: 0, max: 19, step: 1, default: 19, unit: '次',
      hint: '投射物全部回收且当前目标在周围 8 格内时每轮一次回收物理伤害；按目标有效命中次数填 0–19，默认满 19 次，不推算回收路径与其他目标。',
    };
    const extra = conditionInputLayers(extraInput, null, inputs?.[extraInput.key]);
    const recovery = conditionInputLayers(recoveryInput, null, inputs?.[recoveryInput.key]);
    return [{
      name: '吞日', input: extraInput,
      component: () => extra > 0 ? {
        id: 'narant3-extra-projectile', name: '吞日 · 额外投射物', kind: 'additional', damageType: 'physical',
        base: { ref: 'finalAtk', scale: levelValue(level, NARANT3_PROJECTILE_SCALES) },
        trigger: { type: 'onAttack' }, hits: extra,
      } : [],
    }, {
      name: '吞日', input: recoveryInput,
      component: () => recovery > 0 ? {
        id: 'narant3-recovery', name: '吞日 · 回收范围伤害', kind: 'additional', damageType: 'physical',
        base: { ref: 'finalAtk', scale: levelValue(level, NARANT3_RECOVERY_SCALES) },
        trigger: { type: 'explicitCount', count: recovery },
      } : [],
    }];
  }
  return null;
}
const VEEN_BOUNCE_SCALES = [1.1, 1.1, 1.2, 1.3, 1.3, 1.3, 1.4, 1.5, 1.5, 1.65];
export function extraShotAssumptions(key, level, state, operator) {
  const inputs = state?.talentInputs;
  if (key === 'char_4226_veen:sk3') {
    const initialInput = {
      type: 'number', key: 'char_4226_veen:skill:sk3:initialHits',
      label: '单次初击有效命中次数',
      min: 0, max: 1, step: 1, default: 1, unit: '次',
      hint: '当前按单次攻击口径：初击按 100% 攻击力法术伤害计 1 次，填 0 不计；27 发弹药不推算攻击轮数，也不将能量消耗本身另计伤害。',
    };
    const bounceInput = {
      type: 'number', key: 'char_4226_veen:skill:sk3:extraBounces',
      label: '额外弹射有效命中次数',
      min: 0, max: 2, step: 1, default: 2, unit: '次',
      hint: '已计入主击 1 次弹射；转置能量共弹射 3 次，按其余实际命中当前目标的弹射次数填 0–2，默认 2 次满额，不将能量消耗本身另计伤害。',
    };
    const initial = conditionInputLayers(initialInput, null, inputs?.[initialInput.key]);
    const bounce = conditionInputLayers(bounceInput, null, inputs?.[bounceInput.key]);
    return [{
      name: '“用赤铁铭记”', input: initialInput,
      component: () => initial > 0 ? {
        id: 'veen-initial-hit', name: '“用赤铁铭记” · 初击', kind: 'additional', damageType: 'arts',
        base: { ref: 'finalAtk', scale: 1 }, trigger: { type: 'explicitCount', count: initial },
      } : [],
    }, {
      name: '“用赤铁铭记”', input: bounceInput,
      component: () => bounce > 0 ? {
        id: 'veen-extra-bounce', name: '“用赤铁铭记” · 额外弹射', kind: 'additional', damageType: 'arts',
        base: { ref: 'finalAtk', scale: levelValue(level, VEEN_BOUNCE_SCALES) },
        trigger: { type: 'explicitCount', count: bounce },
      } : [],
    }];
  }
  if (key === 'char_2012_typhon:sk2') {
    const currentPackage = isCurrentPackage();
    const conservative = getConditionDefaultMode() === 'conservative';
    const heavyTarget = currentPackage
      && getModule(operator, state?.operator?.moduleId)?.type === 'SIE-X'
      && conditionInputOn(null, state?.talentInputs?.['char_2012_typhon:module:siex:heavyTarget']);
    const input = {
      type: 'number', key: 'char_2012_typhon:skill:sk2:explicitCount',
      label: '本单轮额外箭矢命中当前目标次数',
      min: 0, max: 1, step: 1, default: currentPackage && !conservative ? 1 : 0, unit: '支',
      hint: currentPackage
        ? conservative
          ? '每次攻击发射两支箭矢（优先不同目标）；已计入一支，当前包保守模式默认额外计 0 支（可改 1），按额外实际命中当前目标的箭矢数填 0–1，不计首次增伤。'
          : '每次攻击发射两支箭矢（优先不同目标）；已计入一支，当前包按单目标双箭同目标全中假设默认额外计 1 支（可改 0），按额外实际命中当前目标的箭矢数填 0–1，不计首次增伤。'
        : '每次攻击发射两支箭矢（优先不同目标）；已计入一支，旧版本包保持原默认 0 支，按额外实际命中当前目标的箭矢数填 0–1，不计首次增伤。',
    };
    const count = conditionInputLayers(input, null, inputs?.[input.key]);
    return [{
      name: '冰原秩序', input,
      component: () => count > 0 ? {
        id: 'typhon2-extra-arrow', name: '冰原秩序 · 额外箭矢', kind: 'additional', damageType: 'physical',
        base: { ref: 'finalAtk', scale: heavyTarget ? 1.15 : 1 }, trigger: { type: 'explicitCount', count },
      } : [],
    }];
  }
  return null;
}
