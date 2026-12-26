/**
 * 技能专属策略注册表；条目与注册表均冻结，按 `${operatorId}:${skillId}` 查询。
 */
import { conditionInputLayers, conditionInputOn } from './condition-inputs.js';
import {
  OXI_S3_BURNING_BURST, SAKIKO_S2_FEVER, SAKIKO_S2_ORGAN, SAKIKO_S3_PIANO_HITS,
  huangCutCount, ireneBombCount, qiubaiProgression, sakikoS2Aspd,
} from './skill-assumptions.js';
import { progressionRule } from './rules/skill-progression.js';

const SKILL_OVERRIDES = Object.freeze({
  'char_426_billro:sk2': Object.freeze({
    kind: 'steady',
    module({ rule, push, assumptions }) {
      if (assumptions.some(item => item.input.key.endsWith(':charged'))) {
        push('attack', 'directPct', rule.data.atk / 100, { source: '沙缚镣锁 · 蓄力加攻' });
      }
    },
    apply({ fields }) {
      fields.selfAtkPct = 0;
    },
  }),
  'char_1014_nearl2:sk3': Object.freeze({
    kind: 'steady',
    apply({ fields, state }) {
      fields.damageType = conditionInputOn(null, state?.talentInputs?.['char_1014_nearl2:skill:sk3:blockedBySelf']) ? 'true' : 'physical';
    },
  }),
  'char_4182_oblvns:sk2': Object.freeze({
    kind: 'primary',
    apply({ fields, state, level, data }) {
      const organ = conditionInputOn(SAKIKO_S2_ORGAN, state?.talentInputs?.[SAKIKO_S2_ORGAN.key]);
      const fever = conditionInputOn(SAKIKO_S2_FEVER, state?.talentInputs?.[SAKIKO_S2_FEVER.key]);
      fields.damageType = organ ? 'arts' : 'physical';
      fields.selfAtkPct = organ ? 0 : data.atk;
      fields.selfAspd = organ ? sakikoS2Aspd(level.level) : 0;
      fields.hitsPerAttack = fever ? 2 : 1;
    },
  }),
  'char_4182_oblvns:sk3': Object.freeze({
    kind: 'steady',
    apply({ fields, state }) {
      const pianoHits = conditionInputLayers(SAKIKO_S3_PIANO_HITS, null, state?.talentInputs?.[SAKIKO_S3_PIANO_HITS.key]);
      fields.hitsPerAttack = pianoHits > 0 ? pianoHits : 1;
      if (!(pianoHits > 0)) fields.attackScale = 0;
    },
  }),
  'char_4247_oxi:sk3': Object.freeze({
    kind: 'primary',
    apply({ fields, state, data }) {
      const composition = data.composition;
      if (composition) {
        fields.damageType = conditionInputOn(OXI_S3_BURNING_BURST, state?.talentInputs?.[OXI_S3_BURNING_BURST.key])
          ? 'elemental' : 'arts';
      }
    },
  }),
  'char_479_sleach:sk3': Object.freeze({
    kind: 'primary',
    module({ rule, out, push, assumptions }) {
      out.singleCastOnHit = true;
      if (assumptions.some(item => item.input.key.endsWith(':inFlagRange'))) {
        push('fragile', 'namedMax', rule.data.fragile,
          { scope: 'all', effectKey: '脆弱', source: '光辉旗帜 · 落旗前脆弱' });
      }
    },
  }),
  'char_017_huang:sk3': Object.freeze({
    kind: 'primary',
    module({ rule, out, state }) {
      if (rule.data.segments) {
        out.primaryName = '末段爆炸';
        out.segmentCount = huangCutCount(state);
        out.singleCastOnHit = true;
      }
    },
  }),
  'char_4009_irene:sk3': Object.freeze({
    kind: 'primary',
    module({ rule, out, state, levelData }) {
      if (rule.data.segments) out.segmentCount = ireneBombCount(state, levelData.level);
    },
  }),
});

export function resolveProgression(operatorId, skillId, level) {
  const progression = progressionRule(operatorId, skillId);
  if (!progression) return null;
  switch (progression.kind) {
    case 'stack':
      return qiubaiProgression(level);
    case 'cycle':
      return { type: 'cycle', hits: [...progression.hits] };
    default:
      throw new Error(`未知技能推进类型：${String(progression.kind)}（${operatorId}:${skillId}）`);
  }
}

export function skillOverride(operatorId, skillId, kind) {
  if (typeof operatorId !== 'string' || typeof skillId !== 'string' || typeof kind !== 'string') return null;
  const key = `${operatorId}:${skillId}`;
  if (!Object.hasOwn(SKILL_OVERRIDES, key)) return null;
  const override = SKILL_OVERRIDES[key];
  return override.kind === kind ? override : null;
}
