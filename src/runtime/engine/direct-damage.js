import { DAMAGE_TYPES, DAMAGE_TYPE_LABELS } from './effect-schema.js';
import { fmt } from './format.js';
import { settleDrones } from './drones.js';
import { inheritedByAdditionalDamage, inheritedBySkillSegment } from './inheritance.js';
import { countRoundsBefore } from './timing.js';
import {
  MAX_CAST_ROUNDS,
  MAX_COMPONENT_TEXT_LENGTH,
  MAX_DIRECT_DAMAGE_COMPONENTS,
  MAX_EXPLICIT_TRIGGER_COUNT,
  MAX_HITS_PER_SEGMENT,
  MAX_SKILL_SEGMENT_NAME_LENGTH,
  MAX_SKILL_SEGMENTS,
} from './consts/limits.js';

const triggers = { onAttack: '每轮攻击', onHit: '每次主命中', onDamage: '每次正主伤', explicitCount: '独立触发' };
const allowed = new Set(['id', 'name', 'source', 'enabled', 'kind', 'damageType', 'base', 'trigger', 'hits', 'duration', 'prob', 'effects']);
const positive = x => Number.isFinite(x) && x > 0;
export { MAX_COMPONENT_TEXT_LENGTH, MAX_HITS_PER_SEGMENT };

function valid(c, internal) {
  if (!c || Object.keys(c).some(k => !allowed.has(k))) return false;
  if (Object.hasOwn(c, 'effects')) {
    if (!internal || c.damageType !== 'physical' || !Array.isArray(c.effects) || c.effects.length !== 1) return false;
    const [local] = c.effects;
    if (local?.type !== 'defPen' || local.mode !== 'flat' || !positive(local.value) ||
        typeof local.source !== 'string' || !local.source.trim() || local.source.length > MAX_COMPONENT_TEXT_LENGTH ||
        Object.keys(local).some(key => !['type', 'mode', 'value', 'source'].includes(key))) return false;
  }
  const { base, trigger, hits = 1 } = c;
  return typeof c.id === 'string' && c.id.trim() && c.id.length <= MAX_COMPONENT_TEXT_LENGTH &&
    typeof c.name === 'string' && c.name.trim() && c.name.length <= MAX_COMPONENT_TEXT_LENGTH &&
    (c.source === undefined || (typeof c.source === 'string' && c.source.length <= MAX_COMPONENT_TEXT_LENGTH)) &&
    (c.enabled === undefined || typeof c.enabled === 'boolean') &&
    (c.kind === undefined || c.kind === 'additional') && DAMAGE_TYPES.includes(c.damageType) &&
    Number.isInteger(hits) && hits > 0 && hits <= MAX_HITS_PER_SEGMENT &&
    (c.prob === undefined || (Number.isFinite(c.prob) && c.prob >= 0 && c.prob <= 1 && trigger?.type !== 'explicitCount')) &&
    (c.duration === undefined || positive(c.duration)) &&
    typeof trigger?.type === 'string' && Object.hasOwn(triggers, trigger.type) &&
    (trigger.type === 'explicitCount'
      ? Number.isSafeInteger(trigger.count) && trigger.count >= 0 && trigger.count <= MAX_EXPLICIT_TRIGGER_COUNT && Object.keys(trigger).length === 2 && c.duration === undefined
      : Object.keys(trigger).length === 1) &&
    ((positive(base?.value) && Object.keys(base).length === 1) ||
      (['finalAtk', 'defAfterReduce'].includes(base?.ref) && positive(base.scale) && Object.keys(base).length === 2));
}

export function validateDirectDamage(input, { internal = false } = {}) {
  if (!Array.isArray(input) || input.length > MAX_DIRECT_DAMAGE_COMPONENTS) throw new RangeError(`直接附伤必须是至多 ${MAX_DIRECT_DAMAGE_COMPONENTS} 项的数组`);
  const ids = new Set(['primary']);
  const defs = [];
  for (const c of input) {
    if (c?.enabled === false) continue;
    if (!valid(c, internal) || ids.has(c.id)) throw new TypeError('直接附伤的标识、数值或触发规则无效，或包含未支持的机制：' + (c?.id ?? '未知'));
    ids.add(c.id);
    defs.push(c);
  }
  return defs;
}

export function settleIndependentDamage(plan, settle) {
  const defs = validateDirectDamage(plan.damageComponents ?? [], { internal: true });
  const [tick] = defs;
  if (defs.length !== 1 || tick.trigger.type !== 'explicitCount' || tick.base.value == null
      || plan.facts.progression || plan.skillSegments?.length) {
    throw new TypeError('无主击结算仅支持一个固定基数的独立次数伤害段');
  }
  const result = settle({
    ...plan,
    facts: { ...plan.facts, measure: 'hit', damageType: tick.damageType, componentId: tick.id, hitsPerAttack: 1 },
    base: tick.base, source: tick.name,
    effects: [...plan.effects.filter(inheritedByAdditionalDamage), ...(tick.effects ?? [])],
  });
  const count = tick.trigger.count * (tick.hits ?? 1);
  const total = result.finalDamage * count;
  if (!Number.isFinite(total)) throw new RangeError('独立伤害超出可计算范围');
  result.damageComponents = defs;
  result.facts.hitsPerAttack = 0;
  Object.assign(result, {
    independentOnly: true, hitsPerAttack: 0, hitCount: 0, attackRounds: 0, roundDamage: 0, hitDamage: 0,
    scenarioDamage: total, components: [{
      id: tick.id, name: tick.name, damageType: tick.damageType, trigger: tick.trigger.type,
      count, hits: tick.hits ?? 1, triggerCount: tick.trigger.count, damage: result.finalDamage, total, perRound: 0, basicDamage: tick.base.value,
      mitigatedDamage: result.mitigatedDamage, fragileFactor: result.fragileFactor,
    }],
  });
  if (result.detailed) result.steps.push({ id: 'independent-summary', stage: '汇总', title: tick.name, tone: 'result',
    symbolic: '单跳伤害 × 有效跳数', expression: `${fmt(result.finalDamage)} × ${count}`,
    value: total, valueText: fmt(total), unit: '本次伤害' });
  return result;
}

// A direct component may only observe the primary event. Its damage never enters the trigger set.
export function withDirectDamage(result, plan, settle) {
  const defs = validateDirectDamage(plan.damageComponents ?? [], { internal: true });
  const segments = plan.skillSegments ?? [];
  if (!Array.isArray(segments) || segments.length > MAX_SKILL_SEGMENTS || segments.some(s => !DAMAGE_TYPES.includes(s?.damageType) || !positive(s.scale) ||
      !Number.isInteger(s.hits ?? 1) || (s.hits ?? 1) < 1 || (s.hits ?? 1) > MAX_HITS_PER_SEGMENT ||
      (Object.hasOwn(s,'attackPct') && (!Number.isFinite(s.attackPct) || s.attackPct < 0)) ||
      (Object.hasOwn(s,'name') && (typeof s.name !== 'string' || !s.name.trim() || s.name.length > MAX_SKILL_SEGMENT_NAME_LENGTH)) ||
      Object.keys(s).some(k => !['damageType','scale','hits','attackPct','name'].includes(k)))) {
    throw new TypeError('技能独立段参数无效');
  }
  const m = result;
  const cast = result.facts.castRounds;
  if (cast !== undefined) {
    if (!m.singleCast || m.measure !== 'hit' || !Number.isFinite(cast) || cast <= 0 || cast > MAX_CAST_ROUNDS) throw new RangeError('有限释放轮数无效');
    m.castRounds=cast;
  }
  if (!defs.length && !segments.length && !cast && !result.facts.drones) {
    if (result.detailed && m.singleCast && m.measure === 'hit') result.steps.push({ id: 'round-summary', stage: '汇总', tone: 'result',
      title: '一次释放合计', symbolic: '单段伤害 × 命中次数', expression: `${fmt(m.finalDamage)} × ${m.hitsPerAttack}`,
      value: m.roundDamage, valueText: fmt(m.roundDamage), unit: '一次释放' });
    return result;
  }
  const windowed = m.measure === 'window';
  const rounds = windowed ? m.attackRounds : cast ?? 1;
  const offset = m.firstHit === 'immediate' ? 0 : 1;
  const primaryRound = m.finalDamage * m.hitsPerAttack;
  const rows = [{ id: 'primary', name: '主伤害', damageType: m.damageType, trigger: 'onHit',
    damage: m.finalDamage, count: rounds * m.hitsPerAttack, total: primaryRound * rounds, perRound: primaryRound, activeRounds: rounds }];
  const shared = result.effects.filter(inheritedByAdditionalDamage);
  const primaryCount = plan.facts.primaryTrigger?.count;
  if (primaryCount != null) {
    Object.assign(rows[0], { trigger: 'explicitCount', count: primaryCount, total: m.finalDamage * primaryCount, perRound: 0 });
  }
  const steps = [];
  if(result.facts.drones) {
    if(defs.some(d=>d.id==='drone')) throw new TypeError('附伤与浮游单元标识重复');
    const droneTrace=settleDrones(result,plan,settle,rounds);
    if (droneTrace) steps.push(droneTrace);
  }
  if (cast) {
    rows[0].kind='skill';
    rows[0].name='弹药主击';
    if (result.detailed) steps.push({id:'cast-rounds',stage:'弹药',title:'全部主击',symbolic:'基础弹药轮数 × 每轮主击段数 × 单段伤害',
      expression:`${cast} × ${m.hitsPerAttack} × ${fmt(m.finalDamage)}`,value:rows[0].total,valueText:fmt(rows[0].total)});
  }
  if (segments.length) {
    if (windowed && result.facts.windowSkillSegments !== true) throw new TypeError('当前独立技能段仅支持一次释放');
    if (!cast) rows[0].name = result.facts.primaryName ?? (m.hitsPerAttack > 1 ? `技能前 ${m.hitsPerAttack} 段` : '技能第 1 段');
    if (result.detailed && windowed) steps.push({id:'primary-window',stage:'主击',title:'窗口主击合计',symbolic:'主击单段 × 主击次数',
      expression:`${fmt(m.finalDamage)} × ${rows[0].count}`,value:rows[0].total,valueText:fmt(rows[0].total)});
    let completed = m.hitsPerAttack;
    if (result.detailed && completed > 1) steps.push({id:'primary-group',stage:'首组',title:'首组合计',symbolic:'单段伤害 × 命中次数',
      expression:`${fmt(m.finalDamage)} × ${completed}`,value:primaryRound,valueText:fmt(primaryRound)});
    rows[0].kind = 'skill';
    const sharedSkill = result.effects.filter(inheritedBySkillSegment);
    for (const [i, segment] of segments.entries()) {
      const id = `skill-${i+2}`;
      if (defs.some(c => c.id === id)) throw new TypeError('附伤与技能段标识重复');
      const { damageType, scale, hits = 1 } = segment;
      const name = segment.name ?? (cast ? `每轮独立段 ${i+1}` : `技能第 ${completed+1}${hits>1 ? `–${completed+hits}` : ''} 段`);
      completed += hits;
      const local = [];
      if (segment.attackPct != null) {
        local.push({ type: 'attack', mode: 'directPct', value: segment.attackPct, source: name });
      }
      const child = settle({ facts: { ...result.facts, measure:'hit', damageType, hitsPerAttack: 1, componentId: id },
        effects: [...sharedSkill, ...local, { type: 'attackScale', mode: 'mult', value: scale, source: name }], hooks: plan.hooks });
      const v = child;
      const count = hits * rounds;
      const total = v.finalDamage * count;
      const stages = segment.attackPct == null ? child.segmentStages
        : { attackPower: child.shared.attackPower, ...child.segmentStages };
      rows.push({ id, name, stages, hits, triggerCount: rounds, kind: 'skill', damageType, trigger: cast||windowed?'onAttack':'onCast', count, damage: v.finalDamage,
        total, perRound: v.finalDamage*hits, activeRounds: rounds, basicDamage: v.basicDamage, mitigatedDamage: v.mitigatedDamage,
        fragileFactor: v.fragileFactor, isMinimum: v.isMinimum, damageBeforeHooks: v.damageBeforeHooks });
      result.warnings.push(...child.warnings);
      if (result.detailed && count > 1) steps.push({ id, stage: name, title: '同倍率段合计', symbolic: '单段伤害 × 次数',
        expression: `${fmt(v.finalDamage)} × ${count}`, value: total, valueText: fmt(total) });
    }
    result.skillSegments = segments;
  }
  if (segments.length || cast) {
    m.skillDamage = rows.reduce((sum, r) => sum + r.total, 0);
    m.skillHits = rows.reduce((sum, r) => sum + r.count, 0);
  }
  let hitDamage = m.finalDamage;
  for (const c of defs) {
    const defenseBased = c.base.ref === 'defAfterReduce';
    const child = settle({
      facts: { ...result.facts, damageType: c.damageType, measure: 'hit', hitsPerAttack: 1, componentId: c.id },
      base: c.base, source: c.name, effects: [...shared, ...(c.effects ?? [])],
      hooks: plan.hooks,
    });
    const v = child;
    const proc = v.proc;
    const basis = v.basicDamage;
    const trigger = c.trigger.type;
    const perTrigger = c.hits ?? 1;
    const rate = trigger==='onDamage' ? m.proc?.positiveRate ?? Number(m.finalDamage>0) : 1;
    const repeats = trigger === 'onAttack' ? 1 : rate*m.hitsPerAttack;
    const limit = (windowed || cast) && c.duration !== undefined
      ? countRoundsBefore(c.duration, { fps: m.fps, frames: m.frames, offset })
      : rounds;
    if (cast && c.duration !== undefined) result.warnings.push('限时附伤按首击设置和连续攻击间隔截断，未模拟索敌停顿。');
    const activeRounds = Math.min(rounds, limit);
    const explicit = trigger === 'explicitCount';
    const prob = c.prob ?? 1;
    const triggerCount = explicit ? c.trigger.count : activeRounds * repeats;
    const count = triggerCount * perTrigger * prob;
    const damage = v.finalDamage;
    const perRound = !explicit && activeRounds ? damage * repeats * perTrigger * prob : 0;
    const total = damage * count;
    if (!Number.isFinite(total)) throw new RangeError('附伤结果超出可计算范围');
    if (!explicit && trigger !== 'onAttack' && repeats && activeRounds) hitDamage += damage * perTrigger * rate * prob;
    rows.push({ id: c.id, name: c.name, stages: child.segmentStages, base: c.base, hits: perTrigger, triggerCount, damageType: c.damageType, trigger, damage, count, perRound, activeRounds, total,
      ...(c.prob !== undefined ? { prob } : {}),
      basicDamage: basis, mitigatedDamage: v.mitigatedDamage, isMinimum: v.isMinimum, fragileFactor: v.fragileFactor, damageBeforeHooks: v.damageBeforeHooks });
    result.warnings.push(...child.warnings);
    if (!result.detailed) continue;
    const baseText = defenseBased ? `减防后防御 ${fmt(v.defAfterReduce)} × ${fmt(c.base.scale * 100)}%`
      : c.base.value != null ? `固定 ${fmt(basis)}` : `${fmt(v.finalAtk)} × ${fmt(c.base.scale * 100)}%`;
    const branchText = item => `基本 ${fmt(item.basic)} → 扣防 ${fmt(item.afterDefense)}${item.minimum ? '（保底）' : ''} → 模式前 ${fmt(item.beforeHooks)} → 限伤后 ${fmt(item.damage)}`;
    const expression = proc
      ? [`未触发：${branchText(proc.normal)}`, `触发：${branchText(proc.active)}`,
        `${fmt(proc.normal.damage)} × ${fmt((1 - proc.chance) * 100)}% + ${fmt(proc.active.damage)} × ${fmt(proc.chance * 100)}% = ${fmt(damage)}（期望单段） × ${fmt(count)} 段 = ${fmt(total)}`].join('\n')
      : `${baseText} → 抗性后 ${fmt(v.mitigatedDamage)}${v.isMinimum ? '（保底）' : ''} × 伤害倍率 ${fmt(v.damageScale,4)} × 增伤组乘积 ${fmt(v.damageIncreaseFactor,4)} × 脆弱 ${fmt(v.fragileFactor,4)} × 逐来源减伤乘积 ${fmt(v.damageReductionFactor,4)}${damage !== v.damageBeforeHooks ? ` → 模式处理前 ${fmt(v.damageBeforeHooks)}` : ''} → 单段 ${fmt(damage)} × ${count} 段`;
    steps.push({ id: `extra-${c.id}`, stage: '直接附伤', title: `${c.name} · ${DAMAGE_TYPE_LABELS[c.damageType]}`,
      symbolic: proc
        ? `${triggers[trigger]} × ${perTrigger} 段${c.prob !== undefined ? ` × ${Number((prob * 100).toFixed(4))}% 触发概率（按期望）` : ''}${c.duration ? ` · 起始 ${c.duration} 秒内` : ''}，不连锁触发；${proc.name}：未触发/触发分别扣防、保底与限伤后按概率取期望`
        : `${triggers[trigger]} × ${perTrigger} 段${c.prob !== undefined ? ` × ${Number((prob * 100).toFixed(4))}% 触发概率（按期望）` : ''}${c.duration ? ` · 起始 ${c.duration} 秒内` : ''}，不连锁触发`,
      expression,
      value: total, valueText: fmt(total), unit: windowed ? '窗口附伤' : cast || explicit ? '本次附伤' : '每轮附伤' });
  }
  result.damageComponents = defs;
  result.warnings = [...new Set(result.warnings)];
  m.components = rows;
  m.hitDamage = hitDamage;
  m.roundDamage = rows.reduce((sum, r) => sum + r.perRound, 0);
  const combined = rows.reduce((sum, r) => sum + r.total, 0);
  if (!Number.isFinite(combined)) throw new RangeError('合计伤害超出可计算范围');
  const explicit = defs.some(item => item.trigger.type === 'explicitCount');
  if (explicit && !windowed && !m.singleCast) m.scenarioDamage = combined;
  if (cast || (explicit && m.singleCast)) m.castDamage=combined;
  if (windowed) {
    m.totalDamage = combined;
    m.dps = combined / m.windowDuration;
    const timeline = result.timeline;
    timeline.roundDamage = rows.every(r => r.activeRounds === rounds) ? m.roundDamage : null;
    timeline.totals = timeline.times.map(t => {
      const completed = Math.round(t * m.fps / m.frames) + 1 - offset;
      return rows.reduce((sum,r) => sum + Math.min(completed,r.activeRounds)*r.perRound, 0);
    });
  }
  if (explicit && windowed) result.timeline = null;
  if (!result.detailed) return result;
  result.steps = result.steps.filter(step => step.id !== 'window-summary');
  result.steps.push(...steps, { id: windowed ? 'window-summary' : 'round-summary', stage: '汇总', tone: 'result',
    title: windowed ? '窗口总伤害 & DPS' : m.singleCast || segments.length ? '一次释放合计' : explicit ? '本次合计' : '每轮合计', symbolic: segments.length ? '各独立技能段合计 + 直接附伤合计' : '主伤害合计 + 各项直接附伤合计',
    expression: `${rows.map(r => fmt(r.total)).join(' + ')} = ${fmt(combined)}` + (windowed ? `\n${fmt(combined)} ÷ ${fmt(m.windowDuration)} 秒 = ${fmt(m.dps)} DPS` : ''),
    value: combined, valueText: fmt(combined), unit: windowed ? '总伤害' : m.singleCast ? '一次释放' : explicit ? '本次伤害' : '每轮伤害' });
  return result;
}
