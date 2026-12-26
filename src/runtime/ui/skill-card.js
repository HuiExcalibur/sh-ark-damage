import {
  getOperatorById, getSkill, getSkillLevel, selectableSkills, defaultSkillFor,
} from '../data/prts-dataset.js';
import { createSkillState } from '../state/defaults.js';
import { levelOptionLabel } from '../../public/skill-fields.js';
import { resolveSkillFields, intervalLabel, basisLabels } from '../mechanics/skills.js';
import { describeSkillAssumptions } from '../mechanics/skill-assumptions.js';
import { resolveBasisValue } from '../mechanics/skill-inputs.js';
import { classifySkill } from '../application/skill-category.js';
import { skillAttackReference } from '../mechanics/rules/skill-reference.js';
import { fmt } from '../engine/format.js';
import { icon } from './icons.js';
import { esc, fieldId } from './html.js';
import { numberField, selectField, cardHead, renderLayerInput } from './control-fields.js';
import { PRTS_SNAPSHOT } from '../data/active-data.js';

const QUICK_SKILL_KEYS = [
  'damageType', 'selfAtkPct', 'selfAspd', 'intervalAdd', 'attackScale', 'flatDamage',
  'hitsPerAttack', 'selfDamageScale', 'windowDuration', 'measure', 'firstHit',
];

export function quickSkillFieldsCustomized(state, operator, skill, levelData) {
  const automatic = createSkillState(operator, skill, levelData, state);
  return QUICK_SKILL_KEYS.some((key) => {
    const actual = state.skill?.[key];
    const expected = automatic[key];
    return typeof expected === 'number' ? Number(actual) !== expected : actual !== expected;
  });
}

function quickSkillFieldOverrideCount(state, operator, skill, levelData) {
  const automatic = createSkillState(operator, skill, levelData, state);
  return QUICK_SKILL_KEYS.filter((key) => {
    const actual = state.skill?.[key];
    const expected = automatic[key];
    return typeof expected === 'number' ? Number(actual) !== expected : actual !== expected;
  }).length;
}

const waveText = (text, waves) => waves ? String(text ?? '').replaceAll('轮', '波') : text;

export function subjectField(rule,skill,selection) {
  if(rule?.basis) {
    const operator = selection ? getOperatorById(selection.id) : null;
    const automatic = operator ? resolveBasisValue(operator, rule, selection, skill.basisValue) : null;
    const display = skill.basisValue ?? automatic?.value ?? '';
    const hint = automatic?.source === 'operator-panel'
      ? `默认按当前干员开技前的面板防御力自动计算；手填后以手填值为准。${rule.note ?? ''}` : rule.note;
    return numberField(basisLabels[rule.basis],'skill.basisValue',display,{
      min:0,max:10000000,step:'any',unit:rule.basis==='distance'?'格':'点',hint,
    });
  }
  const subject=rule?.subject;
  if(!subject) return '';
  return numberField(`${subject} · 攻击力`,'skill.subjectAttack',skill.subjectAttack||'',{
    step:'any',min:0,max:10000000,unit:'点',hint:'填写当前技能加成前的实际攻击力；本项按填写的攻击力单独结算。',
  });
}

// ---------------------------------------------------------------------------
// 02 技能
// ---------------------------------------------------------------------------

export function renderSkillCard(state, ui) {
  const header = cardHead({
    index: '02',
    title: '技能',
    subtitle: '数据来自 PRTS 干员页 · 技能与技能等级分别选择',
    pill: '<span class="pill pill-required">必选模块</span>',
  });
  const operator = getOperatorById(state.operator?.id);
  if (!operator) {
    return `<section class="card control-card" id="module-skill">${header}<p class="disabled-note">${icon('warning', 16)} 请先选择干员。</p></section>`;
  }
  const skill = getSkill(operator, state.skill?.id) ?? defaultSkillFor(operator);
  if (!skill) {
    return `<section class="card control-card" id="module-skill">${header}<p class="disabled-note">${icon('warning', 16)} 该干员没有可选技能数据。</p></section>`;
  }
  const s = state.skill;
  const levelData = getSkillLevel(skill, s.level) ?? skill.levels.at(-1);
  const isWindow = s.measure !== 'hit';
  const { hints, interval, template, unit, primaryRule, ammo, ui: uiFlags } = resolveSkillFields(operator, skill, levelData, state);
  const fieldHints = uiFlags?.fieldHints;
  const attackScaleHint = fieldHints?.attackScale;
  const windowDurationHint = fieldHints?.windowDuration;
  const stagedAttackHint = fieldHints?.stagedAttack;
  const waves = primaryRule?.data?.composition?.timing === 'waves';
  const isPermanent = classifySkill(state, {}) === 'permanent';
  const waveParts = primaryRule?.data?.composition?.parts ?? [];
  const normalFrames = waveParts[0]?.intervalFrames ?? 80;
  const overloadFrames = waveParts[1]?.intervalFrames ?? 60;
  const skillAssumptions = describeSkillAssumptions(operator, skill, state);
  const stagedAttack = primaryRule?.data?.segments?.some(segment => segment.attackPct != null);
  const singleCast = Boolean(uiFlags?.singleCast || ammo || stagedAttack || primaryRule?.data?.fragile);
  const overrideCount = quickSkillFieldOverrideCount(state, operator, skill, levelData);
  const skillOptions = selectableSkills(operator)
    .map((item) => `<option value="${esc(item.id)}" ${item.id === skill.id ? 'selected' : ''}>${esc(item.name)}${item.unlock ? `（${esc(item.unlock)}）` : ''}</option>`)
    .join('');
  const levelOptions = skill.levels
    .map((level) => `<option value="${level.level}" ${level.level === levelData.level ? 'selected' : ''}>${esc(skill.normal ? level.label : levelOptionLabel(level.level))}</option>`)
    .join('');
  const metaParts = [];
  if (skill.unlock) metaParts.push(`<span class="meta-tag">${esc(skill.unlock)}</span>`);
  if (skill.spType) metaParts.push(`<span class="meta-tag">${esc(skill.spType)}</span>`);
  if (skill.trigger) metaParts.push(`<span class="meta-tag">${esc(skill.trigger)}</span>`);
  if (levelData.spCost !== null && levelData.spCost !== undefined) metaParts.push(`<span class="meta-tag">SP ${esc(levelData.spCost)}${levelData.init !== null && levelData.init !== undefined ? ` / 初动 ${esc(levelData.init)}` : ''}</span>`);
  if (levelData.label) metaParts.push(`<span class="meta-tag">${esc(levelData.label)}</span>`);

  const compositionHints = hints.length ? hints : primaryRule?.data?.composition && primaryRule?.note ? [primaryRule.note] : hints;
  const hintList = compositionHints.length
    ? `<div class="extract-hints">${icon('info', 14)}<div><strong>自动识别提示（请核对）</strong><ul>${compositionHints.map((hint) => `<li>${esc(hint)}</li>`).join('')}</ul></div></div>`
    : '';

  const windowFields = !singleCast && uiFlags?.lockWindow === 'manual' && !isWindow && !state.manualModel
    ? '<div class="window-off-note"><strong>仅所选伤害段</strong><span>按当前选择的伤害段结算。</span></div>'
    : isWindow
    ? `${numberField('窗口时长', 'skill.windowDuration', s.windowDuration, { unit: '秒', step: 0.1, min: 0.01, max: 3600, ...(windowDurationHint ? { hint: windowDurationHint } : {}) })}
       ${waves
         ? selectField('首波时机', 'skill.firstHit', s.firstHit, [
             { value: 'after', label: '首波一个周期后（保守）' },
             { value: 'immediate', label: '首波在段起点（立即）' },
            ], { hint: `普通阶段 ${normalFrames} 帧 / 过载阶段 ${overloadFrames} 帧固定结算，按 30 帧每秒；首波时点与过载时重新计时为假设，可在下方条件假设调整有效波数与同波追加次数。` })
         : selectField('首击时机', 'skill.firstHit', s.firstHit, [
             { value: 'after', label: '间隔后首击（保守）' },
             { value: 'immediate', label: '立即命中' },
           ])}`
    : skill.normal ? '<div class="window-off-note"><strong>一次普攻</strong><span>主击与附伤分别按普攻参数独立结算。</span></div>'
    : singleCast ? '<div class="window-off-note"><strong>一次释放合计</strong><span>各段分别扣抗，按一次释放计算合计。</span></div>'
    : waves ? `<div class="window-off-note"><strong>单波首次主击</strong><span>按普通阶段单波首次主击计算；切回「技能窗口 DPS」按 ${normalFrames}/${overloadFrames} 帧固定结算有效波数与同波后续伤害。</span></div>`
    : `<div class="window-off-note"><strong>单次命中</strong><span>按单次命中结算，保留最终攻击力与单段伤害的全部步骤；切回「技能窗口 DPS」可查看窗口轮数与 DPS。</span></div>`;
  const hasTriggerDamage = Boolean(isPermanent && skillAttackReference(operator.id, skill.id)?.triggerDamage);
  const measureControls = isPermanent
    ? hasTriggerDamage
      ? '<div class="window-off-note"><strong>永续技能</strong><span>技能期间按永续展示稳定 DPS，独立触发伤害另列。</span></div>'
      : '<div class="window-off-note"><strong>永续技能</strong><span>按最终形态计算稳定 DPS。</span></div>'
    : `<div class="subhead"><span>计算方式</span><span class="hint">${skill.normal ? '按一次普攻计算' : singleCast ? '按一次释放计算' : uiFlags?.onlyChosenSegment ? '按当前选择的伤害段计算' : '按技能激活后的窗口计算'}</span></div>
    <div class="segmented" role="group" aria-label="计算方式">
      <button type="button" class="seg ${isWindow ? 'is-active' : ''}" data-action="set-measure" data-value="window" aria-pressed="${isWindow}" ${uiFlags?.lockWindow === 'always' || uiFlags?.lockWindow === 'manual' && (!state.manualModel || primaryRule.subject || primaryRule.basis) ? 'disabled' : ''}>技能窗口 DPS</button>
      <button type="button" class="seg ${!isWindow ? 'is-active' : ''}" data-action="set-measure" data-value="hit" aria-pressed="${!isWindow}">${skill.normal ? '一次普攻' : singleCast ? '一次释放合计' : uiFlags?.tick || unit==='tick' ? '单跳伤害' : '单次命中 DPH'}</button>
    </div>
    <div class="field-grid cols-2 window-fields">${windowFields}</div>`;

  return `<section class="card control-card" id="module-skill">
    ${header}
    <div class="field-grid cols-2">
      <label class="field" for="skill-select">
        <span class="field-label">选择技能</span>
        <span class="select-shell"><select id="skill-select" data-skill-select>${skillOptions}</select></span>
      </label>
      <label class="field" for="skill-level-select">
        <span class="field-label">技能等级</span>
        <span class="select-shell"><select id="skill-level-select" data-skill-level-select ${skill.levels.length <= 1 ? 'disabled' : ''}>${levelOptions}</select></span>
      </label>
    </div>
    ${subjectField(primaryRule,s,state.operator)}
    ${metaParts.length ? `<div class="chips skill-meta-chips">${metaParts.join('')}</div>` : ''}
    <details class="skill-desc">
      <summary>${icon('book', 14)} PRTS 技能描述 · ${esc(levelData.label)}</summary>
      <p>${esc(levelData.desc)}</p>
      <p class="fineprint">技能类型与数值来自 PRTS 干员页（数据快照 ${esc(PRTS_SNAPSHOT.fetchedAt)}）。</p>
    </details>
    ${hintList}
    ${skillAssumptions.length ? `<div class="skill-assumptions" role="group" aria-label="技能叠层假设">
      <div class="subhead"><span>条件与叠层假设</span><span class="hint">${skillAssumptions.some(input => input.type === 'number') ? '按实际次数填写' : '默认按满收益，可取消勾选'}</span></div>
      ${skillAssumptions.map(input => {
        const id = fieldId('skill-assumption', input.key);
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
    <p class="fineprint">${stagedAttack && stagedAttackHint ? esc(stagedAttackHint) : uiFlags?.firstGroupNote ? '类型、攻击力倍率、段数、附加攻击力和自身伤害倍率按首组调整；攻击力加成对所有技能段生效。' : waves ? `波次按普通阶段 ${normalFrames} 帧 / 过载阶段 ${overloadFrames} 帧固定 30 帧每秒结算；首波时点与过载时重新计时为假设，可调有效波数、同波后续 ${esc(fmt((primaryRule?.data?.composition?.repeatScale ?? 0.15) * 100, 0))}% 与灼燃爆发整窗切换。` : interval ? `${esc(intervalLabel(interval, s.intervalAdd))}。下方间隔填非零秒数会替代该倍率，填 0 恢复自动。` : template ? '技能主要参数按当前等级数据取值，可在下方手动调整。' : '技能参数按当前等级从 PRTS 描述识别，可在下方手动调整；请核对后再用。'}${attackScaleHint ? ` ${esc(attackScaleHint)}` : ''}${windowDurationHint ? ` ${esc(windowDurationHint)}` : ''} 条件、概率、额外伤害与召唤物请结合下方提示核对。</p>

    <details class="advanced-fields skill-params-details" ${primaryRule?.basis?'hidden':''}>
      <summary class="subhead"><span>技能自身参数（可调整）</span><span class="hint">${overrideCount ? `已手动调整 ${overrideCount} 项，可继续调整` : '使用当前等级参数，可手动调整'}</span></summary>
      <div class="field-grid cols-3">
        ${selectField('伤害类型', 'skill.damageType', s.damageType, [
          { value: 'physical', label: '物理' },
          { value: 'arts', label: '法术' },
          { value: 'true', label: '真实' },
          { value: 'elemental', label: '元素' },
        ])}
        ${numberField('攻击力 +', 'skill.selfAtkPct', s.selfAtkPct, { unit: '%', step: 1 })}
        ${numberField('攻击力倍率', 'skill.attackScale', s.attackScale, { unit: '×', step: 0.01, min: 0, ...(attackScaleHint ? { hint: attackScaleHint } : {}) })}
        ${ammo?.hits || (waves && isWindow) ? '' : numberField(waveText('每轮段数', waves), 'skill.hitsPerAttack', s.hitsPerAttack, { unit: '段', step: 1, min: 1, max: 100 })}
        ${numberField('攻击速度 +', 'skill.selfAspd', s.selfAspd, { unit: '点', step: 1 })}
        ${waves && isWindow ? '' : numberField(waves ? '间隔变化（固定帧波次按固定帧结算）' : interval ? '间隔覆盖（0 自动）' : '攻击间隔变化', 'skill.intervalAdd', s.intervalAdd, { unit: '秒', step: 0.01 })}
        ${numberField('技能伤害倍率', 'skill.selfDamageScale', s.selfDamageScale, { unit: '×', step: 0.01, min: 0 })}
        ${numberField('附加攻击力', 'skill.flatDamage', s.flatDamage, { unit: '点', step: 1, hint: '攻击力倍率大于 0 时计入；固定值附伤独立结算。' })}
      </div>
    </details>

    ${measureControls}
  </section>`;
}
