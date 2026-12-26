import { BUFF_TEMPLATES, BUFF_TYPES, BUFF_TYPE_ORDER } from '../state/buff-types.js';
import {
  getOperatorById, getSkill, getSkillLevel, computeOperatorPanel,
} from '../data/prts-dataset.js';
import { resolveSkillFields, skillRule } from '../mechanics/skills.js';
import { resolveIntrinsics } from '../mechanics/passives.js';
import { activeSkillAssumptions } from '../mechanics/skill-assumptions.js';
import { SCOPE_LABELS } from '../engine/effect-schema.js';
import { icon } from './icons.js';
import { esc } from './html.js';
import { numberField, switchField, cardHead, unit, renderOverrideActive } from './control-fields.js';

const TARGET_PRESETS = [
  { label: '0 / 0 木桩', def: 0, res: 0 },
  { label: '500 防 · 20 抗', def: 500, res: 20 },
  { label: '800 防 · 30 抗', def: 800, res: 30 },
  { label: '2000 防 · 50 抗', def: 2000, res: 50 },
  { label: '4000 防 · 90 抗', def: 4000, res: 90 },
];

export const ENEMY_EXTRA_KEYS = [
  'elementalResistance', 'elementDirectResistance', 'defFlatReduce', 'defPctReduce', 'resFlatReduce', 'resPctReduce',
  'defFlatPen', 'defPctPen', 'resFlatPen', 'resPctPen', 'damageReduction',
];

// ---------------------------------------------------------------------------
// 03 攻击力收益 & 倍率乘区
// ---------------------------------------------------------------------------

const buffGroups = new Map();
for (const type of BUFF_TYPE_ORDER) {
  const group = BUFF_TYPES[type].group ?? '外部增益';
  if (!buffGroups.has(group)) buffGroups.set(group, []);
  buffGroups.get(group).push(type);
}

function renderBuffRow(row, index) {
  const def = BUFF_TYPES[row.type] ?? BUFF_TYPES.atkPct;
  const groupKey = row.groupKey ?? def.defaultGroupKey ?? 'common';
  const knownGroups = def.groupOptions ?? [];
  const groupOptions = knownGroups.some((item) => item.key === groupKey)
    ? knownGroups
    : [...knownGroups, { key: groupKey, label: `自定义组：${groupKey}`, hint: '来自外部配置或旧版本配置。' }];
  const groupField = def.grouped
    ? `<span class="select-shell"><select data-bind="offense.effects.${index}.groupKey" aria-label="增伤来源组" title="${esc(def.help ?? '')}">
        ${groupOptions.map((item) => `<option value="${esc(item.key)}" ${item.key === groupKey ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}
      </select></span>`
    : '';
  return `<div class="effect-row buff-row${def.grouped ? ' has-group' : ''}" data-effect-id="${esc(row.id)}">
    <input class="input row-label" type="text" autocomplete="off" maxlength="80" data-bind="offense.effects.${index}.label" value="${esc(row.label)}" aria-label="增益名称" placeholder="增益名称">
    <span class="select-shell"><select data-bind="offense.effects.${index}.type" aria-label="增益类型" title="${esc(def.help ?? '')}">
      ${Array.from(buffGroups, ([group, keys]) => `<optgroup label="${esc(group)}">${keys.map((key) => `<option value="${esc(key)}" ${key === row.type ? 'selected' : ''}>${esc(BUFF_TYPES[key].label)}</option>`).join('')}</optgroup>`).join('')}
    </select></span>
    ${groupField}
    <span class="input-shell row-value"><input class="input" type="number" inputmode="decimal" autocomplete="off" data-bind="offense.effects.${index}.value" value="${esc(row.value)}" step="${esc(def.step ?? 1)}" ${def.toComponent ? 'min="0"' : ''} aria-label="增益或附伤数值">${unit(def.unit === '×' ? '×' : def.unit ?? '')}</span>
    <button class="icon-btn danger" type="button" data-action="remove-effect" data-id="${esc(row.id)}" title="删除这条增益" aria-label="删除 ${esc(row.label)}">${icon('trash', 16)}</button>
  </div>`;
}

export function renderOffenseCard(state) {
  const override = state.moduleOverrides?.offense;
  const offense = state.offense;
  const enabled = offense.enabled !== false;
  const rows = Array.isArray(offense.effects) ? offense.effects : [];
  const list = rows.length
    ? rows.map((row, index) => renderBuffRow(row, index)).join('')
    : `<div class="empty-state">
        <strong>还没有外部增益或附伤</strong>
        <span>选择上方预设，或添加自定义条目后切换类型。</span>
      </div>`;
  const head = cardHead({
    index: '03',
    title: '外部增益与附加伤害',
    subtitle: '攻击力、攻速、倍率与独立附伤',
    pill: override ? '<span class="pill pill-external">外部配置生效</span>' : '<span class="pill pill-optional">可选模块</span>',
    right: override ? '' : switchField('offense.enabled', enabled, enabled ? '启用' : '关闭'),
  });
  let body;
  if (override) {
    body = renderOverrideActive('offense', override);
  } else if (enabled) {
    body = `<div class="template-row">
        <span class="template-label">快速添加</span>
        ${BUFF_TEMPLATES.map(
          (template, index) => `<button type="button" class="chip-btn" data-action="add-effect" data-template-index="${index}">＋ ${esc(template.label)}</button>`,
        ).join('')}
      </div>
      <div class="effect-list">${list}</div>
      <button type="button" class="btn btn-ghost btn-add" data-action="add-effect">${icon('plus', 15)} 添加自定义增益或附伤</button>
      <p class="fineprint">附伤可选最终攻击力百分比或固定值。5 连射时，按主命中每轮触发 5 次，按轮只触发 1 次。单次命中按主命中结算，按轮附伤计入每轮合计；附伤按主命中触发一次。「同组增伤」同组内相加、不同组相乘；分组方式可按需调整。</p>`;
  } else {
    body = `<p class="disabled-note">${icon('info', 16)} 模块已关闭：当前按技能自身效果计算；此处配置的增益与附伤会保留，重新启用后生效。</p>`;
  }
  return `<section class="card control-card ${enabled && !override ? '' : 'is-off'}" id="module-offense">${head}${body}</section>`;
}

// ---------------------------------------------------------------------------
// 04 敌方抗性 & 减伤 / 增伤
// ---------------------------------------------------------------------------

function fragileRow(row, index) {
  return `<div class="effect-row fragile-row" data-fragile-id="${esc(row.id)}">
    <input class="input row-label" type="text" autocomplete="off" maxlength="60" data-bind="enemy.fragile.${index}.label" value="${esc(row.label)}" aria-label="脆弱名称" placeholder="效果名（同名取最高）">
    <span class="select-shell"><select data-bind="enemy.fragile.${index}.scope" aria-label="脆弱作用类型">
      ${['all', 'physical', 'arts', 'true', 'elemental'].map((scope) => `<option value="${esc(scope)}" ${scope === row.scope ? 'selected' : ''}>${esc(SCOPE_LABELS[scope])}</option>`).join('')}
    </select></span>
    <span class="input-shell row-value"><input class="input" type="number" inputmode="decimal" autocomplete="off" data-bind="enemy.fragile.${index}.value" value="${esc(row.value)}" step="1" aria-label="脆弱数值"><span class="unit">%</span></span>
    <button class="icon-btn danger" type="button" data-action="remove-fragile" data-id="${esc(row.id)}" title="删除这条脆弱" aria-label="删除 ${esc(row.label)}">${icon('trash', 16)}</button>
  </div>`;
}

export function renderEnemyCard(state) {
  const override = state.moduleOverrides?.enemy;
  const e = state.enemy;
  const enabled = e.enabled !== false;
  const damageType = state.skill.damageType;
  const op = getOperatorById(state.operator.id);
  const rule = skillRule(op, getSkill(op, state.skill.id), state.skill.level);
  const skill = getSkill(op, state.skill.id);
  const levelData = getSkillLevel(skill, state.skill.level) ?? skill?.levels?.at(-1);
  const resolved = op && skill && levelData ? resolveSkillFields(op, skill, levelData) : {};
  const damageTypes = new Set([damageType]);
  const segments = Array.isArray(resolved.segments) ? resolved.segments
    : Array.isArray(rule?.data?.segments) ? rule.data.segments : [];
  for (const segment of segments) if (segment?.damageType) damageTypes.add(segment.damageType);
  if (resolved.traitAttack?.arts || rule?.data?.arts && rule.kind === 'steady') damageTypes.add('arts');
  for (const item of activeSkillAssumptions(op, skill, state)) {
    for (const segment of [item.component?.(levelData?.level)].flat()) if (segment) damageTypes.add(segment.damageType);
  }
  if (resolved.ammo?.component) damageTypes.add(resolved.ammo.component.damageType);
  if (resolved.ammo?.extra) damageTypes.add(resolved.ammo.damageType);
  if (op) {
    const intrinsic = resolveIntrinsics(op.id, computeOperatorPanel(op, state.operator), { skillId: state.skill?.id, skillLevel: state.skill?.level, skillRule: rule, talentInputs: state.talentInputs });
    for (const component of intrinsic.damageComponents ?? []) {
      if (component?.damageType) damageTypes.add(component.damageType);
    }
  }
  for (const row of state.offense?.effects ?? []) {
    const match = /^extra_(physical|arts|true|elemental)_/.exec(row.type ?? '');
    if (match) damageTypes.add(match[1]);
  }
  for (const row of state.moduleOverrides?.offense?.damageComponents ?? []) {
    if (row?.damageType) damageTypes.add(row.damageType);
  }
  const usesPhysical = damageTypes.has('physical');
  const usesArts = damageTypes.has('arts');
  const usesElemental = damageTypes.has('elemental');
  const usesTrue = damageTypes.has('true');
  const rows = Array.isArray(e.fragile) ? e.fragile : [];

  let typeFields = '';
  if (damageTypes.size > 1) {
    typeFields += `<p class="fineprint">当前主击或已配置的附伤包含多种伤害类型，下方各项会分别用于对应的伤害段。</p>`;
  }
  if (usesPhysical) {
    typeFields += `<div class="field-grid cols-3">
      ${numberField('目标防御力', 'enemy.defense', e.defense, { unit: '点', step: 1, min: 0 })}
      ${numberField('防御固定削减', 'enemy.defFlatReduce', e.defFlatReduce, { unit: '点', step: 1, min: 0 })}
      ${numberField('防御百分比削减', 'enemy.defPctReduce', e.defPctReduce, { unit: '%', step: 1, min: 0, max: 100 })}
      ${numberField('无视防御（固定）', 'enemy.defFlatPen', e.defFlatPen, { unit: '点', step: 1, min: 0 })}
      ${numberField('无视防御（%）', 'enemy.defPctPen', e.defPctPen, { unit: '%', step: 1, min: 0, max: 100 })}
    </div>
    <p class="fineprint">顺序：固定削减 → 百分比削减 → 固定穿透 → 百分比穿透（穿透在有效防御里一次性计算）。</p>`;
  }
  if (usesArts) {
    typeFields += `<div class="field-grid cols-3">
      ${numberField('目标法术抗性', 'enemy.resistance', e.resistance, { unit: '点', step: 1, min: 0, max: 100 })}
      ${numberField('法抗固定削减', 'enemy.resFlatReduce', e.resFlatReduce, { unit: '点', step: 1, min: 0, max: 100 })}
      ${numberField('法抗百分比削减', 'enemy.resPctReduce', e.resPctReduce, { unit: '%', step: 1, min: 0, max: 100 })}
      ${numberField('无视法抗（固定）', 'enemy.resFlatPen', e.resFlatPen, { unit: '点', step: 1, min: 0, max: 100 })}
      ${numberField('无视法抗（%）', 'enemy.resPctPen', e.resPctPen, { unit: '%', step: 1, min: 0, max: 100 })}
    </div>
    <p class="fineprint">法抗先夹到 0–100 再算削减与穿透，负法抗按 0 结算。</p>`;
  }
  if (usesElemental) {
    typeFields += `<div class="field-grid cols-3">
      ${numberField('元素伤害抗性', 'enemy.elementalResistance', e.elementalResistance, { unit: '点', step: 1, min: 0, max: 100, hint: '当前元素伤害按此抗性结算。' })}
      ${numberField('元素抗性', 'enemy.elementDirectResistance', e.elementDirectResistance ?? 0, { unit: '点', step: 1, min: 0, max: 100, hint: '当前元素伤害按「元素伤害抗性」结算，此数值仅保存。' })}
    </div>
    <p class="fineprint">元素伤害按「元素伤害抗性」结算；「元素抗性」仅保存为参考。</p>`;
  }
  if (usesTrue && !usesPhysical && !usesArts && !usesElemental) {
    typeFields += `<div class="window-off-note"><strong>真实伤害</strong><span>真实段无视防御、法抗与穿透。下面仍可设置最终减伤与脆弱；它们会照常作用于真实伤害。</span></div>`;
  }

  const targetChips = TARGET_PRESETS.map((preset) => {
    const active = Math.abs(Number(e.defense) - preset.def) < 1e-9 && Math.abs(Number(e.resistance) - preset.res) < 1e-9;
    return `<button type="button" class="chip-btn target-chip ${active ? 'is-active' : ''}" data-action="enemy-preset" data-def="${preset.def}" data-res="${preset.res}">${esc(preset.label)}</button>`;
  }).join('');

  const head = cardHead({
    index: '04',
    title: '敌方抗性 & 减伤 / 增伤',
    subtitle: '防御、法抗、元素抗性、穿透、脆弱、最终减伤',
    pill: override ? '<span class="pill pill-external">外部配置生效</span>' : '<span class="pill pill-optional">可选模块</span>',
    right: override ? '' : switchField('enemy.enabled', enabled, enabled ? '启用' : '关闭'),
  });
  let body;
  if (override) {
    body = renderOverrideActive('enemy', override);
  } else if (enabled) {
    body = `<div class="template-row target-row">
        <span class="template-label">快速填入目标</span>
        <div class="template-chips">${targetChips}</div>
      </div>
      ${typeFields}
      <div class="subhead"><span>通用最终伤害</span></div>
      <div class="field-grid cols-3">
        ${numberField('最终减伤', 'enemy.damageReduction', e.damageReduction, { unit: '%', step: 1, min: 0, max: 100 })}
      </div>

      <div class="subhead">
        <span>脆弱 / 受到伤害提升</span>
        <button type="button" class="chip-btn" data-action="add-fragile">＋ 添加脆弱</button>
      </div>
      <p class="row-hint">同名效果（名称 + 作用类型都相同）只取最高；不同名/不同作用类型分别相乘。例：通用「脆弱」与「法术脆弱」分别按独立效果计算。</p>
      <div class="effect-list">${rows.length ? rows.map((row, index) => fragileRow(row, index)).join('') : '<div class="empty-state"><strong>尚未添加脆弱</strong><span>点「添加脆弱」，例如：名称「脆弱」、通用、40%。</span></div>'}</div>
      <p class="fineprint">每条减伤来源（包括外部配置追加的）会分别乘 (1 − 减伤比例)。多种庇护、类型减伤与阶段减伤只计算本页填写的减伤与脆弱。</p>`;
  } else {
    body = `<p class="disabled-note">${icon('info', 16)} 模块已关闭：按 <strong>0 防 0 抗木桩、无任何增减伤</strong> 结算。</p>`;
  }
  return `<section class="card control-card ${enabled && !override ? '' : 'is-off'}" id="module-enemy">${head}${body}</section>`;
}
