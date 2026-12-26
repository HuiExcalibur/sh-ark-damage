import { DAMAGE_TYPE_LABELS } from '../engine/effect-schema.js';
import { fmt } from '../engine/format.js';
import { renderResistanceChart } from './charts.js';
import { esc } from './html.js';
import { sanitizeCycleClaims, skillOutputOf } from './skill-output-text.js';
import { bodyMetricLabel } from './workbench.js';

const droneCurves = new WeakSet();

export function renderAttackBreakdown(result) {
  const breakdown = result.attackBreakdown;
  if (!breakdown) return '';
  const baseNote = skillOutputOf(result)
    ? '同一套面板、天赋、模组、盟约与外部增益下分别结算；单段与每轮数值保留作对照。'
    : sanitizeCycleClaims(breakdown.note);
  const note = result.summary?.drones
    ? `${baseNote}仅计本体，浮游单元估算另列参考。`
    : baseNote;
  const card = (side, isSkill = false) => `<article class="attack-compare-item${isSkill ? ' is-skill' : ''}">
    <div class="attack-compare-head">
      <div>
        <span class="eyebrow">${isSkill ? 'SKILL' : 'NORMAL'}</span>
        <h3>${esc(side.label)}${isSkill && side.levelLabel ? ` <small>${esc(side.levelLabel)}</small>` : ''}</h3>
      </div>
      <span class="pill pill-type">${esc(DAMAGE_TYPE_LABELS[side.damageType] ?? side.damageType)}</span>
    </div>
    <div class="attack-compare-values">
      <div>
        <span>单段${side.expected ? '期望' : ''}</span>
        <strong>${esc(fmt(side.single))}</strong>
      </div>
      <div>
        <span>每轮合计 · ${esc(side.hits)} 段</span>
        <strong>${esc(fmt(side.round))}</strong>
      </div>
    </div>
  </article>`;
  return `<section class="card chart-card attack-compare" id="attack-compare">
    <header class="section-head">
      <div>
        <span class="eyebrow">ATTACK BREAKDOWN</span>
        <h2>普攻与技能伤害</h2>
        <p>${esc(note)}</p>
      </div>
      <span class="pill pill-neutral">各自统计</span>
    </header>
    <div class="attack-compare-grid">
      ${card(breakdown.normal)}
      ${card(breakdown.skill, true)}
    </div>
  </section>`;
}

export function renderResistanceCurveBody(curve) {
  if (!curve) return '';
  const currentValue = fmt(curve.currentY);
  const currentX = fmt(curve.currentX, Number.isInteger(curve.currentX) ? 0 : 1);
  const droneReference = droneCurves.has(curve);
  const metricLabel = bodyMetricLabel(curve.metricLabel, droneReference);
  return `<div class="resistance-summary">
      <div class="resistance-stat is-baseline">
        <span>0 防 0 抗基准</span>
        <strong>${esc(fmt(curve.baselineY))}</strong>
        <small>${esc(metricLabel)}</small>
      </div>
      <div class="resistance-stat is-current">
        <span>当前目标 · ${esc(curve.axisShort)} ${esc(currentX)}</span>
        <strong>${esc(currentValue)}</strong>
        <small>${esc(metricLabel)}</small>
      </div>
    </div>
    ${curve.currentInRange ? '' : `<p class="resistance-outside-note"><span>当前${esc(curve.axisShort)} ${esc(currentX)} 超出曲线上限 ${esc(String(curve.maxX))}，曲线横轴画到上限，当前点位于范围外。</span>${curve.currentX > 0 && curve.currentX <= curve.maxAllowed ? '<button type="button" class="chip-btn resistance-fit-limit" data-action="curve-limit-current">将上限设为当前值</button>' : ''}</p>`}
    <div class="resistance-chart">${renderResistanceChart(curve)}</div>
    <p class="fineprint">曲线只改变横轴对应的${esc(curve.axisLabel)}，沿用当前其他敌方设置、技能等级、天赋、模组、盟约与外部增益；每段伤害独立扣除${esc(curve.axisLabel)}，触发 5% 保底后曲线会变平，${curve.isReference ? '当前曲线只反映所选次数伤害，与上方主结果的计算范围不同，仅作参考。' : '当前点与上方主结果按同一方式计算。'}${droneReference ? '曲线与当前点仅计本体，浮游单元估算值另列参考。' : ''}</p>`;
}

export function renderResistanceCurve(result) {
  const curve = result.resistanceCurve;
  if (!curve) return '';
  const droneReference = Boolean(result.summary?.drones);
  if (droneReference && typeof curve === 'object') droneCurves.add(curve);
  return `<section class="card chart-card resistance-curve" id="resistance-curve-card">
    <header class="section-head">
      <div>
        <span class="eyebrow">${esc(curve.eyebrow)}</span>
        <h2>${esc(curve.title)}</h2>
        <p>${esc(curve.typeLabel)}伤害 · 纵轴为${esc(bodyMetricLabel(curve.metricLabel, droneReference))}，横轴为${esc(curve.axisLabel)}。${droneReference ? '仅计本体伤害，浮游单元估算另列参考。' : ''}</p>
      </div>
      <label class="resistance-limit" for="resistance-limit-input">
        <span>${esc(curve.maxLabel)}</span>
        <span class="input-shell">
          <input id="resistance-limit-input" class="input" type="number" inputmode="numeric" autocomplete="off" min="1" max="${curve.maxAllowed}" step="${curve.axisKey === 'defense' ? 100 : 1}" value="${curve.maxX}" data-curve-limit="${curve.axisKey}" aria-label="${esc(curve.maxLabel)}">
          <span class="unit">点</span>
        </span>
      </label>
      <button type="button" class="chip-btn resistance-pin-btn" data-action="ux-curve">固定曲线</button>
    </header>
    <div id="resistance-curve-body">${renderResistanceCurveBody(curve)}</div>
  </section>`;
}
