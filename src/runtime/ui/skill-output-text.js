import { fmt } from '../engine/format.js';
import { renderCoverage } from './workbench.js';

export { isPermanentCounter, permanentStableRound, skillOutputOf } from '../application/result-view.js';

export const waveText = (text, waves) => waves ? String(text ?? '').replaceAll('轮', '波') : text;

const SKILL_OUTPUT_LABELS = {
  single: '单次释放',
  permanent: '永续',
  duration: '持续技能',
  ammo: '弹药',
};

export function skillOutputLabel(output) {
  return typeof output?.label === 'string' && output.label.trim()
    ? output.label
    : SKILL_OUTPUT_LABELS[output?.type] ?? '';
}

export function triggerCountText(trigger) {
  const digits = Number.isInteger(trigger.count) ? 0 : 2;
  return `${fmt(trigger.count, digits)} ${trigger.unit}`;
}

export function skillOutputNumber(value, digits = 2, pendingInput = false) {
  return value == null || !Number.isFinite(value) ? (pendingInput ? '待输入' : '待补') : fmt(value, digits);
}

export function skillOutputDpsLabel(output) {
  if (typeof output?.dpsLabel === 'string' && output.dpsLabel.trim()) return output.dpsLabel;
  if (output?.type === 'permanent') return '稳定 DPS';
  if (output?.type === 'ammo') return '整匣 DPS';
  if (output?.type === 'duration') return '技能 DPS';
  return '';
}

export function skillOutputNotes(output, permanent = false) {
  const note = typeof output?.note === 'string' ? output.note : '';
  if (output?.type === 'single') return note;
  return permanent ? sanitizePermanentNote(note) : sanitizeCycleClaims(note);
}

export function sanitizeCycleClaims(text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(/[，,；;]?\s*不推算技能回转[^。；;]*/g, '')
    .replace(/[，,；;]?\s*不按普通攻击间隔[^。；;]*/g, '')
    .replace(/[，,；;]?\s*(?:不计|不算|不推算)\s*回转(?:\s*或\s*DPS)?/g, '')
    .replace(/[、与及或，,]\s*(?:技能)?回转/g, '')
    .replace(/技能回转/g, '')
    .replace(/[，,；;]\s*([。；;])/g, '$1')
    .replace(/。{2,}/g, '。')
    .replace(/；{2,}/g, '；')
    .replace(/；。/g, '。')
    .replace(/[，,]\s*$/g, '')
    .replace(/^\s*[；;。]\s*/, '')
    .trim();
}

function sanitizePermanentNote(note) {
  if (typeof note !== 'string') return '';
  return sanitizeCycleClaims(note)
    .replace(/[，,；;]?\s*不采用观察窗(?:口)?/g, '')
    .replace(/观察窗口?/g, '')
    .replace(/[，,；;]?\s*窗口总伤害?/g, '')
    .replace(/窗口/g, '')
    .replace(/[，,]\s*([。；;])/g, '$1')
    .trim();
}

export function sanitizePermanentCoverageText(text) {
  if (typeof text !== 'string') return text;
  return sanitizeCycleClaims(text)
    .replace(/[，,；;]?\s*默认观察\s*\d+(?:\.\d+)?\s*秒(?:[，,]\s*可修改)?/g, '')
    .replace(/[；;]?\s*[^。；;]*窗口总伤害[^。；;]*[。；;]?/g, '')
    .replace(/观察窗口?/g, '')
    .replace(/窗口\s*DPS/g, '')
    .replace(/窗口/g, '')
    .replace(/[，,；;]\s*([。；;])/g, '$1')
    .replace(/。{2,}/g, '。')
    .replace(/；{2,}/g, '；')
    .replace(/；。/g, '。')
    .replace(/[，,]\s*$/g, '')
    .replace(/^\s*[；;。]\s*/, '')
    .trim();
}

function sanitizePermanentText(text) {
  if (typeof text !== 'string') return text;
  return text
    .replaceAll('观察窗口', '')
    .replaceAll('观察窗', '')
    .replaceAll('窗口总伤害 & DPS', '稳定 DPS')
    .replaceAll('窗口总伤害', '每轮伤害')
    .replaceAll('窗口主击合计', '主击合计')
    .replaceAll('窗口附伤', '附伤')
    .replaceAll('窗口时长', '')
    .replaceAll('窗口', '')
    .replace(/[，,；;]\s*([。；;])/g, '$1');
}

export function coverageForDisplay(result, state, permanent = false) {
  const coverage = result?.coverage;
  if (!coverage) return renderCoverage(result, state);
  const clean = value => {
    if (typeof value !== 'string') return value;
    return (permanent ? sanitizePermanentCoverageText(value) : sanitizeCycleClaims(value)).trim();
  };
  const missing = Array.isArray(coverage.missing)
    ? coverage.missing.map(clean).filter(item => typeof item === 'string' && item.trim())
    : coverage.missing;
  return renderCoverage({
    ...result,
    coverage: { ...coverage, reason: clean(coverage.reason), missing },
  }, state);
}

export function sanitizePermanentStep(step, options = {}) {
  if (!step) return null;
  if (step.id === 'window-summary' || /窗口总伤害|窗口主击合计|固定分段/.test(step.title ?? '')) return null;
  const out = { ...step };
  const unit = options.unit;
  const clean = (text) => {
    let value = sanitizePermanentText(text);
    if (unit === 'second') {
      value = value.replaceAll('每轮攻击', '按秒').replaceAll('每轮附伤', '按秒附伤').replaceAll('每轮', '按秒');
    } else if (unit === 'trigger') {
      value = value.replaceAll('独立触发', '按次触发');
    } else if (options.triggerDamage) {
      value = value.replaceAll('每轮攻击', '按次攻击').replaceAll('每轮附伤', '按次附伤').replaceAll('每轮', '按次');
    }
    return value;
  };
  for (const key of ['stage', 'title', 'symbolic', 'expression', 'valueText', 'unit', 'badge', 'note']) {
    if (typeof out[key] === 'string') out[key] = clean(out[key]);
  }
  if (unit === 'second' && typeof out.title === 'string' && !out.title.includes('按秒')) {
    out.title = `${out.title} · 按秒`;
  }
  if (unit === 'trigger' && typeof out.title === 'string' && !out.title.includes('按次')) {
    out.title = `${out.title} · 按次触发`;
  }
  if (out.id === 'timing') {
    out.title = '实际攻击间隔';
    out.note = options.triggerDamage
      ? '按逻辑帧率折算实际攻击间隔。'
      : '按逻辑帧率折算每轮实际攻击间隔。';
  }
  if (Array.isArray(out.chips)) {
    out.chips = out.chips
      .filter(chip => !/窗口|首击/.test(chip?.label ?? ''))
      .map(chip => ({
        ...chip,
        ...(typeof chip?.label === 'string' ? { label: clean(chip.label) } : {}),
        ...(typeof chip?.value === 'string' ? { value: clean(chip.value) } : {}),
      }));
  }
  return out;
}

export function permanentRowTotal(row, summary) {
  return Number.isFinite(row.perRound) ? row.perRound : row.total;
}

export function permanentRowCount(row, summary) {
  if (row.trigger === 'explicitCount') return row.expectedCount;
  if (summary.attackRounds > 0) return row.expectedCount / summary.attackRounds;
  return row.expectedCount;
}
