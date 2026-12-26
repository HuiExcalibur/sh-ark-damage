/**
 * 构建侧解析器：从 PRTS 技能描述（wikitext 清理后的文本）启发式提取本计算器认识的常见参数。
 * 只识别常见关键词；条件分支、概率、额外伤害、召唤物等特殊机制不会自动拆解。
 * 浏览器运行时不导入本文件；其输出由 src/tools/build-skill-fields.mjs 冻结为生成数据。
 */

import { EMPTY_SKILL_FIELDS } from '../../public/skill-fields.js';

const ARTS_SUB_PROFESSIONS = new Set(['术战者', '驭法铁卫', '本源近卫']);

function inferDamageType(operator, desc) {
  if (/真实伤害|伤害类型变为真实/.test(desc)) return 'true';
  if (/元素伤害/.test(desc)) return 'elemental';
  if (/法术伤害/.test(desc)) return 'arts';
  const profession = operator?.profession ?? '';
  if (profession === '术师' || profession === '辅助') return 'arts';
  if (ARTS_SUB_PROFESSIONS.has(operator?.subProfession)) return 'arts';
  return 'physical';
}

function uniqueNumbers(values) {
  return [...new Set(values.map((value) => Number(value.toFixed(6))))];
}

function collect(regex, text) {
  const output = [];
  const re = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
  let match;
  while ((match = re.exec(text)) !== null) {
    output.push(Number(match[1]));
    if (match.index === re.lastIndex) re.lastIndex += 1;
  }
  return output;
}

/**
 * @param {object} operator PRTS 干员数据
 * @param {object} skill PRTS 技能数据
 * @param {object} levelData 技能的某个等级（{ desc, duration, init, spCost, label, level }）
 * @returns {{fields: object, hints: string[]}}
 */
export function extractSkillFields(operator, skill, levelData) {
  const desc = String(levelData?.desc ?? '');
  const fields = { ...EMPTY_SKILL_FIELDS };
  const hints = [];

  // Only isolate a primary hit when the full PRTS description still matches.
  const key = `${operator?.id}:${skill?.name}`;
  let excluded;
  if (key === 'char_355_ethan:花式回旋' && /^普通攻击时对击中目标额外造成每秒\d+的法术伤害，持续\d+秒$/.test(desc)) {
    excluded = '未计入持续法术伤害';
  } else if (['char_391_rosmon:思维膨大', 'char_478_kirara:锚击'].includes(key) && /^下次攻击额外造成一次相当于攻击力[\d.]+%的法术伤害$/.test(desc)) {
    excluded = '未计入额外法术伤害';
  } else if (key === 'char_423_blemsh:先贤化身' && /^攻击力\+([\d.]+)%，防御力\+[\d.]+%，每次攻击额外造成相当于攻击力[\d.]+%的法术伤害，并恢复周围一名其他友方单位相当于攻击力[\d.]+%的生命$/.test(desc)) {
    fields.selfAtkPct = Number(desc.match(/^攻击力\+([\d.]+)/)[1]);
    excluded = '未计入额外法术伤害与治疗';
  } else if (key === 'char_4039_horn:暴风号令' && /^每次攻击造成[\d.]+%攻击力的物理溅射伤害 过载：每次攻击额外造成[\d.]+%攻击力的法术溅射伤害，主动关闭时发射剩余全部弹药并流失[\d.]+%生命值 技能拥有\d+枚弹药，可随时主动关闭$/.test(desc)) {
    fields.attackScale = Number(desc.match(/^每次攻击造成([\d.]+)/)[1]) / 100;
    excluded = '未计入过载法伤、剩余弹药齐射与其他目标';
  }
  if (excluded) return { fields: { ...fields, measure: 'hit' }, hints: [excluded], primaryOnly: true };

  fields.damageType = inferDamageType(operator, desc);

  // 攻击力 +X%（直接乘算）：条件里也可能出现，取第一个有数值的匹配并提示多值。
  const atkPctCandidates = uniqueNumbers(collect(/攻击力\s*[+＋]\s*(\d+(?:\.\d+)?)\s*%/, desc));
  if (atkPctCandidates.length > 1) {
    hints.push(`技能描述里有多个「攻击力+X%」数值（${atkPctCandidates.join(' / ')}%），已先填 ${atkPctCandidates[0]}%，请核对适用条件。`);
  }
  fields.selfAtkPct = atkPctCandidates[0] ?? 0;

  // 攻击速度 +N：同理会取第一个数值。
  const aspdCandidates = uniqueNumbers(collect(/攻击速度\s*[+＋]\s*(\d+(?:\.\d+)?)/, desc));
  if (aspdCandidates.length > 1) {
    hints.push(`技能描述里有多个「攻击速度+N」数值（${aspdCandidates.join(' / ')}），已先填 ${aspdCandidates[0]}，请核对。`);
  }
  fields.selfAspd = aspdCandidates[0] ?? 0;
  // These attack-speed values scale per stack and must not become the zero-stack default.
  if (['char_4226_veen:sk2', 'char_4082_qiubai:sk3'].includes(`${operator?.id}:${skill?.id}`)) fields.selfAspd = 0;

  // 攻击力倍率：优先「提升至 X%」，其次「相当于攻击力 X%」「攻击力 X% 的…」。
  const scaleCandidates = [];
  for (const m of desc.matchAll(/攻击力提升至\s*(\d+(?:\.\d+)?)\s*%/g)) scaleCandidates.push({ value: Number(m[1]) / 100, text: m[0] });
  for (const m of desc.matchAll(/相当于攻击力\s*(\d+(?:\.\d+)?)\s*%/g)) scaleCandidates.push({ value: Number(m[1]) / 100, text: m[0] });
  for (const m of desc.matchAll(/攻击力\s*(\d+(?:\.\d+)?)\s*%\s*的/g)) scaleCandidates.push({ value: Number(m[1]) / 100, text: m[0] });
  const scaleValues = uniqueNumbers(scaleCandidates.map((item) => item.value));
  if (scaleCandidates.length > 0) {
    fields.attackScale = scaleCandidates[0].value;
    if (scaleValues.length > 1) {
      hints.push(`技能描述检测到多个攻击力倍率候选（×${scaleValues.join(' / ×')}），已先填第一个 ×${scaleValues[0]}，请核对是否为单目标主伤害。`);
    }
  }

  // 连射 / 连发段数。
  const hitMatch = desc.match(/(\d+)\s*(?:连射|连发)/);
  if (hitMatch) fields.hitsPerAttack = Math.max(1, Math.trunc(Number(hitMatch[1])));

  // 攻击间隔变化：PRTS 描述会用括号写具体数值，如「攻击间隔一定程度缩短(-0.22)」。
  const intervalMatch = desc.match(/攻击间隔[^()（）]{0,30}?[（(]\s*([+-]?\d+(?:\.\d+)?)\s*[)）]/);
  if (intervalMatch) {
    fields.intervalAdd = Number(intervalMatch[1]);
  } else if (/攻击间隔/.test(desc)) {
    hints.push('描述提到攻击间隔变化，但没有括号中的具体数值（或为百分比形式）；请手动填写「攻击间隔变化」，否则按 0 处理。');
  }

  // 窗口与口径：有持续秒数 → 技能窗口；否则看是否无限/被动，再否则按单次命中。
  const duration = Number(levelData?.duration);
  if (Number.isFinite(duration) && duration > 0) {
    fields.measure = 'window';
    fields.windowDuration = duration;
  } else if (/持续时间无限/.test(desc)) {
    fields.measure = 'window';
    fields.windowDuration = 30;
    hints.push('技能持续时间为无限；默认取 30 秒观察窗口，可在下方修改。');
  } else if (/被动/.test(`${skill?.trigger ?? ''}${skill?.spType ?? ''}`)) {
    fields.measure = 'window';
    fields.windowDuration = 15;
    hints.push('被动技能的持续时间不固定；默认取 15 秒观察窗口，可在下方修改。');
  } else {
    fields.measure = 'hit';
    fields.windowDuration = 1;
  }
  fields.firstHit = 'after';

  return { fields, hints };
}
