import { fmt } from '../engine/format.js';
import { esc } from './html.js';
import { waveText } from './skill-output-text.js';

export function waveTraceStep(step, waves) {
  if (!waves) return step;
  const out = { ...step };
  for (const key of ['stage', 'title', 'symbolic', 'expression', 'valueText', 'unit', 'badge', 'note']) {
    if (typeof out[key] === 'string') out[key] = waveText(out[key], true);
  }
  if (Array.isArray(out.chips)) {
    out.chips = out.chips.map(chip => ({
      ...chip,
      ...(typeof chip?.label === 'string' ? { label: waveText(chip.label, true) } : {}),
      ...(typeof chip?.value === 'string' ? { value: waveText(chip.value, true) } : {}),
    }));
  }
  return out;
}

export function executionTraceSteps(row) {
  const stageList = row.stages?.spans?.length
    ? row.stages.spans.map(span => span.stages)
    : [row.stages];
  return stageList.flatMap(stages => stages ? [
    stages.attackPower, stages.damageBase, stages.penetration, stages.mitigation, stages.multipliers, stages.final,
  ].flatMap(stage => stage?.steps ?? []) : []);
}

export function renderExecution(row, cycle = false, triggerLabel = '') {
  if (cycle && row.stages?.spans?.length) return renderCycleExecution(row);
  if (!row.stages?.penetration) return '';
  const branches = row.stages.branches;
  const branchDamage = row.trigger === 'explicitCount'
    && Number.isFinite(branches?.normal?.final?.outputs?.finalDamage)
    && Number.isFinite(branches?.active?.final?.outputs?.finalDamage)
    && Number.isFinite(branches?.chance)
    ? {
      normal: branches.normal.final.outputs.finalDamage,
      active: branches.active.final.outputs.finalDamage,
      chance: branches.chance,
    }
    : null;
  const branchPercent = value => {
    const percent = value * 100;
    return `${fmt(percent, Number.isInteger(percent) ? 0 : 2)}%`;
  };
  const { damageBase, penetration, mitigation, multipliers, final } = row.stages;
  const source = row.base?.value != null ? '固定值' : row.base?.ref === 'defAfterReduce' ? '减防后防御' : '最终攻击力';
  const steps = [row.stages.attackPower, damageBase, penetration, mitigation, multipliers, final].flatMap(stage => stage?.steps ?? []);
  const local = penetration.sources?.map(item => item.source).filter(Boolean).join('、');
  const singleLabel = branchDamage ? '期望单段' : '单段';
  const triggerLine = branchDamage
    ? `触发 ${fmt(row.triggerCount, 4)} 次 × ${row.hits} 段${row.probability < 1 ? ` × ${fmt(row.probability * 100)}% 次数概率` : ''}${local ? ` · 穿透来自：${esc(local)}` : ''}`
    : `触发 ${fmt(row.triggerCount, 4)} 次 × ${row.hits} 段 × ${fmt(row.probability * 100)}%${local ? ` · 穿透来自：${esc(local)}` : ''}`;
  return `<details class="execution-detail" data-execution="${esc(row.id)}">
    <summary>${esc(row.name)}${triggerLabel ? ` · ${esc(triggerLabel)}` : ''} · ${source} · ${singleLabel} ${fmt(row.singleDamage)} × ${fmt(row.expectedCount, 4)} = ${fmt(row.total)}</summary>
    <p>${triggerLine}</p>
    ${branchDamage ? `<p>未触发 ${fmt(branchDamage.normal)} × ${branchPercent(1 - branchDamage.chance)} + 触发 ${fmt(branchDamage.active)} × ${branchPercent(branchDamage.chance)} = ${fmt(row.singleDamage)}</p>
    <p class="fineprint">下方列出未触发分支的步骤，完整双分支见「计算过程」。</p>` : ''}
    <ol class="trace-list">${steps.map(renderTraceStep).join('')}</ol>
  </details>`;
}

function renderCycleExecution(row) {
  const spans = row.stages.spans;
  const source = row.base?.value != null ? '固定值' : row.base?.ref === 'defAfterReduce' ? '减防后防御' : '最终攻击力';
  const single = row.singleDamage != null ? fmt(row.singleDamage) : spans.map(span => fmt(span.singleDamage)).join(' / ');
  const phases = spans.map(span => {
    const perRound = span.rounds > 0 ? span.expectedCount / span.rounds : 0;
    return `循环第 ${span.first} 段：出现 ${span.rounds} 轮，每轮 ${fmt(perRound, Number.isInteger(perRound) ? 0 : 4)} 击，共 ${fmt(span.expectedCount, 4)} 段`;
  }).join('；');
  const first = spans[0]?.stages;
  const steps = [first?.attackPower, first?.damageBase, first?.penetration, first?.mitigation, first?.multipliers, first?.final].flatMap(stage => stage?.steps ?? []);
  return `<details class="execution-detail" data-execution="${esc(row.id)}">
    <summary>${esc(row.name)} · 命中循环 · ${source} · 单段 ${single} × ${fmt(row.expectedCount, 4)} = ${fmt(row.total)}</summary>
    <p>总命中 ${fmt(row.expectedCount, 4)} 段 · ${phases}</p>
    <ol class="trace-list">${steps.map(renderTraceStep).join('')}</ol>
  </details>`;
}

export function renderTraceStep(step, index) {
  const tone = step.tone ?? 'default';
  const badgeClass = tone === 'warn' ? 'badge-warn' : tone === 'mode' ? 'badge-mode' : 'badge-neutral';
  const badge = step.badge ? `<span class="badge ${badgeClass}">${esc(step.badge)}</span>` : '';
  const chips = step.chips?.length
    ? `<div class="chips trace-chips">${step.chips
        .map((chip) => `<span class="chip"><span class="chip-label">${esc(chip.label)}</span><strong class="chip-value">${esc(chip.value)}</strong></span>`)
        .join('')}</div>`
    : '';
  const note = step.note ? `<p class="trace-note">${esc(step.note)}</p>` : '';
  return `<li class="trace-step tone-${esc(tone)}">
    <div class="trace-rail"><span class="trace-index">${String(index + 1).padStart(2, '0')}</span></div>
    <div class="trace-body">
      <div class="trace-head">
        <div class="trace-title-wrap">
          <span class="stage-chip">${esc(step.stage)}</span>
          <h3>${esc(step.title)}</h3>
          ${badge}
        </div>
        <div class="trace-result"><span class="trace-value">${esc(step.valueText ?? '—')}</span><span class="trace-unit">${esc(step.unit ?? '')}</span></div>
      </div>
      <div class="formula-block">
        <div class="formula-row"><span class="formula-tag">公式</span><code class="formula-symbolic">${esc(step.symbolic ?? '')}</code></div>
        <div class="formula-row formula-result-row"><span class="formula-tag">代入数值</span><code class="formula-expression">${esc(step.expression ?? '')}</code></div>
      </div>
      ${chips}
      ${note}
    </div>
  </li>`;
}
