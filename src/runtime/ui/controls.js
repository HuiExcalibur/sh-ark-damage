import { skillOutputTrigger } from './workbench.js';
import { ADAPTER_LIST } from '../adapters/index.js';
import { isDamageComponentType } from '../state/buff-types.js';
import {
  getOperatorById, getSkill, getSkillLevel, getModule, selectableSkills,
  defaultSkillFor, computeOperatorPanel, maxPotentialOf, prtsPageUrl,
} from '../data/prts-dataset.js';
import { levelOptionLabel } from '../../public/skill-fields.js';
import { skillRule, basisLabels } from '../mechanics/skills.js';
import { describeTalents, describeModuleAssumptions } from '../mechanics/passives.js';
import { describeSkillAssumptions } from '../mechanics/skill-assumptions.js';
import { describeOperatorPanel } from '../mechanics/operator.js';
import { DAMAGE_TYPE_LABELS } from '../engine/effect-schema.js';
import { fmt } from '../engine/format.js';
import { icon } from './icons.js';
import { esc, fieldId } from './html.js';
import { renderCovenantPicker } from './covenant-picker.js';
import { unit, numberField, cardHead, renderLayerInput } from './control-fields.js';
import { operatorPicker } from './operator-picker.js';
import { renderOffenseCard, renderEnemyCard, ENEMY_EXTRA_KEYS } from './combat-controls.js';
import { renderSkillCard, subjectField, quickSkillFieldsCustomized } from './skill-card.js';

export { renderOperatorOptions } from './operator-picker.js';
export { renderOffenseCard, renderEnemyCard };
export { renderSkillCard };

export function renderModeBar(state, adapter) {
  const options = ADAPTER_LIST.map(
    (item) => `<option value="${esc(item.id)}" ${item.id === adapter.id ? 'selected' : ''}>${esc(item.name)}</option>`,
  ).join('');
  return `<section class="mode-bar card" aria-label="玩法设置">
    <div class="mode-bar-main">
      <span class="eyebrow">玩法模式</span>
      <div class="mode-select-row">
        <span class="select-shell mode-select-shell"><select id="mode-select" data-mode-select aria-label="玩法模式">${options}</select></span>
        <span class="pill pill-mode">${esc(adapter.tagline ?? adapter.id)}</span>
      </div>
      <p class="mode-desc">${esc(adapter.description)}</p>
    </div>
    <div class="mode-bar-side">
      <label class="fps-control" for="fps-input">
        <span>逻辑帧率</span>
        <span class="input-shell input-shell-mini"><input id="fps-input" class="input" type="number" inputmode="numeric" data-bind="settings.fps" value="${esc(state.settings?.fps ?? 30)}" min="1" max="240" step="1"><span class="unit">fps</span></span>
      </label>
      <span class="hint">默认 ${esc(adapter.defaultFps ?? 30)} fps · 用于窗口轮数的帧量化</span>
    </div>
  </section>`;
}

function renderModeFieldsCard(state, adapter) {
  const fields = typeof adapter.getFields === 'function' ? adapter.getFields(state.modeState?.[adapter.id] ?? {}) : [];
  if (!fields.length) return '';
  const modeState = state.modeState?.[adapter.id] ?? {};
  function renderField(field) {
      const value = field.value ?? modeState[field.key] ?? adapter.defaultState?.[field.key] ?? '';
      const id = fieldId(`mode-${adapter.id}`, field.key);
      if (field.type === 'group') return `<fieldset class="mode-group"><legend>${esc(field.label)}</legend>
        <div class="mode-field-grid">${field.fields.map(renderField).join('')}</div>
        ${field.hint ? `<details><summary>规则与计算范围</summary>${esc(field.hint)}</details>` : ''}</fieldset>`;
      if (field.type === 'button') return `<button type="button" class="btn btn-ghost small" data-action="mode-button" data-key="${esc(field.key)}">${esc(field.label)}</button>`;
      if (field.type === 'select' && adapter.id === 'weishu' && field.key === 'add') {
        return renderCovenantPicker(field, id);
      }
      if (field.type === 'select') {
        const options = (field.options ?? [])
          .map((option) => `<option value="${esc(option.value)}" ${String(option.value) === String(value) ? 'selected' : ''}>${esc(option.label)}</option>`)
          .join('');
        return `<label class="field" for="${id}">
          <span class="field-label">${esc(field.label)}</span>
          <span class="select-shell"><select id="${id}" data-mode-field="${esc(field.key)}">${options}</select></span>
          ${field.hint ? `<span class="field-hint">${esc(field.hint)}</span>` : ''}
        </label>`;
      }
      if (field.type === 'number') {
        return `<label class="field" for="${id}">
          <span class="field-label">${esc(field.label)}</span>
          <span class="input-shell"><input id="${id}" class="input" type="number" inputmode="decimal" autocomplete="off" data-mode-field="${esc(field.key)}" value="${esc(value)}" step="${esc(field.step ?? 1)}"${field.min !== undefined ? ` min="${esc(field.min)}"` : ''}${field.max !== undefined ? ` max="${esc(field.max)}"` : ''}>${unit(field.unit)}</span>
          ${field.hint ? `<span class="field-hint">${esc(field.hint)}</span>` : ''}
        </label>`;
      }
      if (field.type === 'checkbox') {
        const hint = String(field.hint ?? '').trim();
        const hintId = `${id}-hint`;
        return `<div class="field">
          <label class="check-row" for="${id}">
            <input id="${id}" type="checkbox" data-mode-field="${esc(field.key)}" ${value !== false ? 'checked' : ''}${hint ? ` aria-describedby="${esc(hintId)}"` : ''}>
            <span class="check-box" aria-hidden="true"></span>
            <span class="check-text">${esc(field.label)}</span>
          </label>
          ${hint ? `<span class="field-hint" id="${esc(hintId)}">${esc(hint)}</span>` : ''}
        </div>`;
      }
      return '';
  }
  const items = fields.map(renderField).join('');
  const source = adapter.source?.url
    ? `<a class="inline-link" href="${esc(adapter.source.url)}" target="_blank" rel="noopener noreferrer">${esc(adapter.source.label ?? '数据来源')} ${icon('arrow', 13)}</a>`
    : '';
  return `<section class="card control-card mode-fields-card" id="mode-fields">
    ${cardHead({
      index: 'MODE',
      title: `模式 · ${adapter.name}`,
      subtitle: adapter.fieldHint ?? '',
      pill: adapter.edition ? `<span class="pill pill-mode">${esc(adapter.edition)}</span>` : '',
    })}
    <div class="mode-field-grid">${items}</div>
    <p class="fineprint">${esc(adapter.description)}${source ? ` · ${source}` : ''}</p>
  </section>`;
}

export function renderAdvancedNav(state, adapter) {
  const hasModeFields = typeof adapter.getFields === 'function'
    && adapter.getFields(state.modeState?.[adapter.id] ?? {}).length > 0;
  const links = [
    ...(hasModeFields ? [{ target: 'mode-fields', label: '模式' }] : []),
    { target: 'module-operator', label: '干员' },
    { target: 'module-talents', label: '天赋' },
    { target: 'module-skill', label: '技能' },
    { target: 'module-offense', label: '增益' },
    { target: 'module-enemy', label: '敌方' },
  ];
  return `<nav class="advanced-nav" aria-label="高级配置快捷导航">
    <div class="advanced-nav-inner">
      ${links.map((link) => `<button type="button" class="advanced-nav-btn" data-action="scroll-section" data-target="${esc(link.target)}">${esc(link.label)}</button>`).join('')}
    </div>
  </nav>`;
}

export function renderUndoDock(ui) {
  const undo = ui?.undo;
  if (!undo) return '';
  return `<div class="undo-dock" id="undo-dock" role="status">
    ${icon('reset', 15)}
    <span class="undo-dock-text">${esc(undo.label)}</span>
    <button type="button" class="btn btn-primary small" data-action="undo-state" aria-label="撤销上一步" title="撤销上一步">撤销</button>
    <button type="button" class="undo-dock-close" data-action="dismiss-undo" aria-label="关闭撤销提示" title="关闭">×</button>
  </div>`;
}

// ---------------------------------------------------------------------------
// 快速计算（默认入口）
// ---------------------------------------------------------------------------

function enabledRows(rows) {
  return Array.isArray(rows) ? rows.filter((row) => row && row.enabled !== false) : [];
}

function quickChip(label) {
  return `<span class="chip quick-chip">${esc(label)}</span>`;
}

function quickModeAdjusted(state, adapter) {
  const modeState = state.modeState?.[adapter.id] ?? {};
  const modeDefault = adapter.defaultState ?? {};
  return Object.keys(modeState).some((key) => modeState[key] !== modeDefault[key]);
}

function quickUsesAdvanced(state, adapter, operator, skill, levelData) {
  const enemy = state.enemy ?? {};
  const offense = state.offense ?? {};
  return Boolean(
    quickSkillFieldsCustomized(state, operator, selectedSkill(operator, state), levelData)
    || enabledRows(offense.effects).length
    || offense.enabled === false
    || state.moduleOverrides?.offense
    || enabledRows(enemy.fragile).length
    || enemy.enabled === false
    || ENEMY_EXTRA_KEYS.some((key) => Number(enemy[key]) !== 0)
    || state.moduleOverrides?.enemy
    || quickModeAdjusted(state, adapter)
    || Object.keys(state.talentInputs ?? {}).length > 0
    || Number(state.settings?.fps) !== Number(adapter.defaultFps ?? 30)
  );
}

function selectedSkill(operator, state) {
  return getSkill(operator, state.skill?.id) ?? defaultSkillFor(operator);
}

function triggerCountText(trigger) {
  const digits = Number.isInteger(trigger.count) ? 0 : 2;
  return `${fmt(trigger.count, digits)} ${trigger.unit}`;
}

export function effectiveTarget(result) {
  const m = result?.ok ? result.summary : null;
  return m ? m.damageType === 'true' ? '真实伤害无视双抗' : m.damageType === 'elemental' ? `有效元素抗性 ${fmt(m.effectiveElemRes)}` : `有效防御 ${fmt(m.effectiveDefense)} · 有效法抗 ${fmt(m.effectiveRes)}` : '';
}

export function renderQuickCard(state, adapter, result) {
  const operator = getOperatorById(state.operator?.id);
  if (!operator) {
    return `<section class="card control-card quick-card" id="quick-calc">
      <p class="disabled-note">${icon('warning', 16)} 未找到所选干员，请在高级配置中重新选择。</p>
    </section>`;
  }
  const skill = selectedSkill(operator, state);
  if (!skill) {
    return `<section class="card control-card quick-card" id="quick-calc">
      <p class="disabled-note">${icon('warning', 16)} 该干员没有可选技能数据，请在高级配置中检查。</p>
    </section>`;
  }
  const levelData = getSkillLevel(skill, state.skill?.level) ?? skill.levels.at(-1);
  const rule=skillRule(operator,skill,levelData.level);
  const waves = rule?.data?.composition?.timing === 'waves';
  const subject=rule?.subject || rule?.basis;
  const module = getModule(operator, state.operator?.moduleId);
  const hasModule = Boolean(module);
  const maxPot = maxPotentialOf(operator);
  const potOptions = Array.from({ length: maxPot }, (_, i) => {
    const n = i + 1;
    const label = n === 1 ? '潜能 1（无加成）' : `潜能 ${n} · ${operator.potential[n - 2]?.label ?? '效果'}`;
    return `<option value="${n}" ${n === state.operator?.potential ? 'selected' : ''}>${esc(label)}</option>`;
  }).join('');
  const moduleOptions = [
    `<option value="none" ${!hasModule ? 'selected' : ''}>无模组</option>`,
    ...operator.modules.map((item) => `<option value="${esc(item.id)}" ${item.id === module?.id ? 'selected' : ''}>${esc(item.name)}${item.type ? `（${esc(item.type)}）` : ''}</option>`),
  ].join('');
  const stageOptions = hasModule
    ? [1, 2, 3]
      .map((stage) => `<option value="${stage}" ${stage === (state.operator?.moduleStage ?? 3) ? 'selected' : ''}>等级 ${stage}</option>`)
      .join('')
    : '<option value="3" selected>无模组</option>';
  const skillOptions = selectableSkills(operator)
    .map((item) => `<option value="${esc(item.id)}" ${item.id === skill.id ? 'selected' : ''}>${esc(item.name)}${item.unlock ? `（${esc(item.unlock)}）` : ''}</option>`)
    .join('');
  const levelOptions = skill.levels
    .map((level) => `<option value="${level.level}" ${level.level === levelData.level ? 'selected' : ''}>${esc(skill.normal ? level.label : levelOptionLabel(level.level))}</option>`)
    .join('');
  const hasMastery = skill.levels.some((level) => level.level >= 8);
  const modeOptions = ADAPTER_LIST
    .map((item) => `<option value="${esc(item.id)}" ${item.id === adapter.id ? 'selected' : ''}>${esc(item.name)}</option>`)
    .join('');
  const enemy = state.enemy ?? {};
  const offense = state.offense ?? {};
  const enemyRows = enabledRows(enemy.fragile);
  const offenseRows = enabledRows(offense.effects);
  const skillFieldsCovered = quickSkillFieldsCustomized(state, operator, skill, levelData);
  const modeAdjusted = quickModeAdjusted(state, adapter);
  const enemyExtra = ENEMY_EXTRA_KEYS.some((key) => Number(enemy[key]) !== 0);

  const chips = [];
  const talentDetails = describeTalents(operator.id, computeOperatorPanel(operator, state.operator), {
    talentInputs: state.talentInputs ?? {}, skillRule: rule, operator, skillId: skill.id, skillLevel: state.skill.level, windowDuration: state.skill.windowDuration,
  });
  if (talentDetails.length) {
    const included = talentDetails.filter(item => item.included).length;
    chips.push(included === talentDetails.length ? `天赋 ${talentDetails.length}/${talentDetails.length} 已计入` : `天赋 ${included}/${talentDetails.length} 已计入`);
  }
  const moduleInputs = describeModuleAssumptions(operator.id, computeOperatorPanel(operator, state.operator), {
    talentInputs: state.talentInputs ?? {}, skillId: state.skill?.id,
  });
  for (const input of moduleInputs.filter(item => item.type === 'number')) {
    if (!input.key.endsWith(':explicitCount')) chips.push(`模组叠攻 ${input.value}/${input.max} 层`);
  }
  const moduleChecks = moduleInputs.filter(input => input.type === 'checkbox');
  if (moduleChecks.length) chips.push(moduleChecks.some(input => input.checked) ? '模组条件按满收益' : '模组条件按关闭状态');
  const skillInputs = describeSkillAssumptions(operator, skill, state);
  for (const input of skillInputs.filter(item => item.type === 'number')) chips.push(`${input.label.replace(/次数$/, "")} ${input.value} ${input.unit}`);
  if (talentDetails.some(item => item.inputs.length) || moduleInputs.length || skillInputs.length) {
    chips.push('条件默认满收益（可调整）');
  }
  if (state.moduleOverrides?.enemy) chips.push('外部敌方配置生效');
  else if (enemy.enabled === false) chips.push('敌方模块已关闭');

  const skillOutput = result?.skillOutput && typeof result.skillOutput === 'object' ? result.skillOutput : null;
  if (skillOutput?.type === 'permanent') {
    chips.push(skillOutput.label ?? '永续');
    const triggerDamage = skillOutputTrigger(skillOutput);
    if (triggerDamage) chips.push(`${triggerDamage.label} ${fmt(triggerDamage.value)}（${triggerCountText(triggerDamage)}，按次触发）`);
  }
  if (rule?.basis && result?.summary) chips.push(state.skill.basisValue == null ? '按面板条件计算' : '按输入条件计算');
  if(subject) chips.unshift(basisLabels[rule.basis]??'独立面板', rule.basis ? '按所选基数计算' : '按独立输入值计算');
  else if (state.moduleOverrides?.offense) chips.push('外部增益配置生效');
  else if (offense.enabled === false) chips.push('增益模块已关闭');
  else if (offenseRows.length) {
    const extra = offenseRows.filter(row => isDamageComponentType(row.type)).length;
    if (extra < offenseRows.length) chips.push(`外部增益 ${offenseRows.length - extra} 条`);
    if (extra) chips.push(`手动附伤 ${extra} 条`);
  }
  if (enemyRows.length && !state.moduleOverrides?.enemy) chips.push(`脆弱 ${enemyRows.length} 条`);
  if (enemyExtra && !state.moduleOverrides?.enemy && enemy.enabled !== false) chips.push('敌方附加设置生效');
  if (skillFieldsCovered) chips.push('技能参数已手动调整');
  if (modeAdjusted) chips.push(adapter.summary?.(state.modeState[adapter.id]) || '模式参数已设置');
  chips.push(waves ? '固定 30 帧/秒' : `${Number(state.settings?.fps) || 30} fps`);
  return `<section class="card control-card quick-card" id="quick-calc">
    ${cardHead({
      index: 'FAST',
      title: '干员与技能',
      subtitle: '选好即算 · 默认 0 防 0 抗木桩',
      pill: '<span class="pill pill-required">即时</span>',
    })}
    <div class="quick-grid">
      <div class="quick-span-all">${operatorPicker(state, 'quick', '1')}</div>
      <label class="field quick-field quick-span-4" for="quick-skill-select">
        <span class="field-label"><span class="quick-step">2</span> 技能</span>
        <span class="select-shell"><select id="quick-skill-select" data-skill-select>${skillOptions}</select></span>
      </label>
      <label class="field quick-field quick-span-2" for="quick-skill-level-select">
        <span class="field-label"><span class="quick-step">3</span> ${hasMastery ? '专精' : '技能等级'}</span>
        <span class="select-shell"><select id="quick-skill-level-select" data-skill-level-select ${skill.levels.length <= 1 ? 'disabled' : ''}>${levelOptions}</select></span>
      </label>
      ${subject ? `<div class="quick-span-all">${subjectField(rule,state.skill,state.operator)}</div>` : `
      <label class="field quick-field quick-span-4" for="quick-module-select">
        <span class="field-label"><span class="quick-step">4</span> 模组</span>
        <span class="select-shell"><select id="quick-module-select" data-module-select ${operator.modules.length === 0 ? 'disabled' : ''}>${moduleOptions}</select></span>
      </label>
      <label class="field quick-field quick-span-2" for="quick-module-stage-select">
        <span class="field-label"><span class="quick-step">5</span> 模组等级</span>
        <span class="select-shell"><select id="quick-module-stage-select" data-module-stage-select ${hasModule ? '' : 'disabled'}>${stageOptions}</select></span>
      </label>
      <label class="field quick-field quick-span-3" for="quick-potential-select">
        <span class="field-label"><span class="quick-step">6</span> 潜能</span>
        <span class="select-shell"><select id="quick-potential-select" data-potential-select>${potOptions}</select></span>
      </label>
      `}
      <label class="field quick-field quick-span-3" for="quick-mode-select">
        <span class="field-label"><span class="quick-step">7</span> 模式</span>
        <span class="select-shell"><select id="quick-mode-select" data-mode-select>${modeOptions}</select></span>
      </label>
    </div>
    <div class="lab-target">
      ${enemy.enabled === false || state.moduleOverrides?.enemy
        ? `<button class="btn btn-ghost small" data-action="restore-target">${state.moduleOverrides?.enemy ? '已采用外部目标' : '敌方已关闭'} · 恢复本地双抗</button>`
        : `<div class="lab-fields">${numberField('目标防御力', 'enemy.defense', enemy.defense, { min: 0, max: 10000000, unit: '点' })}${numberField('目标法术抗性', 'enemy.resistance', enemy.resistance, { min: 0, max: 100, unit: '点' })}</div>
          <p class="field-hint target-hint">留空按 0 结算，修改后立即更新。</p>`}
      <div id="quick-effective" class="hint">${effectiveTarget(result)}</div>
    </div>
    <div class="quick-assumptions">
      <div class="quick-assumptions-head">
        <strong>计算条件</strong>
        <span class="quick-status${result?.ok ? '' : ' is-pending'}" id="quick-status">${result?.ok?'':esc(result?.coverage?.label??'请检查选择')}</span>
      </div>
      <div class="chips quick-chips">${chips.map(quickChip).join('')}</div>
      ${quickUsesAdvanced(state, adapter, operator, skill, levelData)
        ? `<p class="quick-advanced-note">${icon('info', 14)} 高级配置中有改动；修改快速选择会重置对应参数。</p>`
        : ''}
    </div>
    <p class="fineprint">${subject?'输入仅用于当前技能，切换技能后需重新填写。':'满级满信赖，含所选潜能与模组面板。天赋明细见「干员天赋」。'}</p>
  </section>`;
}

// ---------------------------------------------------------------------------
// 01 干员
// ---------------------------------------------------------------------------

export function renderOperatorCard(state, ui) {
  const header = cardHead({
    index: '01',
    title: '干员',
    subtitle: 'PRTS 数据 · 最高阶段满级 / 信赖 100% / 潜能 / 模组',
    pill: '<span class="pill pill-required">必选模块</span>',
  });
  const operator = getOperatorById(state.operator?.id);
  if (!operator) {
    return `<section class="card control-card" id="module-operator">${header}<p class="disabled-note">${icon('warning', 16)} 未找到所选干员。</p></section>`;
  }
  const selection = state.operator;
  const module = getModule(operator, selection.moduleId);
  const hasModule = Boolean(module);
  const panel = computeOperatorPanel(operator, selection);
  const moduleInputs = hasModule
    ? describeModuleAssumptions(operator.id, panel, { talentInputs: state.talentInputs ?? {}, skillId: state.skill?.id })
    : [];
  const maxPot = maxPotentialOf(operator);
  const potOptions = Array.from({ length: maxPot }, (_, i) => {
    const n = i + 1;
    const label = n === 1 ? '潜能 1（无加成）' : `潜能 ${n} · ${operator.potential[n - 2]?.label ?? '效果'}`;
    return `<option value="${n}" ${n === selection.potential ? 'selected' : ''}>${esc(label)}</option>`;
  }).join('');
  const moduleOptions = [
    `<option value="none" ${selection.moduleId === 'none' ? 'selected' : ''}>无模组</option>`,
    ...operator.modules.map((module) => `<option value="${esc(module.id)}" ${module.id === selection.moduleId ? 'selected' : ''}>${esc(module.name)}（${esc(module.type || '模组')}）</option>`),
  ].join('');
  const stageOptions = hasModule
    ? [1, 2, 3]
      .map((stage) => `<option value="${stage}" ${stage === selection.moduleStage ? 'selected' : ''}>等级 ${stage}</option>`)
      .join('')
    : '<option value="3" selected>无模组</option>';
  const dateLabel = operator.source?.timestamp ? String(operator.source.timestamp).slice(0, 10) : '';
  return `<section class="card control-card" id="module-operator">
    ${header}
    ${operatorPicker(state, 'advanced')}
    <div class="entity-summary">
      <div class="entity-title">
        <strong>${esc(operator.name)}</strong>
        <span class="stars" aria-label="${operator.stars} 星">${'★'.repeat(operator.stars)}</span>
        <span class="entity-extra">${esc(operator.profession)} / ${esc(operator.subProfession)}</span>
      </div>
      <div class="entity-meta">
        <a class="inline-link" href="${esc(prtsPageUrl(operator))}" target="_blank" rel="noopener noreferrer">PRTS · ${esc(operator.page)} ${icon('arrow', 12)}</a>
        ${operator.source?.revid ? `<a class="inline-link" href="https://prts.wiki/index.php?oldid=${esc(operator.source.revid)}" target="_blank" rel="noopener noreferrer">快照原页 #${esc(operator.source.revid)} ${icon('arrow', 12)}</a>` : ''}
        <span class="source-meta">${dateLabel ? `修订 ${esc(dateLabel)}` : ''}</span>
      </div>
    </div>
    <div class="field-grid cols-3 operator-choice-grid">
      <label class="field" for="potential-select">
        <span class="field-label">潜能</span>
        <span class="select-shell"><select id="potential-select" data-potential-select>${potOptions}</select></span>
      </label>
      <label class="field" for="module-select">
        <span class="field-label">模组</span>
        <span class="select-shell"><select id="module-select" data-module-select ${operator.modules.length === 0 ? 'disabled' : ''}>${moduleOptions}</select></span>
      </label>
      <label class="field" for="module-stage-select">
        <span class="field-label">模组等级</span>
        <span class="select-shell"><select id="module-stage-select" data-module-stage-select ${hasModule ? '' : 'disabled'}>${stageOptions}</select></span>
      </label>
    </div>
    <p class="panel-note">${esc(describeOperatorPanel(operator, selection))}</p>
    ${moduleInputs.length ? `<div class="module-assumptions" role="group" aria-label="模组条件假设">
      <div class="subhead"><span>模组条件假设</span><span class="hint">${moduleInputs.some(input => input.key.endsWith(':explicitCount')) ? '次数按填写值计入' : '默认按满收益，可调整'}</span></div>
      ${moduleInputs.map(input => {
        const id = fieldId('module-condition', input.key);
        if (input.type === 'number') return renderLayerInput(input, id);
        const hint = String(input.hint ?? '').trim();
        const hintId = `${id}-hint`;
        return `<label class="check-row talent-input" for="${esc(id)}">
          <input id="${esc(id)}" type="checkbox" data-talent-input="${esc(input.key)}" ${input.checked ? 'checked' : ''}${hint ? ` aria-describedby="${esc(hintId)}"` : ''}>
          <span class="check-box" aria-hidden="true"></span>
          <span class="check-text">${esc(input.label)}</span>
        </label>
        ${hint ? `<span class="talent-input-hint" id="${esc(hintId)}">${esc(hint)}</span>` : ''}`;
      }).join('')}
    </div>` : ''}
    ${operator.modules.length === 0 ? '<p class="fineprint">该干员暂无可用模组。</p>' : ''}
    <p class="fineprint">基础攻击力取干员面板数值；战斗中的加成按天赋、技能与外部增益分别结算。天赋计入效果直接参与计算，逐条状态见「干员天赋」；外部增益填写天赋之外的部分。</p>
  </section>`;
}

// ---------------------------------------------------------------------------
// 01B 干员天赋
// ---------------------------------------------------------------------------

const TALENT_STATUS_LABELS = {
  modeled: ['已计入', 'pill-status-ok'],
  partial: ['部分计入', 'pill-warn'],
  conditional: ['生效条件', 'pill-warn'],
  unmodeled: ['仅供查阅', 'pill-neutral'],
};

export function renderTalentCard(state) {
  const operator = getOperatorById(state.operator?.id);
  if (!operator) return '';
  const skill = getSkill(operator, state.skill?.id) ?? defaultSkillFor(operator);
  const levelData = skill ? (getSkillLevel(skill, state.skill?.level) ?? skill.levels.at(-1)) : null;
  const panel = computeOperatorPanel(operator, state.operator);
  const rule = skill && levelData ? skillRule(operator, skill, levelData.level) : null;
  const details = describeTalents(operator.id, panel, {
    talentInputs: state.talentInputs ?? {}, skillRule: rule, operator, skillId: state.skill.id, skillLevel: state.skill.level, windowDuration: state.skill.windowDuration,
  });
  const included = details.filter(item => item.included).length;
  let pill = '<span class="pill pill-neutral">当前数据版本无天赋目录</span>';
  if (details.length) {
    pill = included === details.length
      ? `<span class="pill pill-status-ok">${included}/${details.length} 已计入</span>`
      : `<span class="pill pill-warn">${included}/${details.length} 已计入 · 其余列明原因</span>`;
  }
  const head = cardHead({
    index: '01B',
    title: '干员天赋',
    subtitle: '全部天赋原文 · 生效版本 / 计入状态 / 条件输入 / 计入说明',
    pill,
  });
  if (!details.length) {
    return `<section class="card control-card" id="module-talents" data-operator-name="${esc(operator.name)}">${head}
      <p class="disabled-note">${icon('info', 16)} 当前数据版本未包含天赋目录；旧版数据仍可计算，但请在最新数据版本或新配置中查看逐条天赋说明。</p>
    </section>`;
  }
  const rows = details.map(item => {
    const [statusLabel, pillClass] = TALENT_STATUS_LABELS[item.status] ?? TALENT_STATUS_LABELS.unmodeled;
    const inputs = item.inputs.map(input => {
      const id = fieldId('talent', input.key);
      if (input.type === 'select') {
        const options = (input.options ?? []).map(option =>
          `<option value="${esc(option.value)}" ${option.value === input.value ? 'selected' : ''}>${esc(option.label)}</option>`).join('');
        return `<label class="field talent-select" for="${esc(id)}">
          <span class="field-label">${esc(input.label)}</span>
          <span class="select-shell"><select id="${esc(id)}" data-talent-select="${esc(input.key)}">${options}</select></span>
          ${input.hint ? `<span class="field-hint">${esc(input.hint)}</span>` : ''}
        </label>`;
      }
      if (input.type === 'number') return renderLayerInput(input, id);
      const hint = String(input.hint ?? '').trim();
      const hintId = `${id}-hint`;
      return `<label class="check-row talent-input" for="${esc(id)}">
        <input id="${esc(id)}" type="checkbox" data-talent-input="${esc(input.key)}" ${input.checked ? 'checked' : ''}${hint ? ` aria-describedby="${esc(hintId)}"` : ''}>
        <span class="check-box" aria-hidden="true"></span>
        <span class="check-text">${esc(input.label)}</span>
      </label>
      ${hint ? `<span class="talent-input-hint" id="${esc(hintId)}">${esc(hint)}</span>` : ''}`;
    }).join('');
    const contributions = [
      ...item.effects.map(effect => `<li>${esc(effect.source ?? `${effect.type} · ${effect.mode} ${fmt(effect.value, 4)}`)}</li>`),
      ...item.components.map(component => `<li>${esc(component.name ?? '天赋附伤')} · 额外${esc(DAMAGE_TYPE_LABELS[component.damageType] ?? component.damageType)}伤害 ×${esc(fmt((component.base?.scale ?? 0) * 100, 2))}% ${component.base?.ref === 'defAfterReduce' ? '减防后防御力' : '攻击力'}</li>`),
      ...item.notes.map(note => `<li>${esc(note)}</li>`),
    ].join('');
    const missing = item.missing.length
      ? `<p class="talent-missing">${icon('warning', 13)} 说明：${esc(item.missing.join('；'))}</p>` : '';
    return `<article class="talent-item talent-${esc(item.status)}" data-talent-id="${esc(item.id)}">
      <div class="talent-head">
        <div class="talent-title"><span class="talent-order">${esc(item.label)}</span><strong>${esc(item.name)}</strong></div>
        <span class="pill ${pillClass}">${esc(statusLabel)}</span>
      </div>
      <p class="talent-text">${esc(item.text)}</p>
      <p class="talent-meta">当前版本：${esc(item.requirements)}${item.label ? '' : ''}</p>
      ${inputs}
      ${contributions ? `<ul class="talent-contributions">${contributions}</ul>` : ''}
      ${missing}
    </article>`;
  }).join('');
  return `<section class="card control-card" id="module-talents" data-operator-name="${esc(operator.name)}">${head}
    <p class="panel-note">下方列出 ${esc(operator.name)} 的全部天赋。默认按条件满足、层数叠满计算，可取消勾选或调整层数。可单独计算的效果按当前条件计入；触发概率与持续时长的计入条件见各条说明与下方输入。</p>
    <details class="talent-details">
      <summary>查看全部天赋明细 · ${details.length} 条</summary>
      <div class="talent-list">${rows}</div>
    </details>
    <p class="fineprint">当前选择下共 ${details.length} 条天赋，已计入 ${included} 条；计入状态与数值按当前配置计算，非游戏实测。</p>
  </section>`;
}

/** 高级配置控制栏：模式字段 + 干员 + 技能 + 增益 + 敌方。仅可选的 03 / 04 模块支持程序内外部替换。 */
export function renderControls(state, adapter, ui) {
  return [
    renderModeFieldsCard(state, adapter),
    renderOperatorCard(state, ui),
    renderTalentCard(state),
    renderSkillCard(state, ui),
    renderOffenseCard(state),
    renderEnemyCard(state),
  ]
    .filter(Boolean)
    .join('\n');
}
