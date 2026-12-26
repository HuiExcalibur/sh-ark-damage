import { fmt } from '../engine/format.js';
import { esc } from './html.js';

/** 单次命中模式：展示从面板到最终单段的数值路径条。 */
export function renderStageBars(result) {
  const m = result.summary;
  const bars = m.proc ? [
    { label:'未触发',value:m.proc.normal.damage,note:m.proc.normal.minimum?'触发保底':'扣除抗性与限伤后' },
    { label:'触发',value:m.proc.active.damage,note:`主击倍率 ×${fmt(m.proc.scale)}${m.proc.active.minimum?' · 保底':''}` },
    { label:'期望单段',value:m.finalDamage,note:`触发概率 ${fmt(m.proc.chance*100)}%` },
  ] : [
    result.facts?.basis ? {label:result.facts.basis.label,value:result.facts.basis.value,note:'输入的基础数值'} : { label: '最终攻击力', value: m.finalAtk, note: '综合属性计算后' },
    { label: '基本伤害', value: m.basicDamage, note: result.facts?.basis?'按技能系数计算':'× 攻击力倍率 + 附加攻击力' },
    { label: '抗性后单段', value: m.mitigatedDamage, note: m.isMinimum ? '已触发 5% 保底' : '防御、法抗结算后' },
    { label: '最终单段', value: m.finalDamage, note: '计入全部乘区与模式修正后' },
  ];
  const max = Math.max(...bars.map((bar) => bar.value), 1e-9);
  return `
    <div class="stage-bars">
      ${bars
        .map((bar) => {
          const width = Math.max(2, (Math.max(bar.value, 0) / max) * 100);
          return `
            <div class="stage-bar-row">
              <div class="stage-bar-meta"><strong>${esc(bar.label)}</strong><span>${esc(bar.note)}</span></div>
              <div class="stage-bar-track"><div class="stage-bar-fill" style="width:${width.toFixed(2)}%"></div></div>
              <div class="stage-bar-value">${esc(fmt(bar.value))}</div>
            </div>`;
        })
        .join('')}
    </div>
  `;
}

function niceAxisMax(value) {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

function shortAxisNumber(value, digits = 0) {
  if (!Number.isFinite(value)) return '—';
  const absolute = Math.abs(value);
  if (absolute >= 10000) return `${fmt(value / 10000, absolute >= 100000 ? 0 : 1)}万`;
  if (absolute >= 1000) return `${fmt(value / 1000, 1)}k`;
  return fmt(value, absolute < 10 ? 1 : digits);
}

/** 伤害 - 对应抗性的响应曲线；当前点始终取自主结果。 */
export function renderResistanceChart(curve) {
  if (!curve?.points?.length || !(curve.maxX > 0)) return '';
  const width = 680;
  const height = 292;
  const left = 72;
  const right = 22;
  const top = 22;
  const bottom = 58;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const yMax = niceAxisMax(Math.max(curve.maxY, curve.baselineY, curve.currentY, 0));
  const sx = x => left + Math.max(0, Math.min(curve.maxX, x)) / curve.maxX * plotWidth;
  const sy = y => top + plotHeight - Math.max(0, y) / yMax * plotHeight;
  const points = curve.points.map(point => [sx(point.x), sy(point.y)]);
  const linePath = points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ');
  const areaPath = [
    `M${left} ${(top + plotHeight).toFixed(2)}`,
    ...points.map(([x, y]) => `L${x.toFixed(2)} ${y.toFixed(2)}`),
    `L${(left + plotWidth).toFixed(2)} ${(top + plotHeight).toFixed(2)}`,
    'Z',
  ].join(' ');
  const fractions = [0, 0.25, 0.5, 0.75, 1];
  const xTicks = fractions.map(fraction => {
    const x = left + plotWidth * fraction;
    const value = curve.maxX * fraction;
    const anchor = fraction === 0 ? 'start' : fraction === 1 ? 'end' : 'middle';
    const digits = Number.isInteger(value) ? 0 : curve.maxX <= 100 ? 1 : 0;
    return `<line class="resistance-grid" x1="${x.toFixed(2)}" y1="${top}" x2="${x.toFixed(2)}" y2="${top + plotHeight}"/>
      <text class="resistance-tick" x="${x.toFixed(2)}" y="${top + plotHeight + 22}" text-anchor="${anchor}">${esc(fmt(value, digits))}</text>`;
  }).join('');
  const yTicks = fractions.map(fraction => {
    const y = top + plotHeight * (1 - fraction);
    const value = yMax * fraction;
    return `<line class="resistance-grid" x1="${left}" y1="${y.toFixed(2)}" x2="${left + plotWidth}" y2="${y.toFixed(2)}"/>
      <text class="resistance-tick" x="${left - 10}" y="${(y + 4).toFixed(2)}" text-anchor="end">${esc(shortAxisNumber(value))}</text>`;
  }).join('');
  const current = curve.currentInRange
    ? `<line class="resistance-current-line" x1="${sx(curve.currentX).toFixed(2)}" y1="${top}" x2="${sx(curve.currentX).toFixed(2)}" y2="${top + plotHeight}"/>
       <circle class="resistance-current-halo" cx="${sx(curve.currentX).toFixed(2)}" cy="${sy(curve.currentY).toFixed(2)}" r="10"/>
       <circle class="resistance-current-dot" cx="${sx(curve.currentX).toFixed(2)}" cy="${sy(curve.currentY).toFixed(2)}" r="4.5"/>`
    : '';
  const aria = `横轴 ${curve.axisLabel}，纵轴 ${curve.metricLabel}；当前 ${curve.axisShort} ${fmt(curve.currentX, 0)}`;
  return `<svg class="resistance-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(aria)}">
    <title>${esc(curve.title)}</title>
    <defs>
      <linearGradient id="resistance-area-fill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#16718a" stop-opacity=".16"/>
        <stop offset="100%" stop-color="#16718a" stop-opacity=".01"/>
      </linearGradient>
    </defs>
    <rect class="resistance-plot-bg" x="${left}" y="${top}" width="${plotWidth}" height="${plotHeight}" rx="8"/>
    ${yTicks}${xTicks}
    <path class="resistance-area" d="${areaPath}"/>
    <path class="resistance-line" d="${linePath}"/>
    <line class="resistance-axis" x1="${left}" y1="${top}" x2="${left}" y2="${top + plotHeight}"/>
    <line class="resistance-axis" x1="${left}" y1="${top + plotHeight}" x2="${left + plotWidth}" y2="${top + plotHeight}"/>
    ${current}
    <text class="resistance-axis-title resistance-axis-title-x" x="${width / 2}" y="${height - 10}" text-anchor="middle">${esc(curve.axisLabel)}</text>
    <text class="resistance-axis-title resistance-axis-title-y" x="16" y="${top + plotHeight / 2}" text-anchor="middle" transform="rotate(-90 16 ${top + plotHeight / 2})">${esc(curve.metricLabel)}</text>
  </svg>`;
}
