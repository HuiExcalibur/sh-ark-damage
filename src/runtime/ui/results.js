import { calculationSteps } from '../engine/calculator.js';
import { DAMAGE_TYPE_LABELS } from '../engine/effect-schema.js';
import { fmt } from '../engine/format.js';
import { renderStageBars } from './charts.js';
import { esc, safeJsonForHtml } from './html.js';
import { icon } from './icons.js';
import { bodyMetricLabel, isSingleNoCycle } from './workbench.js';
import { buildResultViewModel } from '../application/result-view.js';
import {
  needsSkillTimeInput, skillOutputInput, inputLabel, effectiveAttackTimeLabel, skillOutputTimeLabel,
  isIndependentSkillReference,
} from '../application/skill-output-status.js';
import { renderAttackBreakdown, renderResistanceCurve } from './damage-breakdown.js';
import { executionTraceSteps, renderExecution, renderTraceStep, waveTraceStep } from './execution-details.js';
import { buildJsonPayload } from './result-json.js';
import {
  coverageForDisplay, permanentRowCount, permanentRowTotal,
  sanitizeCycleClaims, sanitizePermanentCoverageText, sanitizePermanentStep, skillOutputDpsLabel,
  skillOutputLabel, skillOutputNotes, skillOutputNumber, triggerCountText, waveText,
} from './skill-output-text.js';

export { renderResistanceCurveBody, renderResistanceCurve } from './damage-breakdown.js';
export { buildJsonPayload };

function renderKpi(kpi) {
  return `<div class="kpi">
    <span class="kpi-label">${esc(kpi.label)}</span>
    <span class="kpi-value">${esc(kpi.value)}<span class="kpi-unit">${esc(kpi.unit ?? '')}</span></span>
    ${kpi.sub ? `<span class="kpi-sub">${esc(kpi.sub)}</span>` : ''}
  </div>`;
}

function compositionParts(result) {
  const parts = result.summary?.parts;
  return Array.isArray(parts) && parts.length ? parts : null;
}

function isFixedComposition(result) {
  return result.facts?.composition?.type === 'fixed';
}

function isTimedPart(part) {
  return part?.id === 'window' || part?.id === 'after';
}

function damageTypeLabel(type) {
  return DAMAGE_TYPE_LABELS[type] ?? type ?? '';
}

function renderSkillOutputInputs(output, idPrefix = 'ux-input') {
  const inputs = Array.isArray(output?.inputs)
    ? output.inputs.filter(input => input && typeof input.key === 'string' && input.key
      && output?.type !== 'single'
      && !input.key.endsWith(':cycleSeconds') && !input.key.endsWith(':normalRounds'))
    : [];
  if (!inputs.length) return '';
  return `<div class="field-grid cols-3 skill-output-inputs">${inputs.map(input => {
    const key = String(input?.key ?? '');
    const id = `${idPrefix}-${key.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
    const unit = input?.unit ? `<span class="unit">${esc(input.unit)}</span>` : '';
    return `<label class="field talent-number" for="${esc(id)}">
      <span class="field-label">${esc(input?.label ?? '')}</span>
      <span class="input-shell"><input id="${esc(id)}" class="input" type="number" inputmode="${input?.step === 1 ? 'numeric' : 'decimal'}" autocomplete="off" data-talent-number="${esc(key)}" value="${esc(input?.value ?? '')}" step="${esc(input?.step ?? 1)}" min="${esc(input?.min ?? 0)}" max="${esc(input?.max ?? '')}">${unit}</span>
      ${input?.hint ? `<span class="field-hint">${esc(input.hint)}</span>` : ''}
    </label>`;
  }).join('')}</div>`;
}

function renderSkillOutputDetails(view, result = null) {
  const output = view.output;
  if (!output) return '';
  const permanent = view.permanent;
  const triggerDamage = permanent ? view.triggerDamage : null;
  const noCycle = isSingleNoCycle(output);
  const pendingInput = needsSkillTimeInput(output);
  const independentReference = isIndependentSkillReference(result);
  const droneReference = Boolean(view.droneReference) && !independentReference;
  const dpsLabel = skillOutputDpsLabel(output);
  const displayDpsLabel = bodyMetricLabel(dpsLabel, droneReference);
  const dpsText = independentReference ? '不适用' : skillOutputNumber(output.dps, 2, pendingInput);
  const totalText = independentReference ? '不适用' : skillOutputNumber(output.totalDamage, 2, pendingInput);
  const totalLabel = output.type === 'single' ? '本次伤害' : output.type === 'ammo' ? '整匣总伤' : '总伤';
  const displayTotalLabel = bodyMetricLabel(totalLabel, droneReference);
  const timeLabel = skillOutputTimeLabel(output, '循环时长');
  const metrics = permanent
    ? [
      [displayDpsLabel, dpsText],
      ...(triggerDamage
        ? [[triggerDamage.label, `${fmt(triggerDamage.value)}（${triggerCountText(triggerDamage)}）`]]
        : []),
    ]
    : noCycle
      ? [[displayTotalLabel, totalText]]
      : [
        [displayTotalLabel, totalText],
        [displayDpsLabel, dpsText],
        ...(output.seconds != null
          ? [[timeLabel, `${fmt(output.seconds, 2)} 秒`]]
          : pendingInput ? [[timeLabel, '待输入']] : []),
        ...(output.normalRounds != null ? [['普攻轮数', `${fmt(output.normalRounds, 0)} 轮`]] : []),
        ...(output.normalDamage != null ? [['普攻伤害', fmt(output.normalDamage)]] : []),
      ];
  const durationTimeWord = effectiveAttackTimeLabel(output) || '完整时长';
  const durationInput = skillOutputInput(output, ':durationSeconds');
  const ammoInput = skillOutputInput(output, ':ammoSeconds');
  const ammoTimeWord = skillOutputTimeLabel(output, '循环时长');
  const ammoInputLabel = inputLabel(ammoInput) || '整匣实际耗时';
  const note = output.note;
  const missingDescription = output.type === 'single'
    ? '本次伤害待补，仅保留单段或情景参考；具体原因见下方说明。'
    : output.type === 'ammo'
      ? '整匣总伤待补，仅保留单段或情景参考；具体原因见下方说明。'
      : '总伤待补，仅保留单段或情景参考；具体原因见下方说明。';
  const description = permanent
    ? triggerDamage
      ? '稳定 DPS 按技能循环计算；独立触发伤害按填写的次数单独统计。'
      : '永续技能按最终形态计算稳定 DPS；单段伤害与计算步骤见下方明细，方便核对。'
    : independentReference
      ? '仅保留单次参考（如浮游单元首击、单枚棋子）；总伤与 DPS 不适用。'
    : !Number.isFinite(output.totalDamage) && !pendingInput
      ? missingDescription
    : noCycle
      ? '仅计算本次释放的伤害。'
      : output.type === 'single'
        ? '循环 DPS 包含普攻和强化攻击。'
        : output.type === 'ammo'
          ? `按当前输出方式汇总整匣伤害与${ammoTimeWord}；单段伤害和窗口结果保留在下方明细，方便核对${ammoInput ? `，可手填${ammoInputLabel}调整` : ''}。`
          : `按当前输出方式汇总持续技能伤害与${durationTimeWord}；单段伤害和窗口结果保留在下方明细，方便核对${durationInput ? `，可手填${durationTimeWord}调整` : ''}。`;
  const droneNote = droneReference ? ' 总伤、命中次数和 DPS 只统计干员本体。' : '';
  return `<section class="card chart-card skill-output-card" id="skill-output">
    <header class="section-head">
      <div>
        <span class="eyebrow">SKILL OUTPUT</span>
        <h2>技能输出 · ${esc(skillOutputLabel(output))}</h2>
        <p>${description}${droneNote}</p>
      </div>
      <span class="pill pill-neutral">${esc(skillOutputLabel(output))}</span>
    </header>
    <div class="attack-compare-values">${metrics.map(([label, value]) => `<div><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('')}</div>
    ${note ? `<p class="fineprint">${esc(note)}</p>` : ''}
  </section>`;
}

function renderDroneReference(drone, windowed) {
  if (!drone) return '';
  const { count, stages, hits, proc } = drone;
  const procText = proc && Number.isFinite(proc.chance)
    ? `含同一天赋 ${fmt(proc.chance * 100, 4)}% 概率 ×${fmt(proc.scale)} 的期望${proc.name ? `（${esc(proc.name)}）` : ''}，`
    : '';
  const growth = Number.isFinite(drone.initial) && Number.isFinite(drone.step) && Number.isFinite(drone.cap)
    ? `各单元从 ${drone.initial}% 起，每轮 +${drone.step} 个百分点，上限 ${drone.cap}%`
    : '';
  const locked = drone.locked ? '锁定同一目标' : '协同攻击同一目标';
  const sync = windowed ? '同一新目标全程在场、与本体同轮命中' : '同一新目标、单次命中与本体同步';
  const totalText = drone.total == null ? '—' : fmt(drone.total);
  const stageText = stages.length
    ? stages.map(stage => `第 ${stage.first} 轮起 ${stage.percent}%：单段 ${fmt(stage.damage)}${stage.minimum ? '（保底）' : ''} × ${count} 单元 × ${stage.rounds} 轮`).join('；')
    : '窗口内没有命中';
  return `<section class="card chart-card" id="drone-reference">
    <header class="section-head">
      <div>
        <span class="eyebrow">DRONE REFERENCE</span>
        <h2>浮游单元估算 · 仅参考</h2>
        <p>浮游单元按${esc(sync)}估算，仅作参考；总伤、命中次数和 DPS 只统计干员本体。</p>
      </div>
      <span class="pill pill-neutral">仅参考</span>
    </header>
    <div class="attack-compare-values">
      <div><span>估算合计</span><strong>${totalText}</strong></div>
      <div><span>单元数</span><strong>${fmt(count, 0)} 个</strong></div>
      <div><span>估算命中数</span><strong>${fmt(hits, 0)} 次</strong></div>
      <div><span>成长</span><strong>${esc(growth || '—')}</strong></div>
    </div>
    <p class="fineprint">${esc(locked)}，${esc(growth || '按成长档结算')}；${procText}${esc(stageText)}。估算条件：按开技后起算叠层、弹道即时到达、目标固定；外部附伤按本体触发计。</p>
  </section>`;
}

function partIntervalFrames(result, part) {
  const composition = result.facts?.composition;
  if (composition?.timing !== 'waves') return null;
  return composition.parts?.find(item => item.id === part.id)?.intervalFrames ?? null;
}

function partExecutions(result, part) {
  return (result.executions ?? []).filter((row) => row.partId === part.id);
}

function renderCompositionParts(result, view) {
  const parts = compositionParts(result);
  if (!parts) return '';
  const m = result.summary;
  const fixed = isFixedComposition(result);
  const waves = view.waves;
  const pendingInput = needsSkillTimeInput(view.output);
  const frameText = waves
    ? parts.map(part => `${part.name} ${partIntervalFrames(result, part) ?? '—'} 帧`).join(' / ')
    : '';
  const fixedTimed = fixed ? parts.filter(isTimedPart) : [];
  const fixedSingle = fixed ? parts.filter(part => !isTimedPart(part)) : [];
  const fixedNote = fixed
    ? [
      fixedTimed.length ? `${fixedTimed.map(part => esc(part.name)).join('、')}按轮数、秒数与自身 DPS 展示` : '',
      fixedSingle.length ? `${fixedSingle.map(part => esc(part.name)).join('、')}为独立单次，命中数、伤害类型与总伤按段显示` : '',
      pendingInput ? `整组 DPS 待输入，原持续段数值保留` : '',
    ].filter(Boolean).join('；')
    : '';
  return `<section class="card chart-card" id="composition-parts">
    <header class="section-head">
      <div>
        <span class="eyebrow">SKILL STAGES</span>
        <h2>${fixed ? '固定分段明细' : '技能阶段明细'}</h2>
        <p>${fixed
          ? `固定分段分别结算；${fixedNote}。持续攻击轮数按持续段统计，主指标为各段总伤相加的分段合计。`
          : `窗口按阶段分别结算；各段时长、${waves ? '有效波数与间隔帧数' : '轮数'}、命中数、攻击力、总伤与 DPS 独立列出，原结果保留前段参考与整窗合计。${waves ? `波次按固定 30 帧每秒结算，独立于攻速与 fps 设置（${esc(frameText)}）。` : ''}`}</p>
      </div>
      <span class="pill pill-neutral">${fixed ? '分段合计' : '窗口合计'} ${fmt(m.totalDamage)}</span>
    </header>
    <div class="attack-compare-grid">
      ${parts.map((part, index) => {
        const rows = partExecutions(result, part);
        const activeRows = rows.filter(row => (row.expectedCount ?? 0) > 0 || (row.total ?? 0) !== 0);
        const steps = activeRows.flatMap(executionTraceSteps).filter((step, stepIndex, list) => {
          const key = step.id ?? step;
          return list.findIndex(item => (item.id ?? item) === key) === stepIndex;
        });
        const frame = partIntervalFrames(result, part);
        const timed = !fixed || isTimedPart(part);
        const typeLabel = damageTypeLabel(part.damageType);
        const fixedPill = timed
          ? `${esc(typeLabel)} · ${fmt(part.duration, 2)} 秒`
          : `${esc(typeLabel)} · 单次`;
        const partDps = part.dps == null || !(part.duration > 0) ? (pendingInput ? '待输入' : '—') : fmt(part.dps);
        const fixedValues = timed
          ? `<div><span>时长</span><strong>${fmt(part.duration, 2)} 秒</strong></div>
             <div><span>轮数 · 命中数</span><strong>${fmt(part.attackRounds, 0)} 轮 · ${fmt(part.hitCount, 0)} 次</strong></div>
             <div><span>最终攻击力</span><strong>${fmt(part.finalAtk)}</strong></div>
             <div><span>每轮合计</span><strong>${fmt(part.roundDamage)}</strong></div>
             <div><span>总伤</span><strong>${fmt(part.totalDamage)}</strong></div>
             <div><span>本段 DPS</span><strong>${partDps}</strong></div>`
          : `<div><span>伤害类型</span><strong>${esc(typeLabel)}</strong></div>
             <div><span>命中数</span><strong>${fmt(part.hitCount, 0)} 次</strong></div>
             <div><span>最终攻击力</span><strong>${fmt(part.finalAtk)}</strong></div>
             <div><span>总伤</span><strong>${fmt(part.totalDamage)}</strong></div>`;
        return `<article class="attack-compare-item${index === parts.length - 1 ? ' is-skill' : ''}" data-part="${esc(part.id)}">
          <div class="attack-compare-head">
            <div>
              <span class="eyebrow">STAGE ${String(index + 1).padStart(2, '0')}</span>
              <h3>${esc(part.name)}</h3>
            </div>
            <span class="pill pill-neutral">${fixed ? fixedPill : `${fmt(part.duration, 2)} 秒${waves && frame != null ? ` · ${esc(frame)} 帧` : ''}`}</span>
          </div>
          <div class="attack-compare-values">
            ${fixed ? fixedValues : `<div><span>时长</span><strong>${fmt(part.duration, 2)} 秒</strong></div>
            <div><span>${waves ? '波数' : '轮数'} · 命中数</span><strong>${fmt(part.attackRounds, 0)} ${waves ? '波' : '轮'} · ${fmt(part.hitCount, 0)} 次</strong></div>
            ${waves && frame != null ? `<div><span>波次间隔</span><strong>${esc(frame)} 帧</strong></div>` : ''}
            <div><span>最终攻击力</span><strong>${fmt(part.finalAtk)}</strong></div>
            <div><span>${waves ? '每波合计' : '每轮合计'}</span><strong>${fmt(part.roundDamage)}</strong></div>
            <div><span>总伤</span><strong>${fmt(part.totalDamage)}</strong></div>
            <div><span>DPS</span><strong>${fmt(part.dps)}</strong></div>`}
          </div>
          <details class="execution-detail" data-part-trace="${esc(part.id)}">
            <summary>展开计算步骤 · ${esc(part.name)}</summary>
            ${activeRows.length ? `<p>${activeRows.map(row => `${esc(row.name)} · 单段 ${fmt(row.singleDamage)} × ${fmt(row.expectedCount, 4)} = ${fmt(row.total)}`).join('；')}</p>` : ''}
            ${steps.length ? `<ol class="trace-list">${steps.map(renderTraceStep).join('')}</ol>` : `<p class="fineprint">${activeRows.length ? '该阶段没有可展开的计算步骤。' : '该阶段在窗口内没有命中，暂无计算步骤。'}</p>`}
          </details>
        </article>`;
      }).join('')}
    </div>
  </section>`;
}

function renderHero(result, state, adapter, warnings = [], view) {
  const m = result.summary;
  const skillOutput = view.output;
  const permanent = view.permanent;
  const triggerDamage = permanent ? view.triggerDamage : null;
  const permanentImpact = view.permanentImpact;
  const moduleMetric = view.moduleMetric;
  const pendingInput = needsSkillTimeInput(skillOutput);
  const independentReference = isIndependentSkillReference(result);
  const outputNote = skillOutput ? skillOutputNotes(skillOutput, permanent) : '';
  const stableRound = view.stableRound;
  const isWindow = m.measure === 'window';
  const droneReference = Boolean(view.droneReference);
  const parts = compositionParts(result);
  const fixed = isFixedComposition(result);
  const waves = view.waves;
  const stagedWindow = Array.isArray(m.stages) && !waves && !parts && !m.drones;
  const roundWord = waves ? '波' : '轮';
  const metric = view.metric;
  const metricLabel = typeof metric?.label === 'string' && metric.label.trim() ? metric.label : '';
  const metricValue = metric?.value != null && Number.isFinite(metric.value) ? metric.value : null;
  const metricUnit = metric?.unit ?? '';
  const fallbackLabel = bodyMetricLabel(waveText(fixed ? '分段合计' : m.primary.label, waves), droneReference);
  const primaryLabel = bodyMetricLabel(waveText(metricLabel || fallbackLabel, waves), droneReference);
  let primaryUnit = metricUnit;
  let primaryDisplay;
  if (metricValue !== null) {
    primaryDisplay = fmt(metricValue);
    if (!primaryUnit) primaryUnit = fixed ? '伤害' : isWindow ? 'DPS' : '伤害';
  } else if (skillOutput) {
    primaryDisplay = independentReference ? '不适用' : pendingInput ? '待输入' : '待补';
    primaryUnit = '';
  } else {
    primaryDisplay = '—';
    primaryUnit = '';
  }
  const metricMissing = Boolean(skillOutput && metricValue === null);
  const outputTimeWord = skillOutput ? skillOutputTimeLabel(skillOutput, '完整周期') : '';
  const outputSeconds = skillOutput && Number.isFinite(skillOutput.seconds) ? skillOutput.seconds : null;
  const outputTotal = skillOutput && Number.isFinite(skillOutput.totalDamage) ? skillOutput.totalDamage : null;
  const outputTotalText = !skillOutput ? ''
    : independentReference ? '不适用'
      : outputTotal !== null ? fmt(outputTotal)
        : pendingInput ? '待输入' : '待补';
  const outputTimeSub = !skillOutput ? ''
    : independentReference ? '本体总伤/DPS 不适用'
      : outputSeconds !== null ? `${outputTimeWord} ${fmt(outputSeconds, 2)} 秒${droneReference ? ' · 仅计本体' : ''}`
        : pendingInput ? `${outputTimeWord}待输入`
          : droneReference ? '仅计本体' : '技能输出方式';
  const outputHeroSub = !skillOutput || permanent || fixed || isWindow && waves
    || (skillOutput?.type === 'duration' && metricValue !== null && Number.isFinite(skillOutput.dps)
      && isWindow && !parts && !m.drones && !result.facts?.aftershocks && !m.stages
      && !m.tickOnly && !m.singleCast && !m.independentOnly && !result.facts?.counter
      && !result.facts?.subject && !result.facts?.basis
      && !['impact', 'tick', 'shot'].includes(result.facts?.primaryUnit))
    ? ''
    : independentReference ? '本体总伤/DPS 不适用'
      : outputSeconds !== null
        ? droneReference
          ? `${outputTimeWord} ${fmt(outputSeconds, 2)} 秒 · 本体命中 ${fmt(m.hitCount ?? m.hitsPerAttack * m.attackRounds, 0)} 次${outputTotal !== null ? ` · 本体总伤 ${fmt(outputTotal)}` : ''}`
          : `${outputTimeWord} ${fmt(outputSeconds, 2)} 秒${outputTotal !== null ? ` · 总伤 ${fmt(outputTotal)}` : ''}`
        : pendingInput
          ? `${outputTimeWord}待输入${outputTotal !== null ? ` · ${droneReference ? '本体总伤' : '总伤'} ${fmt(outputTotal)}` : ''}`
          : '';
  const waveFrames = waves && parts
    ? parts.map(part => `${part.name} ${partIntervalFrames(result, part) ?? '—'} 帧`).join(' / ')
    : '';
  const { hit, round, rows, byRound } = view.damage;
  const roundText = round == null ? '—' : fmt(round);
  const permanentReference = permanentImpact ? (m.scenarioDamage ?? m.castDamage ?? m.roundDamage) : round;
  const durationTimeWord = effectiveAttackTimeLabel(skillOutput) || '完整时长';
  const multiple = rows.length > 0;
  const fixedTypes = fixed ? [...new Set((parts ?? []).map(part => damageTypeLabel(part.damageType)).filter(Boolean))] : [];
  const typeLabel = fixed
    ? (fixedTypes.length ? fixedTypes.join(' / ') : DAMAGE_TYPE_LABELS[m.damageType] ?? m.damageType)
    : DAMAGE_TYPE_LABELS[m.damageType] ?? m.damageType;
  const tags = [
    `<span class="pill pill-type">${fixed ? `${esc(typeLabel)}伤害` : multiple ? `主伤 · ${esc(typeLabel)}` : `${esc(typeLabel)}伤害`}</span>`,
    ...(skillOutput ? [`<span class="pill pill-mode">${esc(skillOutputLabel(skillOutput))}</span>`] : []),
    ...(droneReference ? ['<span class="pill pill-mode">仅计本体</span>'] : []),
    `<span class="pill pill-mode">${esc(adapter.name)}</span>`,
  ];
  if (m.isMinimum) tags.push(`<span class="pill pill-warn">${multiple ? '主伤' : ''}触发 5% 保底</span>`);
  if (m.hookApplied) tags.push('<span class="pill pill-warn">模式规则已生效</span>');

  let kpis;
  if (permanent) {
    const intervalText = m.actualInterval != null && Number.isFinite(m.actualInterval) ? fmt(m.actualInterval, 3) : '—';
    const frameSub = m.frames != null && m.fps != null ? `${m.frames} 帧 @ ${m.fps} fps` : '实际攻击间隔';
    kpis = [
      permanentImpact
        ? { label: '原反伤参考', value: fmt(permanentReference), sub: '按填写的受击次数结算' }
        : stableRound !== null
        ? { label: '稳定每轮', value: fmt(stableRound), sub: '稳定 DPS × 攻击间隔' }
        : triggerDamage
        ? { label: '主击伤害', value: roundText, sub: `${m.hitsPerAttack} 段 / ${roundWord}` }
        : { label: '每轮合计', value: roundText, sub: `${m.hitsPerAttack} 段 / ${roundWord}` },
      { label: '攻击间隔', value: intervalText, unit: intervalText === '—' ? '' : 's', sub: frameSub },
      { label: '最终攻击力', value: fmt(m.finalAtk), sub: '综合属性计算后' },
      { label: '结算攻速', value: fmt(m.aspd, 1), sub: '攻速修正后' },
    ];
  } else if (fixed) {
    const timedParts = (parts ?? []).filter(isTimedPart);
    const leadPart = timedParts[0] ?? null;
    const leadDps = leadPart && leadPart.dps != null && leadPart.duration > 0 ? fmt(leadPart.dps) : '—';
    kpis = [
      { label: '分段合计', value: skillOutput ? outputTotalText : fmt(m.totalDamage), sub: `${parts.length} 段 · 共 ${fmt(m.hitCount, 0)} 次主击命中` },
      { label: '持续攻击', value: fmt(m.attackRounds, 0), unit: '轮', sub: `共 ${fmt(m.hitCount, 0)} 次命中 · 开场与收尾按单次结算` },
      { label: '持续段最终攻击力', value: fmt(leadPart?.finalAtk ?? m.finalAtk), sub: '各段攻击力见阶段明细' },
      pendingInput
        ? { label: skillOutputDpsLabel(skillOutput), value: '待输入', sub: `${outputTimeWord || durationTimeWord}待输入${outputTotal !== null ? ` · 总伤 ${fmt(outputTotal)}` : ''}` }
        : m.dps != null
        ? { label: '整组 DPS', value: fmt(skillOutput && Number.isFinite(skillOutput.dps) ? skillOutput.dps : m.dps), sub: `${outputSeconds !== null ? fmt(outputSeconds, 2) : fmt(m.windowDuration, 2)} 秒 · ${fmt(m.attackRounds, 0)} 轮` }
        : leadPart
          ? { label: `${leadPart.name} DPS`, value: leadDps, sub: `${fmt(leadPart.duration, 2)} 秒 · ${fmt(leadPart.attackRounds, 0)} 轮` }
          : { label: '持续段 DPS', value: '—', sub: '各持续段分别结算' },
    ];
  } else if (isWindow) {
    const timingKpi = waves
      ? { label: '波次间隔', value: waveFrames || '—', sub: '固定 30 帧每秒 · 独立于攻速与 fps 设置' }
      : { label: parts ? '首段实际间隔' : m.stages ? '初始间隔' : '实际间隔', value: fmt(m.actualInterval, 3), unit: 's', sub: `${m.frames} 帧 @ ${m.fps} fps` };
    const totalKpi = skillOutput
      ? {
        label: droneReference ? '本体总伤' : skillOutput.type === 'ammo' ? '整匣总伤' : skillOutput.type === 'single' ? '本次伤害' : '窗口总伤',
        value: outputTotalText,
        sub: outputTimeSub,
      }
      : {
        label: droneReference ? '本体总伤' : '窗口总伤',
        value: fmt(m.totalDamage),
        sub: droneReference
          ? `${fmt(m.windowDuration, 2)} 秒 · ${m.attackRounds} ${roundWord} · 本体命中 ${fmt(m.hitCount ?? m.attackRounds * m.hitsPerAttack, 0)} 次`
          : `${m.attackRounds} ${roundWord} · ${m.hitCount} 次${multiple ? '主伤' : ''}命中`,
      };
    const singleLabel = parts ? '首段单段' : m.stages ? '初始主击' : multiple ? '主伤单段' : '单段伤害';
    const singleSub = stagedWindow ? `首轮合计 ${roundText}` : `${m.hitsPerAttack} 段 / ${roundWord}`;
    kpis = [
      { label: bodyMetricLabel(singleLabel, droneReference), value: fmt(m.finalDamage), sub: singleSub },
      totalKpi,
      { label: parts ? '首段最终攻击力' : '最终攻击力', value: fmt(m.finalAtk), sub: '综合属性计算后' },
      timingKpi,
    ];
  } else {
    const reductionLabel = m.damageType === 'physical'
      ? '有效防御'
      : m.damageType === 'arts'
        ? '有效法抗'
        : m.damageType === 'elemental'
          ? '有效元素抗性'
          : '防御 / 法抗';
    kpis = [
      { label: '最终攻击力', value: fmt(m.finalAtk), sub: '综合属性计算后' },
      m.proc ? {label:bodyMetricLabel('主击期望', droneReference),value:fmt(m.finalDamage),sub:`${fmt(m.proc.chance*100)}% 概率 ×${fmt(m.proc.scale)}`} : multiple ? { label: bodyMetricLabel('主伤单段', droneReference), value: fmt(m.finalDamage), sub: '附伤单独结算' } : { label: bodyMetricLabel('基本伤害', droneReference), value: fmt(m.basicDamage), sub: '× 攻击力倍率 + 附加攻击力' },
      { label: multiple ? `主伤 · ${reductionLabel}` : reductionLabel, value: m.damageType === 'true' ? '无视' : fmt(m.damageType === 'physical' ? m.effectiveDefense : m.damageType === 'arts' ? m.effectiveRes : m.effectiveElemRes), sub: m.isMinimum ? '触发 5% 保底' : m.damageType === 'elemental' ? '按元素抗性结算' : '用于抗性结算' },
      m.skillHits ? { label: '技能本体', value: fmt(m.skillDamage), sub: `${m.skillHits} 段 · 外部附伤单独结算` } : { label: bodyMetricLabel(result.facts?.primaryUnit?'所选段合计':waveText('每轮合计', waves), droneReference), value: roundText, sub: multiple ? '含全部附伤' : `${m.hitsPerAttack} 段` },
    ];
  }

  if(!permanent && result.facts?.basis) {
    const b=result.facts.basis;
    kpis[0]={label:b.label,value:fmt(b.value,4),sub:b.bonus?`技能防御力 +${b.bonus}%`:'输入的基础数值'};
    kpis[1]={label:'基本伤害',value:fmt(m.basicDamage),sub:`技能系数 ×${b.scale}`};
  }
  const normal = result.facts?.skillId === 'normal';
  if (!permanent && m.independentOnly) {
    kpis[0] = { label: '单跳基础伤害', value: fmt(m.basicDamage), sub: '固定元素伤害' };
    kpis[1] = { label: '单跳伤害', value: fmt(m.finalDamage), sub: '已结算抗性与修正' };
  }
  if (!permanent && moduleMetric) kpis[3] = { label: moduleMetric.label, value: fmt(moduleMetric.row.total), sub: `${fmt(moduleMetric.row.singleDamage)} × ${moduleMetric.row.expectedCount} ${moduleMetric.unit}` };
  const primarySub = fixed
    ? `持续攻击 ${fmt(m.attackRounds, 0)} 轮 · 共 ${fmt(m.hitCount, 0)} 次命中`
    : isWindow
    ? parts ? `${fmt(m.windowDuration, 2)} 秒窗口 · ${parts.length} 个阶段分别结算 · 共 ${fmt(m.attackRounds, 0)} ${roundWord} / ${fmt(m.hitCount, 0)} 次命中`
    : m.drones ? `${m.attackRounds} 轮 · 本体命中 ${fmt(m.hitCount ?? m.attackRounds * m.hitsPerAttack, 0)} 次`
    : result.facts.aftershocks ? `${m.attackRounds} 轮 · 每轮 ${m.hitsPerAttack} 段主击和 ${result.facts.aftershocks} 次余震 · 技能本体共 ${m.skillHits} 段`
    : m.stages ? `${fmt(m.windowDuration)} 秒 · ${m.attackRounds} 轮 · ${m.hitCount} 段主击 · 各阶段分别结算` : `${fmt(m.windowDuration, 2)} 秒窗口内 · ${m.attackRounds} 轮 × ${m.hitsPerAttack} 段 = ${m.hitCount} 次${multiple ? '主伤命中 · 总伤含附伤' : '命中'}`
    : normal ? `一次普攻 · ${m.hitsPerAttack} 段主击 · 每轮合计 ${roundText}`
    : m.drones ? `本体单次命中 · ${m.hitsPerAttack} 段主击 · 本轮合计 ${roundText}` : m.tickOnly && !m.singleCast ? '单目标 · 只算一次周期伤害' : m.singleCast ? `单目标 · 技能 ${m.skillHits ?? m.hitsPerAttack} 段${result.damageComponents?.length ? ' · 合计含附伤' : ''}`
    : result.facts?.primaryUnit ? `所选 ${m.hitsPerAttack} 段合计 ${roundText}${multiple?'（含附伤）':''}`
    : multiple ? `每轮 ${m.hitsPerAttack} 段主伤 · ${byRound ? '按轮触发的附伤计入每轮合计，DPH 含随该次命中触发的附伤' : 'DPH 含随该次命中触发的附伤'}`
    : `每轮 ${m.hitsPerAttack} 段 · 本轮合计 ${roundText} · 只计算单次命中的全部乘区`;
  const primarySubText = waveText(primarySub, waves);

  const permanentSub = permanentImpact
    ? [
      `反伤合计 ${fmt(permanentReference)}（按填写的受击次数）`,
      outputNote ? `技能备注：${outputNote}` : '技能备注见计算边界',
    ].join(' · ')
    : stableRound !== null
    ? [`稳定每轮 ${fmt(stableRound)}`, `间隔 ${fmt(m.actualInterval, 3)} 秒`].join(' · ')
    : triggerDamage
    ? [
      `主击合计 ${roundText}`,
      m.actualInterval != null && Number.isFinite(m.actualInterval) ? `间隔 ${fmt(m.actualInterval, 3)} 秒` : '',
    ].filter(Boolean).join(' · ')
    : [
      `${m.hitsPerAttack} 段 / ${roundWord}`,
      `每轮合计 ${roundText}`,
      m.actualInterval != null && Number.isFinite(m.actualInterval) ? `间隔 ${fmt(m.actualInterval, 3)} 秒` : '',
    ].filter(Boolean).join(' · ');
  const durationInput = Array.isArray(skillOutput?.inputs)
    ? skillOutput.inputs.find(input => typeof input?.key === 'string' && input.key.endsWith(':durationSeconds'))
    : null;
  const manualDuration = m.dps == null && skillOutput?.seconds != null && Number(durationInput?.value) > 0;
  const fixedDpsNote = manualDuration
    ? `补录${durationTimeWord} ${fmt(skillOutput.seconds, 2)} 秒；技能总伤 ${skillOutputNumber(skillOutput.totalDamage)}，${skillOutputDpsLabel(skillOutput)} ${skillOutputNumber(skillOutput.dps)}；各持续段原值保留在分段明细。`
    : pendingInput
    ? `${durationTimeWord}待输入；技能总伤 ${skillOutputNumber(skillOutput.totalDamage, 2, true)} 已计，${skillOutputDpsLabel(skillOutput)} 待输入；各持续段原值保留在分段明细。`
    : m.dps == null
    ? `整组含开场或收尾单次、${durationTimeWord}未知，只列各持续段 DPS。`
    : `整组 DPS ${fmt(m.dps)}（持续段合计 ${fmt(m.windowDuration, 2)} 秒），各持续段 DPS 分别列出。`;
  const baseFoot = fixed
    ? `固定分段：持续段按时间算轮（${m.firstHit === 'immediate' ? '立即命中' : '间隔后首击'}，段内统计从段起点到结束前的命中（左闭右开）并重新计时）；开场与收尾为独立单次，随击附伤按持续段命中触发；持续攻击轮数按持续段统计；${fixedDpsNote}`
    : isWindow
    ? waves
      ? `首波：${m.firstHit === 'immediate' ? '各阶段起点' : '一个周期后'} · 统计从窗口起点到结束前的命中（左闭右开） · 波次按固定 30 帧每秒结算，独立于攻速与 fps 设置`
      : `首击：${m.firstHit === 'immediate' ? '立即命中' : '一个间隔后'} · 统计从窗口起点到结束前的命中（左闭右开） · 逻辑帧率 ${m.fps} fps`
    : waves ? '只计算所选波次的首次主击。'
    : normal ? '普攻按自身基础结算；独立触发伤害按填写的次数单独统计。'
    : skillOutput?.type === 'single'
      ? (!Number.isFinite(skillOutput.totalDamage)
        ? '本次伤害待补，仅保留单段或情景参考，具体原因见上方技能输出说明。'
        : isSingleNoCycle(skillOutput) ? '仅计算本次释放的伤害。' : '循环 DPS 包含普攻和强化攻击。')
    : (result.facts?.primaryUnit || m.tickOnly) && !m.singleCast ? '仅计算所选伤害段，保留单段与逐击扣抗过程。'
    : m.singleCast ? '仅计算一次释放的伤害与逐击扣抗过程。' : '单次命中模式会保留单段伤害与逐击扣抗过程；切换到「技能窗口 DPS」可查看窗口轮数、命中次数与 DPS。';
  const baseFootText = permanent
    ? permanentImpact
      ? `永续反伤类技能按最终形态给出稳定 DPS；反伤按填写的受击次数单独结算。${outputNote ? ` ${outputNote}` : ''}`
      : triggerDamage
      ? outputNote
      : `永续技能按最终形态计算稳定 DPS；每轮伤害与攻击间隔、逐击扣抗过程与提示逐项列出。${outputNote ? ` ${outputNote}` : ''}`
    : `${baseFoot}${outputNote ? ` ${outputNote}` : ''}`;
  const foot = droneReference
    ? `${baseFootText} 总伤、命中次数和 DPS 只统计干员本体。`
    : baseFootText;

  const windowHeroSub = waves
    ? `固定 30 帧/秒 · ${m.attackRounds} 波 · 命中 ${m.hitCount} 次`
    : parts
      ? `${fmt(m.windowDuration, 2)} 秒窗口 · ${parts.length} 个阶段分别结算 · ${m.attackRounds} ${roundWord} / ${m.hitCount} 次命中`
      : m.drones
        ? `${fmt(m.windowDuration, 2)} 秒窗口 · ${m.attackRounds} 轮 × ${m.hitsPerAttack} 段 = 本体命中 ${fmt(m.hitCount ?? m.attackRounds * m.hitsPerAttack, 0)} 次`
        : stagedWindow
          ? `${fmt(m.windowDuration, 2)} 秒窗口 · ${m.attackRounds} 轮 · ${fmt(m.hitCount, 0)} 次命中`
        : `${fmt(m.windowDuration, 2)} 秒窗口 · ${m.attackRounds} 轮 × ${m.hitsPerAttack} 段 = ${m.hitCount} 次命中`;
  const ammoPartial = skillOutput?.type === 'ammo' && metricMissing && !pendingInput && !independentReference
    && view.partialAmmo;
  const selectedCount = [result.summary?.castRounds, result.facts?.castRounds]
    .find(value => Number.isFinite(value));
  const ammoPartialLabel = Number.isFinite(selectedCount)
    ? `仅计所选 ${fmt(selectedCount, 0)} 次` : '仅计所选次数';
  const missingReferenceSub = metricMissing && !pendingInput && !independentReference && skillOutput
    ? skillOutput.type === 'ammo'
      ? `${ammoPartial ? ammoPartialLabel : '当前列出单次参考'}，整匣总伤与 DPS 待补；原因见详情`
      : skillOutput.type === 'single'
        ? '当前列出单次参考，完整释放待补；原因见详情'
        : '当前列出参考值，完整输出待补；原因见详情'
    : '';
  const moduleSubText = moduleMetric
    ? m.independentOnly
      ? `停止攻击 · ${moduleMetric.row.name} ${moduleMetric.row.expectedCount} ${moduleMetric.unit}`
      : moduleMetric.role === 'counter'
        ? `${result.facts.primaryTrigger ? '技能反伤' : `所选攻击 ${roundText}`} · 受击 ${moduleMetric.row.expectedCount} ${moduleMetric.unit} · 含模组反伤`
        : moduleMetric.role === 'tick'
          ? `主击 ${roundText} · 凋亡爆发 ${moduleMetric.row.expectedCount} ${moduleMetric.unit} · 模组附伤 ${fmt(moduleMetric.row.total)}`
          : ''
    : '';
  const heroSubText = permanent
    ? permanentImpact
      ? `反伤合计 ${fmt(permanentReference)}（按填写的受击次数） · 技能备注见详情`
      : stableRound !== null
        ? `稳定每轮 ${fmt(stableRound)} · 间隔 ${fmt(m.actualInterval, 3)} 秒`
        : triggerDamage
          ? [
            `主击合计 ${roundText}`,
            m.actualInterval != null && Number.isFinite(m.actualInterval) ? `间隔 ${fmt(m.actualInterval, 3)} 秒` : '',
          ].filter(Boolean).join(' · ')
          : [
            `${m.hitsPerAttack} 段 / ${roundWord}`,
            `每轮合计 ${roundText}`,
            m.actualInterval != null && Number.isFinite(m.actualInterval) ? `间隔 ${fmt(m.actualInterval, 3)} 秒` : '',
          ].filter(Boolean).join(' · ')
    : m.independentOnly
      ? moduleSubText
      : fixed
        ? primarySubText
        : moduleMetric
          ? moduleSubText
          : outputHeroSub || missingReferenceSub || (isWindow ? windowHeroSub : primarySubText);

  const coverage = result.coverage;
  const statusPills = [];
  if (coverage?.label) statusPills.push(`<span class="pill pill-neutral">${esc(coverage.label)}</span>`);
  if (coverage?.manual) statusPills.push('<span class="pill pill-warn">手动参数</span>');
  const statusNote = independentReference && skillOutput
    ? '本体总伤/DPS 不适用'
    : pendingInput
      ? `${durationTimeWord}待输入`
      : metricMissing
        ? (skillOutput?.type === 'single' ? '本次伤害待补' : skillOutput?.type === 'ammo' ? `${ammoPartial ? ammoPartialLabel : '仅单次参考'} · 整匣总伤待补` : `${primaryLabel}待补`)
        : '';
  if (statusNote) {
    const warn = metricMissing && !independentReference && !pendingInput;
    statusPills.push(`<span class="pill ${warn ? 'pill-warn' : 'pill-neutral'}">${esc(statusNote)}</span>`);
  }
  const criticalWarning = /(?:执行失败|未找到|没有命中|最终攻击力为 0|已按|钳制|待输入)/;
  const heroWarnings = warnings.filter(item => {
    if (typeof item !== 'string') return false;
    const text = item.trim();
    if (!text) return false;
    return text.length <= 20 || (text.length <= 48 && criticalWarning.test(text));
  });
  const warningPreview = heroWarnings.length
    ? `${heroWarnings.slice(0, 2).join('；')}${heroWarnings.length > 2 ? `；等 ${heroWarnings.length} 项` : ''}`
    : '';
  const manualInputs = skillOutput ? renderSkillOutputInputs(skillOutput, 'ux-input') : '';
  const fullSubText = permanent ? permanentSub : primarySubText;
  const detailSummary = fullSubText && fullSubText !== heroSubText
    ? `<p class="ux-detail-summary">${esc(fullSubText)}</p>`
    : '';
  const legacyLabel = bodyMetricLabel(waveText(String(m.primary?.label ?? ''), waves), droneReference);
  const legacyValue = m.primary?.value;
  const legacyUnit = /DPS/i.test(legacyLabel) ? 'DPS' : '伤害';
  const currentUnit = metricUnit || primaryUnit;
  const legacySameMetric = metricValue !== null && Number.isFinite(legacyValue)
    && legacyUnit === currentUnit
    && Math.abs(legacyValue - metricValue) <= Math.max(1, Math.abs(metricValue), Math.abs(legacyValue)) * 1e-9;
  const legacyReference = skillOutput && (legacyLabel || legacyValue != null) && !legacySameMetric
    ? `<p class="ux-legacy-reference"><span>其他计算结果</span> ${esc(legacyLabel)} <strong>${esc(fmt(legacyValue))}</strong>（仅供对照）</p>`
    : '';

  return {
    html: `<section class="result-hero">
      <div class="ux-name">${esc(result.operatorName ?? '')} · ${esc(result.skillName ?? '')}</div>
      <div class="hero-top">
        <span class="eyebrow">计算结果</span>
        <div class="hero-tags">${tags.join('')}</div>
      </div>
      <div class="hero-main">
        <div class="hero-primary">
          <span class="hero-label">${esc(primaryLabel)}</span>
          <div class="hero-number">${esc(primaryDisplay)}<span class="hero-unit">${esc(primaryUnit)}</span></div>
          <p class="hero-sub">${esc(heroSubText)}</p>
        </div>
        ${triggerDamage ? `<div class="hero-primary">
          <span class="hero-label">${esc(triggerDamage.label)}</span>
          <div class="hero-number">${esc(fmt(triggerDamage.value))}<span class="hero-unit">伤害</span></div>
          <p class="hero-sub">独立触发 ${esc(triggerCountText(triggerDamage))} · 独立触发伤害按填写的次数单独统计</p>
        </div>` : ''}
      </div>
      <div class="kpi-grid">${kpis.map(renderKpi).join('')}</div>
      <div class="ux-status">
        <div class="ux-status-line">${statusPills.join('')}</div>
        ${warningPreview ? `<p class="ux-status-warn">${esc(warningPreview)}</p>` : ''}
      </div>
      ${manualInputs ? `<div class="ux-manual">${manualInputs}</div>` : ''}
      <div class="lab-buttons"><button type="button" class="btn btn-primary small" data-action="share-image">分享图片</button><button type="button" class="btn btn-ghost small" data-action="pin">固定当前结果</button><button type="button" class="btn btn-ghost small" data-action="ux-details">查看详情</button></div>
    </section>`,
    coverage: coverageForDisplay(result, state, permanent),
    foot,
    detailSummary,
    legacyReference,
  };
}

function renderComposition(result, view) {
  const m = result.summary;
  const droneReference = Boolean(view.droneReference);
  const parts = compositionParts(result);
  const { permanent, waves, permanentImpact, stableRound, roundRowId, roundName = '额外伤害' } = view;
  const triggerDamage = permanent ? view.triggerDamage : null;
  const { rows, round, byRound } = view.damage;
  const permanentReference = permanentImpact ? (m.scenarioDamage ?? m.castDamage ?? m.roundDamage) : null;
  const visibleRows = rows.length ? rows : stableRound !== null ? result.executions ?? [] : [];
  if (!visibleRows.length) return '';
  const secondRows = permanent
    ? visibleRows.filter(row => view.rowUnit(row) === 'second')
    : [];
  const windowed = m.measure === 'window' && !permanent;
  const fixed = isFixedComposition(result);
  const cycle = m.stages?.some(stage => stage.cycle != null);
  const roundRows = permanent
    ? visibleRows.filter(row => row.trigger !== 'explicitCount' || secondRows.includes(row))
    : visibleRows;
  const independentRows = permanent
    ? visibleRows.filter(row => row.trigger === 'explicitCount' && !secondRows.includes(row))
    : [];
  const roundRow = stableRound !== null && roundRowId != null
    ? visibleRows.find(row => row.id === roundRowId && (row.expectedCount ?? 0) > 0) ?? null
    : null;
  const shownRows = roundRow ? [...roundRows, roundRow] : roundRows;
  const otherIndependentRows = independentRows.filter(row => row !== roundRow);
  const rowTotalOf = row => row === roundRow ? row.total : permanent ? permanentRowTotal(row, m) : row.total;
  const detailTotal = shownRows.reduce((sum, row) => {
    const value = rowTotalOf(row);
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);
  const roundSelected = stableRound !== null && Number.isFinite(detailTotal)
    && Math.abs(detailTotal - stableRound) > 1e-6 * Math.max(1, Math.abs(stableRound));
  const total = roundSelected
    ? detailTotal
    : stableRound !== null
    ? stableRound
    : permanent
      ? (permanentImpact ? (Number.isFinite(permanentReference) ? permanentReference : null) : round)
      : windowed ? m.totalDamage : m.scenarioDamage ?? m.castDamage ?? round;
  const totalText = total == null ? '—' : fmt(total);
  const triggers = { explicitCount: '独立次数', onHit: '按命中', onDamage: '按造成伤害',
    onAttack: permanentImpact ? '按触发' : waves ? '按波' : '按轮', onCast: '按释放',coordinated:'同目标成长' };
  const rowTriggerLabel = (row) => {
    const unit = view.rowUnit(row);
    if (unit === 'second') return '按秒';
    if (unit === 'trigger') return '按次触发';
    return row?.trigger === 'explicitCount' && triggerDamage ? '按次触发' : triggers[row?.trigger] ?? '';
  };
  return `<section class="card chart-card" id="damage-composition">
    <header class="section-head"><div><h2>伤害组成</h2>
      <p>${permanent
        ? permanentImpact
          ? '按填写的受击次数统计反伤'
          : stableRound !== null
          ? roundSelected
            ? '按所选轮统计各项贡献；重如沼泥首击增伤计入所选轮，稳定每轮按常规轮伤害统计'
            : '按每轮攻击统计各项贡献'
          : triggerDamage
          ? `按主击、按秒持续伤害与按次触发分别统计各项贡献；独立触发伤害按填写的次数单独统计${secondRows.length ? `，${secondRows.map(row => esc(row.name)).join('、')}按秒计入稳定 DPS` : ''}`
          : `按每轮攻击统计各项贡献${independentRows.length ? '；独立触发伤害按填写的次数单独统计' : ''}`
        : fixed ? '按固定分段统计各项贡献，持续攻击轮数按持续段统计，开场与收尾按单次结算' : windowed ? '按整个窗口统计各项贡献' : m.scenarioDamage != null ? '独立触发伤害按填写的次数单独统计' : m.singleCast ? '按一次释放统计各项贡献' : waveText('按一轮攻击统计各项贡献', waves)}${!fixed && byRound && !m.singleCast ? waveText('，按轮附伤计入每轮合计，DPH 含随该次命中触发的附伤', waves) : ''}${droneReference ? '；总伤、命中次数和 DPS 只统计干员本体' : ''}。</p></div>
      <span class="pill pill-neutral">${permanent
        ? permanentImpact ? `反伤合计 ${totalText}`
          : triggerDamage ? `独立触发 ${esc(triggerDamage.label)} ${fmt(triggerDamage.value)}（${esc(triggerCountText(triggerDamage))}）`
          : `${stableRound !== null ? (roundSelected ? '所选轮' : '稳定每轮') : waveText('每轮', waves)}合计 ${totalText}`
        : `${fixed ? '分段' : windowed ? (droneReference ? '本体窗口' : '窗口') : m.scenarioDamage != null ? '本次' : m.singleCast ? '一次释放' : waveText(droneReference ? '本体每轮' : '每轮', waves)}合计 ${totalText}`}</span>
    </header>
    <ol class="damage-parts">${shownRows.map((row, index) => {
      const rowTotal = rowTotalOf(row);
      const rowCount = row === roundRow ? row.expectedCount : permanent ? permanentRowCount(row, m) : row.expectedCount;
      const percentage = total > 0 ? rowTotal / total * 100 : 0;
      const type = DAMAGE_TYPE_LABELS[row.damageType];
      const label = parts ? row.name : row.kind === 'skill' ? row.name : index ? row.name || `附伤 ${index}` : '主伤';
      const primaryRow = row.kind === 'primary';
      const repeatRow = waves && view.rowUnit(row) === 'repeat';
      const triggerLabel = primaryRow ? '' : repeatRow ? '同波追加' : rowTriggerLabel(row);
      return `<li><div><b>${esc(label)}</b><span>${esc(type)}${index && triggerLabel ? ` · ${esc(triggerLabel)}` : ''}${row.probability < 1 ? ` · ${Number((row.probability * 100).toFixed(4))}% 触发` : ''}</span></div>
        <strong>${fmt(rowTotal)}</strong>
        <span>${row.singleDamage===null?'分阶段合计':`${fmt(row.singleDamage)} ×`} ${Number.isInteger(rowCount)?rowCount:`期望 ${fmt(rowCount,4)}`} 段</span><span>${total > 0 ? `${fmt(percentage, 1)}%` : '—'}</span>
        <div class="damage-track" aria-hidden="true"><i style="width:${percentage.toFixed(3)}%"></i></div></li>`;
      }).join('')}</ol>
    ${stableRound !== null
      ? (roundRow || otherIndependentRows.length)
        ? `<p class="fineprint">${[
          roundRow ? (roundSelected ? `${esc(roundName)}按独立触发单独统计` : `${esc(roundName)}计入稳定每轮`) : '',
          otherIndependentRows.length ? `${roundRow ? '其他' : ''}独立触发伤害按填写的次数单独统计：${otherIndependentRows.map(row => esc(row.name)).join('、')}` : '',
        ].filter(Boolean).join('；')}；各项伤害与触发次数见下方计算步骤。</p>`
        : ''
      : otherIndependentRows.length ? `<p class="fineprint">独立触发伤害按填写的次数单独统计：${otherIndependentRows.map(row => esc(row.name)).join('、')}；各项伤害与触发次数见下方计算步骤。</p>` : ''}
    ${triggerDamage ? `<p class="fineprint">独立触发伤害按填写的次数单独统计${secondRows.length ? `；${secondRows.map(row => esc(row.name)).join('、')}按秒计入稳定 DPS` : ''}。</p>` : ''}
    ${shownRows.filter((row, index) => cycle ? row.stages?.spans?.length : index > 0).map(row => renderExecution(permanent && !cycle && !permanentImpact ? {
      ...row,
      total: row === roundRow ? row.total : permanentRowTotal(row, m),
      expectedCount: row === roundRow ? row.expectedCount : permanentRowCount(row, m),
      ...(row.trigger !== 'explicitCount' && row.triggerCount != null && m.attackRounds > 0 ? { triggerCount: row.triggerCount / m.attackRounds } : {}),
    } : row, cycle, rowTriggerLabel(row))).join('')}
    ${otherIndependentRows.map(row => renderExecution(row, cycle, rowTriggerLabel(row))).join('')}
  </section>`;
}

function renderNotices(result) {
  let html = '';
  if (result.warnings?.length) {
    html += `<div class="notice notice-warn" role="alert">
      ${icon('warning', 18)}
      <div><strong>提示与限制</strong><ul>${result.warnings.map((item) => `<li>${esc(item)}</li>`).join('')}</ul></div>
    </div>`;
  }
  if (result.notes?.length) {
    html += `<details class="notice notice-note">
      <summary>${icon('info', 16)} 模式说明与限制（${result.notes.length}）</summary>
      <ul>${result.notes.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>
    </details>`;
  }
  return html;
}

export function renderResultPanel(result, state, adapter) {
  const m = result.summary;
  const view = buildResultViewModel(result, state);
  const skillOutput = view.output;
  const permanent = view.permanent;
  const pendingInput = needsSkillTimeInput(skillOutput);
  const durationTimeWord = effectiveAttackTimeLabel(skillOutput) || '完整时长';
  const isWindow = m.measure === 'window';
  const parts = compositionParts(result);
  const fixed = isFixedComposition(result);
  const waves = view.waves;
  const roundWord = waves ? '波' : '轮';
  const payload = buildJsonPayload(result, state);
  const effectCount = result.effects.length;
  const rawSteps = calculationSteps(result).map(step => waveTraceStep(step, waves));
  const uniqueSteps = steps => {
    const seen = new Set();
    return steps.filter(step => {
      const key = step.id ?? step;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  const fixedTrace = fixed ? {
    id: 'window-summary', stage: '汇总',
    title: m.dps == null ? (pendingInput ? `分段合计（${durationTimeWord}待输入）` : '分段合计') : '分段合计 & 整组 DPS', tone: 'result',
    symbolic: m.dps == null
      ? (pendingInput ? `各段总伤相加（${durationTimeWord}与整组 DPS 待输入）` : '各段总伤相加（开场与收尾按单次结算伤害，秒数与 DPS 按持续段统计）')
      : '各段总伤相加 ÷ 持续段总时长',
    expression: `${parts.map(part => fmt(part.totalDamage)).join(' + ')} = ${fmt(m.totalDamage)}${m.dps == null ? '' : `\n${fmt(m.totalDamage)} ÷ ${fmt(m.windowDuration, 2)} 秒 = ${fmt(m.dps)} DPS`}`,
    value: m.totalDamage, valueText: fmt(m.totalDamage), unit: '总伤害', badge: '分段合计',
    chips: parts.map(part => isTimedPart(part)
      ? { label: part.name, value: `${fmt(part.duration, 2)} 秒 · ${fmt(part.attackRounds, 0)} 轮 · ${fmt(part.totalDamage)} 伤 · ${part.dps == null || !(part.duration > 0) ? (pendingInput ? '待输入' : '—') : `${fmt(part.dps)} DPS`}` }
      : { label: part.name, value: `单次 · ${fmt(part.hitCount, 0)} 次命中 · ${damageTypeLabel(part.damageType)} · ${fmt(part.totalDamage)} 伤` }),
  } : null;
  const permanentTrigger = permanent ? view.triggerDamage : null;
  const traceSteps = permanent
    ? uniqueSteps(rawSteps.map(step => sanitizePermanentStep(step, { triggerDamage: permanentTrigger, unit: view.stepUnit(step) })).filter(Boolean))
    : parts ? uniqueSteps([
    ...rawSteps.filter(step => step.id !== 'window-summary'),
    fixedTrace ?? {
      id: 'window-summary', stage: '汇总', title: '窗口总伤害 & DPS', tone: 'result',
      symbolic: '各阶段总伤之和 ÷ 窗口时长',
      expression: `${parts.map(part => fmt(part.totalDamage)).join(' + ')} = ${fmt(m.totalDamage)}\n${fmt(m.totalDamage)} ÷ ${fmt(m.windowDuration, 2)} 秒 = ${fmt(m.dps)} DPS`,
      value: m.totalDamage, valueText: fmt(m.totalDamage), unit: '总伤害', badge: '窗口汇总',
      chips: parts.map(part => {
        const frame = partIntervalFrames(result, part);
        return { label: part.name, value: `${fmt(part.duration, 2)} 秒 · ${fmt(part.attackRounds, 0)} ${roundWord}${waves && frame != null ? ` · ${frame} 帧` : ''} · ${fmt(part.totalDamage)} 伤 · ${fmt(part.dps)} DPS` };
      }),
    },
  ]) : rawSteps;
  const visibleWarnings = result.warnings.filter(w => !result.coverage?.missing.includes(w) && w !== result.coverage?.reason);
  const cleanNotice = item => {
    if (typeof item !== 'string') return item;
    return permanent ? sanitizePermanentCoverageText(item) : sanitizeCycleClaims(item);
  };
  const cleanWarnings = (result.warnings ?? []).map(cleanNotice).filter(item => typeof item === 'string' && item.trim());
  const notices = {
    ...result,
    warnings: visibleWarnings.map(cleanNotice).filter(item => typeof item === 'string' && item.trim()),
    notes: (result.notes ?? []).map(cleanNotice).filter(item => typeof item === 'string' && item.trim()),
  };
  const hero = renderHero(result, state, adapter, cleanWarnings, view);
  const skillOutputHtml = permanent ? '' : renderSkillOutputDetails(view, result);
  const compositionPartsHtml = permanent ? '' : renderCompositionParts(result, view);
  const curveHtml = renderResistanceCurve(result);
  const attackBreakdownHtml = renderAttackBreakdown(result);
  const compositionHtml = renderComposition(result, view);
  const droneReferenceHtml = renderDroneReference(view.droneReference, m.measure === 'window');
  const damagePathHtml = isWindow || m.independentOnly ? '' : `<section class="card chart-card" id="damage-path">
    <header class="section-head">
      <div>
        <span class="eyebrow">DAMAGE PATH</span>
        <h2>${m.proc ? '主击概率分支' : result.executions?.length > 1 ? '主伤单段路径' : '单段伤害路径'}</h2>
        <p>${result.facts?.basis ? '从输入的基础数值出发逐项计算到最终伤害。' : m.proc ? '两个分支各自扣抗、保底并限伤，再按概率加权。主击路径单独展示，附伤单独结算。' : m.skillHits ? '这里只展示首段，后续各段见下方计算过程。' : result.executions?.length > 1 ? '这里只展示主伤的计算过程，附加伤害已单独结算。' : '从最终攻击力到最终单段，逐项列出各乘区计算。'}</p>
      </div>
      <span class="pill pill-neutral">单次命中</span>
    </header>
    ${renderStageBars(result)}
  </section>`;
  const damageTargetId = [
    ['skill-output', skillOutputHtml],
    ['composition-parts', compositionPartsHtml],
    ['attack-compare', attackBreakdownHtml],
    ['damage-composition', compositionHtml],
    ['damage-path', damagePathHtml],
  ].find(([, html]) => Boolean(html))?.[0] ?? '';
  const navItems = [
    { label: '顶部概览', section: 'ux-detail-overview' },
    ...(damageTargetId ? [{ label: '伤害与属性', section: damageTargetId }] : []),
    ...(curveHtml ? [{ label: '曲线', section: 'resistance-curve-card' }] : []),
    { label: '计算步骤', section: 'ux-detail-trace' },
    { label: 'JSON', section: 'ux-detail-json' },
  ];
  const nav = `<nav class="ux-detail-nav" aria-label="详情分区导航">${navItems
    .map(item => `<button type="button" class="chip-btn" data-action="ux-detail-jump" data-ux-section="${item.section}">${item.label}</button>`)
    .join('')}</nav>`;

  return `<div class="result-stack">
    ${hero.html}
    <dialog class="ux-detail" aria-label="伤害详情">
      <header class="ux-detail-head">
        <div>
          <span class="eyebrow">RESULT DETAILS</span>
          <h2>${esc(result.operatorName ?? '')} · ${esc(result.skillName ?? '')}</h2>
        </div>
        <button type="button" class="btn btn-ghost small" data-action="ux-close">关闭</button>
      </header>
      ${nav}
      <div class="ux-detail-body">
        <section class="ux-detail-overview" id="ux-detail-overview" aria-label="状态与计算说明">
          ${hero.coverage}
          ${renderNotices(notices)}
          <p class="hero-foot">${esc(hero.foot)}</p>
          ${hero.detailSummary}
          ${hero.legacyReference}
        </section>
        ${skillOutputHtml}
        ${compositionPartsHtml}
        ${curveHtml}
        ${attackBreakdownHtml}
        ${compositionHtml}
        ${droneReferenceHtml}
        ${damagePathHtml}

        <section class="card trace-card" id="ux-detail-trace">
          <header class="section-head">
            <div>
              <span class="eyebrow">TRACE</span>
              <h2>计算过程</h2>
              <p>每一步都会列出公式、代入的数值和结果；用到的模块来源会注明在对应步骤里。</p>
            </div>
            <span class="pill pill-neutral">${traceSteps.length} 步</span>
          </header>
          <ol class="trace-list">${traceSteps.map((step, index) => renderTraceStep(step, index)).join('')}</ol>
        </section>

        <section class="card json-card" id="ux-detail-json">
          <details>
            <summary>
              <div>
                <span class="eyebrow">STRUCTURED OUTPUT</span>
                <h2>计算数据 · JSON</h2>
                <p>${result.modules.length} 个模块 · ${effectCount} 条效果生效 · ${payload.damageComponents.length} 项附伤 · 含计算结果与计算过程。</p>
              </div>
              <span class="json-toggle">${icon('code', 18)} 展开 / 收起</span>
            </summary>
            <div class="json-toolbar">
              <button type="button" class="btn btn-ghost small" data-action="copy-json">${icon('copy', 15)} 复制 JSON</button>
              <button type="button" class="btn btn-ghost small" data-action="download-json">下载记录</button>
              <span class="hint">schema: ${payload.schema} · 比例为小数、倍率为因子</span>
            </div>
            <pre class="json-block">${safeJsonForHtml(payload)}</pre>
          </details>
        </section>
      </div>
    </dialog>
  </div>`;
}
