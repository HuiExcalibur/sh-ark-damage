import { getOperatorById, getModule } from '../data/prts-dataset.js';
import { fmt } from '../engine/format.js';
import { DAMAGE_TYPE_LABELS } from '../engine/effect-schema.js';
import { bodyMetricLabel, isSingleNoCycle, isIndependentReference } from './workbench.js';
import {
  needsSkillTimeInput, skillOutputTimeLabel,
} from '../application/skill-output-status.js';
import { buildResultViewModel } from '../application/result-view.js';
import { waveText, skillOutputLabel, skillOutputDpsLabel } from './skill-output-text.js';

const font = '"Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
const palette = {
  bg: '#f3f8fa',
  white: '#ffffff',
  ink: '#17313f',
  muted: '#566f7c',
  line: '#dce8ed',
  primary: '#16718a',
  primaryDark: '#0f586d',
  green: '#207a63',
  warning: '#975a12',
  warningSoft: '#fff3df',
};
const number = (value) => value == null ? '—' : fmt(value).replace(/\.00$/, '');

function droneReferenceRows(drone, windowed) {
  if (!drone) return [];
  const { count, hits, proc } = drone;
  const procText = proc && Number.isFinite(proc.chance)
    ? `  ·  天赋概率 ${Number((proc.chance * 100).toFixed(4))}% ×${number(proc.scale)} 取期望`
    : '';
  const growth = Number.isFinite(drone.initial) && Number.isFinite(drone.step) && Number.isFinite(drone.cap)
    ? `各从 ${drone.initial}% 起，每轮 +${drone.step} 个百分点至 ${drone.cap}%`
    : '按成长档结算';
  const locked = drone.locked ? '锁定同一目标' : '协同攻击同一目标';
  const sync = windowed ? '同一新目标同步、与本体同轮命中' : '同一新目标同步命中';
  return [
    ['浮游单元估算（仅参考）', `估算合计 ${number(drone.total)}  ·  ${count} 个单元  ·  命中 ${number(hits)} 次  ·  总伤、命中次数和 DPS 只统计干员本体`],
    ['浮游单元假设与限制', `${locked}  ·  ${sync}  ·  ${growth}${procText}  ·  按开技后起算叠层、弹道即时到达、目标固定估算；外部附伤按本体触发计`],
  ];
}

const skillOutputNumber = (value, pendingInput = false) => value == null ? (pendingInput ? '待输入' : '待补') : number(value);
const shareOutputLabel = output => skillOutputLabel(output) || '技能输出';
const shareOutputDpsLabel = output => skillOutputDpsLabel(output) || (output?.type === 'single' ? '' : 'DPS');

function compositionRows(rows, windowed, stageParts = null, waves = false, frameFor = null, fixed = false) {
  if (stageParts?.length) {
    return stageParts.map(part => {
      if (fixed) {
        const type = DAMAGE_TYPE_LABELS[part.damageType] ?? part.damageType;
        if (part.id === 'window' || part.id === 'after') {
          const dps = part.dps == null || !(part.duration > 0) ? '—' : number(part.dps);
          return [part.name, `${type} · ${number(part.duration)} 秒 · ${part.attackRounds} 轮 · ${number(part.hitCount)} 次 · 攻击 ${number(part.finalAtk)} · 总伤 ${number(part.totalDamage)} · 本段 DPS ${dps}`];
        }
        return [part.name, `${type} · 单次 ${number(part.hitCount)} 次命中 · 攻击 ${number(part.finalAtk)} · 总伤 ${number(part.totalDamage)}`];
      }
      const frame = frameFor?.(part);
      return [part.name,
        `${waves && frame != null ? `${frame} 帧 · ` : ''}${number(part.duration)} 秒 · ${part.attackRounds} ${waves ? '波' : '轮'} · ${number(part.hitCount)} 次 · 攻击 ${number(part.finalAtk)} · 总伤 ${number(part.totalDamage)} · DPS ${number(part.dps)}`];
    });
  }
  if (!rows.length) return [];
  const primary = rows[0];
  const parts = primary.kind === 'skill' ? rows.filter(r => r.kind === 'skill').map(r => [r.name, `${DAMAGE_TYPE_LABELS[r.damageType]} ${number(r.total)}`])
    : [[windowed ? '窗口主伤' : waveText('每轮主伤', waves), `${DAMAGE_TYPE_LABELS[primary.damageType]} ${number(primary.total)}`]];
  for (const byRound of [false, true]) {
    const totals = new Map();
    for (const row of rows.slice(1)) {
      if (row.kind === 'skill' || row.trigger === 'explicitCount') continue;
      if ((row.trigger === 'onAttack') !== byRound) continue;
      totals.set(row.damageType, (totals.get(row.damageType) ?? 0) + row.total);
    }
    if (totals.size) parts.push([byRound ? waveText('按轮附伤', waves) : '随击附伤', [...totals].map(([type, total]) => `${DAMAGE_TYPE_LABELS[type]} ${number(total)}`).join('  ·  ')]);
  }
  if (primary.trigger === 'explicitCount') parts[0][0] = `技能反伤 ×${primary.expectedCount}`;
  for (const row of rows.slice(1).filter(item => item.trigger === 'explicitCount')) {
    parts.push([`独立触发 ×${row.expectedCount}`, `${DAMAGE_TYPE_LABELS[row.damageType]} ${number(row.total)}`]);
  }
  return parts;
}

// Keep the shareable subset explicit: no URL, imported effect labels or private notes.
export function shareCardData({ state, result, adapter, versions }) {
  const m = result.summary;
  const c = result.coverage ?? {};
  const {
    output, metric, waves, permanent, permanentImpact, stableRound, triggerDamage: trigger, triggerSegments,
    damage, droneReference: drone,
  } = buildResultViewModel(result, state);
  const droneReference = Boolean(drone);
  const pendingInput = needsSkillTimeInput(output);
  const independentReference = isIndependentReference(result, state);
  const missingText = independentReference ? '不适用' : pendingInput ? '待输入' : '待补';
  const metricMissing = Boolean(output && !Number.isFinite(metric.value));
  const outputLabel = output ? shareOutputLabel(output) : null;
  const outputDpsLabel = output ? shareOutputDpsLabel(output) : null;
  const windowed = m.measure === 'window';
  const parts = Array.isArray(m.parts) && m.parts.length ? m.parts : null;
  const composition = result.facts?.composition;
  const fixed = composition?.type === 'fixed';
  const frameFor = part => composition?.parts?.find(item => item.id === part.id)?.intervalFrames ?? null;
  const { hit, round, rows, byRound } = damage;
  const multiple = rows.length > 0;
  const tick = m.independentOnly ? result.executions[0] : null;
  const op = state.operator;
  const mod = getModule(getOperatorById(op.id), op.moduleId);
  const moduleName = mod ? `${mod.name} Lv.${op.moduleStage}` : '无模组';
  const buffs = state.offense?.effects?.filter((item) => item.enabled !== false).length ?? 0;
  const target = multiple ? `防御 ${number(m.effectiveDefense)}  /  法抗 ${number(m.effectiveRes)}${rows.some(r => r.damageType === 'elemental') ? `  /  元素伤害抗性 ${number(m.effectiveElemRes)}` : ''}`
    : m.damageType === 'true' ? '真实伤害 · 无视防御与法抗' : m.damageType === 'elemental'
    ? `有效元素伤害抗性 ${number(m.effectiveElemRes)}`
    : `有效防御 ${number(m.effectiveDefense)}  /  法抗 ${number(m.effectiveRes)}`;
  const conditions = [
    adapter.summary?.(state.modeState?.[adapter.id] ?? {}),
    result.facts?.subject ? '按独立面板计算' : state.moduleOverrides?.offense ? '外部增益替换' : state.offense?.enabled === false ? '增益关闭' : `增益 ${buffs} 条`,
    state.moduleOverrides?.enemy ? '外部目标替换' : state.enemy?.enabled === false ? '敌方关闭' : '',
    m.fragileFactor > 1 ? `${multiple ? '主伤' : ''}脆弱 ×${number(m.fragileFactor)}` : '',
    m.damageReduction ? `减伤 ${number(m.damageReduction * 100)}%` : '',
    m.isMinimum ? `${multiple ? '主伤' : ''}触发保底` : '', m.hookApplied ? '模式规则生效' : '',
  ];
  const missing = c.missing?.join('；');
  const extra = result.warnings?.filter(w => !c.missing?.includes(w) && w !== c.reason).length;
  const fixedDps = m.dps == null
    ? pendingInput
      ? `${outputDpsLabel} 待输入（含开场或收尾单次） · 只列各持续段 DPS`
      : '整组 DPS 未知（含开场或收尾单次） · 只列各持续段 DPS'
    : `整组 DPS ${number(m.dps)}（${number(m.windowDuration)} 秒）`;
  const fixedAttack = fixed && parts
    ? `${parts.length} 段分别结算  ·  持续攻击 ${m.attackRounds} 轮 · 共 ${number(m.hitCount)} 次命中  ·  ${fixedDps}`
    : '';
  const windowAttack = parts
    ? fixed
      ? fixedAttack
      : waves
      ? `${number(m.windowDuration)} 秒  ·  ${parts.length} 个阶段分别结算  ·  共 ${m.attackRounds} 波 / ${number(m.hitCount)} 次命中  ·  ${m.firstHit === 'immediate' ? '首波在段起点' : '首波一个周期后'}  ·  统计从窗口起点到结束前的命中（左闭右开）`
      : `${number(m.windowDuration)} 秒  ·  ${parts.length} 个阶段分别结算  ·  共 ${number(m.hitCount)} 次命中  ·  ${m.firstHit === 'immediate' ? '立即首击' : '间隔后首击'}  ·  统计从窗口起点到结束前的命中（左闭右开）`
    : waves
      ? `${number(m.windowDuration)} 秒  ·  ${m.attackRounds} 波${m.stages ? `共 ${m.hitCount}` : ` × ${m.hitsPerAttack}`} 段  ·  ${m.firstHit === 'immediate' ? '首波在段起点' : '首波一个周期后'}  ·  统计从窗口起点到结束前的命中（左闭右开）`
      : m.drones
        ? `${number(m.windowDuration)} 秒  ·  ${m.attackRounds} 轮  ·  本体命中 ${number(m.hitCount)} 次  ·  ${m.firstHit === 'immediate' ? '立即首击' : '间隔后首击'}  ·  统计从窗口起点到结束前的命中（左闭右开）`
        : `${number(m.windowDuration)} 秒  ·  ${m.attackRounds} 轮${m.stages ? `共 ${m.hitCount}` : ` × ${m.hitsPerAttack}`} 段  ·  ${m.firstHit === 'immediate' ? '立即首击' : '间隔后首击'}  ·  统计从窗口起点到结束前的命中（左闭右开）`;
  const legacyLabel = bodyMetricLabel(fixed ? '分段合计' : waveText(m.primary.label, waves), droneReference);
  const legacyValue = fixed ? number(m.totalDamage ?? m.primary.value) : number(m.primary.value);
  const legacyStats = tick ? [['单跳基础', number(tick.basicDamage)], ['单跳伤害', number(tick.singleDamage)], ['有效跳数', `${tick.expectedCount} 跳`]]
    : result.facts?.basis?[[result.facts.basis.label,number(result.facts.basis.value)],['技能系数',`×${result.facts.basis.scale}`],['基本伤害',number(m.basicDamage)]]:fixed ? [['持续攻击', `${m.attackRounds} 轮`], ['总命中次数', number(m.hitCount)], ['整组 DPS', m.dps == null ? (pendingInput ? '待输入' : '未知') : number(m.dps)]] : windowed ? [[bodyMetricLabel('窗口总伤', droneReference), number(m.totalDamage)], [bodyMetricLabel(parts ? '首段单段' : m.stages ? '初始主击' : multiple ? '主伤单段' : '单段伤害', droneReference), number(m.finalDamage)], [bodyMetricLabel(parts ? '总命中次数' : multiple ? '主伤命中次数' : '命中次数', droneReference), number(m.hitCount)]]
    : [[bodyMetricLabel(m.singleCast ? '技能段数' : result.facts?.primaryUnit ? '所选段合计' : waveText('每轮合计', waves), droneReference), number(m.singleCast ? m.skillHits ?? m.hitsPerAttack : round)], [bodyMetricLabel(multiple || m.singleCast ? '主伤单段' : result.facts?.primaryUnit?'所选段数':waveText('每轮段数', waves), droneReference), number(m.hitsPerAttack)], ['最终攻击力', number(m.finalAtk)]];
  const effectText = conditions.filter(Boolean).join('  ·  ');
  const legacyRows = [
    ['模式', `${adapter.name}  ·  单目标${m.drones ? '  ·  仅计本体' : ''}  ·  ${waves ? '固定 30 帧/秒' : `${m.fps} fps`}`], ['目标', target],
    tick ? ['停止攻击', `${tick.name} · ${tick.expectedCount} 跳`] :
      [m.singleCast ? '技能' : multiple ? '主攻击' : '攻击', fixed || windowed ? windowAttack : m.singleCast ? `按一次释放计算 ${m.skillHits ?? m.hitsPerAttack} 段` : m.drones ? `本体命中 ${m.hitsPerAttack} 段  ·  ${byRound ? waveText('DPH 含随该次命中触发的附伤，按轮附伤计入每轮合计', waves) : '按单次命中计算'}` : `${result.facts?.primaryUnit?'所选':waveText('每轮', waves)} ${m.hitsPerAttack} 段  ·  ${byRound ? waveText('DPH 含随该次命中触发的附伤，按轮附伤计入每轮合计', waves) : '按单次命中计算'}`],
    ...compositionRows(rows, windowed, parts, waves, frameFor, fixed),
    ...droneReferenceRows(drone, windowed),
    ...(result.scenarios?.type==='volley'?[['单元协同参考',`协同一次 ${number(result.scenarios.first)} · 两次 ${number(result.scenarios.first+result.scenarios.second)}`]]:[]),
  ];
  let label = legacyLabel;
  let value = legacyValue;
  let stats = legacyStats;
  let cardRows = legacyRows;
  if (output) {
    label = outputLabel ? `${outputLabel} · ${bodyMetricLabel(metric.label, droneReference)}` : bodyMetricLabel(metric.label, droneReference);
    value = metricMissing ? missingText : number(metric.value);
    if (permanent) {
      const permanentReference = permanentImpact ? (m.scenarioDamage ?? m.castDamage ?? m.roundDamage) : round;
      stats = [
        [metric.label, metricMissing ? missingText : number(metric.value)],
        [stableRound !== null ? '稳定每轮' : permanentImpact ? '原反伤参考' : '每轮伤害', stableRound !== null ? number(stableRound) : permanentReference == null ? '—' : number(permanentReference)],
        ['实际间隔', m.actualInterval == null ? '—' : `${number(m.actualInterval)} 秒`],
      ];
      cardRows = [
        ['模式', `${adapter.name}  ·  单目标  ·  ${waves ? '固定 30 帧/秒' : `${m.fps} fps`}`],
        ['目标', target],
        ['输出方式', `${outputLabel}  ·  ${outputDpsLabel}`],
        ...(trigger ? [['独立触发', `${trigger.label} ${number(trigger.value)}（${number(trigger.count)} ${trigger.unit}${triggerSegments ? ` · ${number(triggerSegments.count)} 段` : ''}）`]] : []),
        ...(trigger ? [['计算方式', '独立触发伤害按填写的次数单独统计。']] : []),
        ...(triggerSegments ? [['分段小计', triggerSegments.parts.map(([label, part]) => `${label} ${number(part.count)} 段 ${number(part.total)}`).join('  ·  ')]] : []),
        ...(permanentImpact ? [['反伤统计', '反伤按填写的受击次数单独结算。']] : []),
        ...(permanentImpact && output.note ? [['技能备注', String(output.note).replace(/[。；]+$/, '')]] : []),
      ];
    } else {
      const noCycle = isSingleNoCycle(output);
      const totalLabel = bodyMetricLabel(output.type === 'single' ? '本次伤害' : '总伤', droneReference);
      const detail = [
        outputLabel,
        `${totalLabel} ${independentReference ? '不适用' : skillOutputNumber(output.totalDamage, pendingInput)}`,
      ];
      if (!noCycle) {
        detail.push(`${bodyMetricLabel(outputDpsLabel, droneReference)} ${independentReference ? '不适用' : skillOutputNumber(output.dps, pendingInput)}`);
        if (output.seconds != null) detail.push(`${skillOutputTimeLabel(output)} ${number(output.seconds)} 秒`);
        else if (pendingInput) detail.push(`${skillOutputTimeLabel(output)} 待输入`);
        if (output.normalRounds != null) detail.push(`实际普攻 ${number(output.normalRounds)} 轮`);
        if (output.normalDamage != null) detail.push(`普攻伤害 ${number(output.normalDamage)}`);
      }
      cardRows.push(['输出方式', detail.join('  ·  ')]);
    }
  }
  if (metricMissing) {
    const missingRow = ['结果说明', `${bodyMetricLabel(metric.label, droneReference)} ${missingText}；当前列出参考值，完整释放以该状态为准。`];
    cardRows.push(missingRow);
  }
  cardRows.push(['效果', effectText]);
  const permanentText = (item, impact = false) => {
    const windowText = impact ? '反伤参考' : '每轮伤害';
    const clean = text => String(text ?? '')
      .replaceAll('观察窗口', '固定时长').replaceAll('观察窗', '固定时长')
      .replaceAll('窗口总伤害', windowText).replaceAll('窗口总伤', windowText)
      .replaceAll('总伤害', '伤害').replaceAll('总伤', '伤害')
      .replaceAll('窗口', '时长');
    const text = String(item ?? '');
    const label = typeof trigger?.label === 'string' ? trigger.label : '';
    return label ? text.split(label).map(clean).join(label) : clean(text);
  };
  const riskItems = [c.reason?.replace(/[。；]+$/, ''), missing,
    extra ? `有 ${extra} 条计算提示，详见原配置` : ''];
  if (output?.note) {
    const note = String(output.note);
    if (note) riskItems.push(note.replace(/[。；]+$/, ''));
  }
  const riskParts = riskItems.filter(Boolean);
  const riskText = (permanent ? riskParts.map(item => permanentText(item, permanentImpact)) : riskParts).join('；');
  return {
    name: result.operatorName, skill: `${result.skillName}  /  ${result.facts?.skillLevel ?? `等级 ${state.skill.level}`}`,
    loadout: result.facts?.basis ? `${result.facts.basis.label} ${result.facts.basis.value}` : result.facts?.subject ? `${result.facts.subject} · 独立攻击力 ${number(result.facts.baseAttack)}` : `潜能 ${op.potential}  ·  ${moduleName}  ·  满级满信赖`,
    status: `${c.label || '未经验证'}${c.manual ? '  ·  手动参数' : ''}`,
    label,
    value,
    stats,
    rows: cardRows,
    risk: riskText || '按所选条件进行理论演算。',
    version: `应用 ${versions.appVersion}    /    数据 ${versions.datasetVersion}    /    引擎 ${versions.engineVersion}`,
  };
}

export function renderShareCanvas(canvas, card) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const { bg, white, ink, muted, line, primary, primaryDark, green, warning, warningSoft } = palette;
  const face = (size, weight) => `${weight} ${size}px ${font}`;
  function wrap(text, width, limit) {
    ctx.font = face(17, 500);
    const lines = [''];
    for (const ch of text) {
      const last = lines.length - 1;
      if (ctx.measureText(lines[last] + ch).width <= width) lines[last] += ch;
      else if (lines.length < limit) lines.push(ch);
      else {
        lines[last] = `${Array.from(lines[last]).slice(0, -2).join('')}…`;
        break;
      }
    }
    return lines;
  }
  const rows = card.rows.map(([label, value]) => [label, wrap(value, 386, 3)]);
  const risk = wrap(card.risk, 438, 6);
  const boxY = 404 + rows.reduce((sum, [, lines]) => sum + lines.length * 26 + 10, 0);
  const footer = boxY + 69 + risk.length * 26;
  const height = footer + 81;
  canvas.width = 1080;
  canvas.height = height * 2;
  ctx.scale(2, 2);
  function text(value, x, y, size, color = ink, weight = 600, max = 540 - x - 32) {
    ctx.font = face(size, weight);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, max);
  }
  function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  rect(0, 0, 540, height, bg);
  rect(0, 0, 540, 5, primary);
  rect(438, 18, 14, 4, primary);
  rect(458, 18, 14, 4, green);
  rect(478, 18, 14, 4, '#c6dee7');
  text('鲨戈尔演算台', 32, 44, 18, ink, 800);
  ctx.textAlign = 'right';
  text('sh-ark-damage', 508, 42, 14, primary, 700, 220);
  ctx.textAlign = 'left';
  text(card.name, 32, 106, 44, ink, 800);
  text(card.skill, 34, 144, 22, primary, 650);
  text(card.loadout, 34, 176, 18, muted, 500);
  rect(30, 198, 480, 183, white);
  rect(30, 198, 4, 183, primary);
  text(card.label, 52, 232, 18, muted, 600, 218);
  ctx.textAlign = 'right';
  text(card.status, 489, 232, 17, primaryDark, 700, 209);
  ctx.textAlign = 'left';
  text(card.value, 49, 298, 64, primaryDark, 800, 441);
  rect(52, 313, 436, 1, line);
  card.stats.forEach(([label, value], i) => {
    const x = 52 + i * 150;
    text(label, x, 337, 15, muted, 500);
    text(value, x, 366, 23, ink, 700, 136);
  });
  let y = 422;
  for (const [label, lines] of rows) {
    text(label, 34, y, 16, primaryDark);
    for (const line of lines) {
      text(line, 115, y, 17, ink, 500);
      y += 26;
    }
    y += 10;
  }
  rect(30, boxY, 480, footer - boxY - 10, warningSoft);
  rect(30, boxY, 3, footer - boxY - 10, warning);
  text('计算边界', 51, boxY + 30, 17, warning, 700);
  risk.forEach((item, i) => text(item, 51, boxY + 57 + i * 26, 17, '#74501f', 500, 438));
  text(card.version, 32, footer + 20, 15, muted, 500);
  text('非官方玩家工具   ·   数据来源 PRTS Wiki   ·   仅供参考', 32, footer + 51, 16, muted);
  return canvas;
}

export function openShareImage({ state, result, adapter, url, versions }) {
  if (!result?.ok || !result.summary) return;
  const dialog = document.createElement('dialog');
  if (typeof dialog.showModal !== 'function') {
    window.prompt('浏览器不支持图片预览，请复制原配置链接', url);
    return;
  }
  dialog.className = 'adl-photo';
  dialog.setAttribute('aria-label', '分享演算图');
  dialog.innerHTML = `
    <header><strong>分享演算图</strong><button type="button" data-close>关闭</button></header>
    <div class="adl-photo-preview"><img alt="演算结果预览" hidden></div>
    <footer>
      <div role="status" aria-live="polite">正在本地生成 PNG…</div>
      <div class="adl-photo-actions">
        <button type="button" data-copy disabled>复制图片</button>
        <button type="button" data-save disabled>下载 PNG</button>
        <button type="button" data-link>复制原配置链接</button>
      </div>
      <input type="text" aria-label="原配置链接" readonly hidden>
    </footer>`;
  const find = (selector) => dialog.querySelector(selector);
  const message = (value) => { find('[role=status]').textContent = value; };
  const image = find('img');
  const copy = find('[data-copy]');
  const save = find('[data-save]');
  let blob, objectUrl;
  dialog.addEventListener('close', () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    dialog.remove();
  }, { once: true });
  find('[data-close]').onclick = () => dialog.close();
  find('[data-link]').onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      message('已复制原配置链接');
    } catch {
      const input = find('input');
      input.value = url;
      input.hidden = false;
      input.focus();
      input.select();
      message('无法自动复制，请手动复制下方链接');
    }
  };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      message('已复制图片，可粘贴到聊天窗口');
    } catch {
      message('无法复制图片，请下载 PNG 或长按预览保存');
    }
  };
  save.onclick = () => {
    const link = document.createElement('a');
    link.download = `方舟演算-${result.operatorName}-${result.skillName}.png`.replace(/[\\/:*?"<>|]/g, '_');
    link.href = objectUrl;
    dialog.append(link);
    try { link.click(); } finally { link.remove(); }
    message('若未开始下载，可长按预览保存');
  };
  document.body.append(dialog);
  dialog.showModal();
  const fail = () => {
    find('.adl-photo-preview').hidden = true;
    message('图片生成失败，仍可复制原配置链接');
  };
  try {
    const card = shareCardData({ state, result, adapter, versions });
    image.alt = [card.name, card.skill, card.loadout, card.label, card.value, card.status,
      ...card.stats.flat(), ...card.rows.flat(), card.risk, card.version].join('，');
    renderShareCanvas(document.createElement('canvas'), card).toBlob((png) => {
      if (!dialog.open) return;
      if (!png) return fail();
      blob = png;
      try {
        objectUrl = URL.createObjectURL(blob);
        image.onerror = fail;
        image.onload = () => {
          image.hidden = false;
          copy.disabled = save.disabled = false;
          message('仅在本机生成 · 手机可长按图片保存');
        };
        image.src = objectUrl;
      } catch { fail(); }
    }, 'image/png');
  } catch { fail(); }
}
