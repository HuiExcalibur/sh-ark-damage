import { fmt } from '../engine/format.js';
import { needsSkillTimeInput } from '../application/skill-output-status.js';
import { buildResultViewModel } from '../application/result-view.js';
import { bodyMetricLabel, isIndependentReference } from './workbench.js';
import { esc } from './html.js';

function missingMetricText(result, output, metric, state) {
  if (isIndependentReference(result, state)) return '不适用';
  if (output && metric?.unit === 'DPS' && output.type === 'single' && output.dpsLabel === null) return '不适用';
  if (output && needsSkillTimeInput(output)) return '待输入';
  return '待补';
}

function dockMetricCell(metric, result, output, state) {
  const label = typeof metric?.label === 'string' && metric.label.trim() ? metric.label : '伤害';
  const value = metric?.value;
  const text = value != null && Number.isFinite(value)
    ? `${fmt(value)}${metric?.unit ? ` ${metric.unit}` : ''}`
    : missingMetricText(result, output, metric, state);
  return { label, text };
}

function dockSecondaryMetric(view, summary) {
  const output = view?.output;
  const main = view?.metric;
  const mainIsDps = main?.unit === 'DPS';
  if (output) {
    if (output.type === 'permanent') {
      const trigger = view.triggerDamage;
      if (trigger) return { label: trigger.label, value: trigger.value, unit: '伤害' };
    }
    if (mainIsDps) {
      if (output.type === 'permanent') {
        if (view.stableRound != null) {
          return { label: '稳定每轮', value: view.stableRound, unit: '伤害' };
        }
        return { label: '每轮合计', value: view.damage?.round, unit: '伤害' };
      }
      return { label: output.type === 'duration' ? '技能总伤' : '总伤', value: output.totalDamage, unit: '伤害' };
    }
    if (output.type === 'single' && output.dpsLabel === null) {
      return { label: '单次释放', text: '查看详情' };
    }
    const fallback = output.type === 'ammo' ? '整匣 DPS' : output.type === 'duration' ? '技能 DPS' : '循环 DPS';
    const label = typeof output.dpsLabel === 'string' && output.dpsLabel.trim() ? output.dpsLabel : fallback;
    return { label, value: output.dps, unit: 'DPS' };
  }
  if (mainIsDps) return { label: '单段', value: summary?.finalDamage, unit: '伤害' };
  if (summary?.measure === 'window') return { label: '窗口总伤', value: summary.totalDamage, unit: '伤害' };
  return { label: '单段', value: summary?.finalDamage, unit: '伤害' };
}

export function renderDockMarkup(result, state) {
  const summary = result?.ok ? result.summary : null;
  if (!summary) return '';
  const view = buildResultViewModel(result, state);
  const output = view.output;
  const mainMetric = view.metric;
  const subMetric = dockSecondaryMetric(view, summary);
  const main = dockMetricCell(mainMetric, result, output, state);
  const sub = subMetric?.text
    ? { label: subMetric.label, text: subMetric.text }
    : dockMetricCell(subMetric, result, output, state);
  const droneReference = Boolean(summary.drones);
  main.label = bodyMetricLabel(main.label, droneReference) || String(main.label ?? '');
  sub.label = bodyMetricLabel(sub.label, droneReference) || String(sub.label ?? '');
  return `<button type="button" class="ux-dock" data-action="ux-details" aria-label="查看伤害详情" title="查看伤害详情">
    <span><small>${esc(main.label)}</small><strong>${esc(main.text)}</strong></span>
    <span><small>${esc(sub.label)}</small><strong>${esc(sub.text)}</strong></span>
    <small class="sr-only">查看详情</small>
  </button>`;
}
