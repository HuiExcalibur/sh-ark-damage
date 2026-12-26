import { conditionInputLayers } from './condition-inputs.js';
import { FRAME_EPSILON, normalizeWindowDuration } from '../engine/timing.js';
import { number, percent } from './assumption-helpers.js';

// 塔露拉 S3 波数组合：固定 30 帧/秒，不受攻速和 fps 设置影响。
const OXI_S3_PREFIX = 'char_4247_oxi:skill:sk3:';
const OXI_S3_FPS = 30;
/** 塔露拉 S3 每波同波追加次数上限：技能假设与波次结算共用。 */
export const OXI_S3_REPEAT_PER_WAVE = Object.freeze({ normal: 4, overload: 12 });
export const OXI_S3_BURNING_BURST = {
  key: OXI_S3_PREFIX + 'burningBurst',
  label: '目标处于灼燃爆发（整窗按元素伤害）',
  default: false,
  hint: '默认关闭按法术伤害结算；开启后本窗口普通与过载阶段每波首次主击及同波追加命中全按元素伤害结算。单击查看仍可用，关闭时按普通阶段的法术伤害。不推算灼燃损伤积累与爆发时点。',
};
function oxiS3WaveBound(seconds, intervalFrames) {
  if (!(seconds > 0) || !(intervalFrames > 0)) return 0;
  return Math.ceil(seconds * OXI_S3_FPS / intervalFrames - FRAME_EPSILON);
}
function oxiS3WaveDefault(seconds, intervalFrames, firstHit) {
  const bound = oxiS3WaveBound(seconds, intervalFrames);
  return firstHit === 'immediate' ? bound : Math.max(0, bound - 1);
}
export function oxiS3WaveControls(composition, state) {
  const duration = Number.isFinite(composition?.duration) && composition.duration > 0 ? composition.duration : 0;
  const rawWindow = state?.skill?.windowDuration;
  const numericWindow = rawWindow === null || rawWindow === undefined || rawWindow === '' ? NaN : Number(rawWindow);
  const requested = Number.isFinite(numericWindow) ? numericWindow : duration;
  const windowDuration = normalizeWindowDuration(requested);
  const effectiveDuration = Math.min(windowDuration, duration);
  const splitRatio = composition?.splitRatio === 0.5 ? 0.5 : Number(composition?.splitRatio) || 0.5;
  const splitPoint = duration * splitRatio;
  const normalDuration = Math.min(effectiveDuration, splitPoint);
  const overloadDuration = Math.max(0, effectiveDuration - splitPoint);
  const firstHit = state?.skill?.firstHit === 'immediate' ? 'immediate' : 'after';
  const [normalPart, overloadPart] = Array.isArray(composition?.parts) ? composition.parts : [];
  const normalFrames = Number(normalPart?.intervalFrames);
  const overloadFrames = Number(overloadPart?.intervalFrames);
  const repeatScale = Number.isFinite(composition?.repeatScale) && composition.repeatScale > 0
    ? composition.repeatScale : 0.15;
  const normalMax = oxiS3WaveBound(normalDuration, normalFrames);
  const overloadMax = oxiS3WaveBound(overloadDuration, overloadFrames);
  const normalAfter = oxiS3WaveDefault(normalDuration, normalFrames, 'after');
  const normalImmediate = oxiS3WaveDefault(normalDuration, normalFrames, 'immediate');
  const overloadAfter = oxiS3WaveDefault(overloadDuration, overloadFrames, 'after');
  const overloadImmediate = oxiS3WaveDefault(overloadDuration, overloadFrames, 'immediate');
  const normalDefault = firstHit === 'immediate' ? normalImmediate : normalAfter;
  const overloadDefault = firstHit === 'immediate' ? overloadImmediate : overloadAfter;
  const normalWavesInput = {
    type: 'number', key: OXI_S3_PREFIX + 'normalWaves', label: '普通阶段有效波数',
    min: 0, max: normalMax, default: normalDefault, step: 1, unit: '波',
    hint: `普通阶段有效 ${number(normalDuration)} 秒，簇火间隔 ${normalFrames} 帧（固定 30 帧/秒，不受攻速与帧率设置影响），首波一个周期后且严格早于阶段结束：首波一周期后 ${normalAfter} 波，立即首击从段起点起算 ${normalImmediate} 波；当前按${firstHit === 'immediate' ? '立即首击' : '首波一周期后'}默认 ${normalDefault} 波。可按实际填写 0–${normalMax}，半程后过载阶段重新起算。`,
  };
  const overloadWavesInput = {
    type: 'number', key: OXI_S3_PREFIX + 'overloadWaves', label: '过载阶段有效波数',
    min: 0, max: overloadMax, default: overloadDefault, step: 1, unit: '波',
    hint: `过载阶段有效 ${number(overloadDuration)} 秒，半程切换后自段起点重新起算，簇火间隔 ${overloadFrames} 帧（固定 30 帧/秒，不受攻速与帧率设置影响），首波一个周期后且严格早于阶段结束：首波一周期后 ${overloadAfter} 波，立即首击 ${overloadImmediate} 波；当前按${firstHit === 'immediate' ? '立即首击' : '首波一周期后'}默认 ${overloadDefault} 波。可按实际填写 0–${overloadMax}。`,
  };
  const normalWaves = conditionInputLayers(normalWavesInput, null, state?.talentInputs?.[normalWavesInput.key]);
  const overloadWaves = conditionInputLayers(overloadWavesInput, null, state?.talentInputs?.[overloadWavesInput.key]);
  const normalExtraMax = normalWaves * OXI_S3_REPEAT_PER_WAVE.normal;
  const overloadExtraMax = overloadWaves * OXI_S3_REPEAT_PER_WAVE.overload;
  const normalExtraInput = {
    type: 'number', key: OXI_S3_PREFIX + 'normalExtra', label: '普通阶段同波追加总次数',
    min: 0, max: normalExtraMax, default: 0, step: 1, unit: '次',
    hint: `每波首次主击已计入；同波重复命中每次按技能攻击倍率 ×${number(repeatScale)}（${percent(repeatScale)}）各自结算。按普通阶段各波追加命中合计填写 0–${normalExtraMax}（当前 ${normalWaves} 波 × ${OXI_S3_REPEAT_PER_WAVE.normal}），默认 0。`,
  };
  const overloadExtraInput = {
    type: 'number', key: OXI_S3_PREFIX + 'overloadExtra', label: '过载阶段同波追加总次数',
    min: 0, max: overloadExtraMax, default: 0, step: 1, unit: '次',
    hint: `每波首次主击已计入；同波重复命中每次按技能攻击倍率 ×${number(repeatScale)}（${percent(repeatScale)}）各自结算。按过载阶段各波追加命中合计填写 0–${overloadExtraMax}（当前 ${overloadWaves} 波 × ${OXI_S3_REPEAT_PER_WAVE.overload}），默认 0。`,
  };
  const normalExtra = conditionInputLayers(normalExtraInput, null, state?.talentInputs?.[normalExtraInput.key]);
  const overloadExtra = conditionInputLayers(overloadExtraInput, null, state?.talentInputs?.[overloadExtraInput.key]);
  return {
    inputs: [normalWavesInput, overloadWavesInput, normalExtraInput, overloadExtraInput],
    counts: { normal: normalWaves, overload: overloadWaves, normalExtra, overloadExtra },
  };
}
/** 波数组合窗口（塔露拉 S3）的有效次数；rule 为 skillRule 结果，避免与 skills.js 循环导入。 */
export function overloadWaveCounts(rule, state) {
  const composition = rule?.data?.composition;
  if (composition?.timing !== 'waves') return null;
  return oxiS3WaveControls(composition, state).counts;
}
