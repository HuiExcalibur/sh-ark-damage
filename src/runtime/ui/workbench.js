import { FORMULAS } from '../data/formulas.js';
import { getOperatorById, getModule, getSkill, getSkillLevel, computeOperatorPanel, prtsPageUrl } from '../data/prts-dataset.js';
import { PRTS_OPERATORS, PRTS_SNAPSHOT, getActiveDatasetVersion, getDataGeneration } from '../data/active-data.js';
import { createSkillState } from '../state/defaults.js';
import { skillRule,basisLabels } from '../mechanics/skills.js';
import { resolveCoverage } from '../mechanics/coverage.js';
import { resolveBasisValue } from '../mechanics/skill-inputs.js';
import { APP_VERSION, DATASET_VERSION, ENGINE_VERSION } from '../data/versions.js';
import { fmt } from '../engine/format.js';
import { esc } from './html.js';
import { displayMetric } from '../application/display-metric.js';
import { needsSkillTimeInput, isIndependentSkillReference, skillOutputTimeLabel } from '../application/skill-output-status.js';
import { skillOutputTrigger, damageSummary } from '../application/result-view.js';

export const versions = {
  appVersion: APP_VERSION,
  engineVersion: ENGINE_VERSION,
  get datasetVersion() { return getActiveDatasetVersion() ?? DATASET_VERSION; },
};
const link = (href, label) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`;

export function describeSelection(state) {
  const op = getOperatorById(state.operator.id);
  const skill = getSkill(op, state.skill.id);
  const mod = getModule(op, state.operator.moduleId);
  const rule=skillRule(op,skill,state.skill.level);
  const subject=rule?.subject;
  if(rule?.basis) {
    const basis=resolveBasisValue(op,rule,state.operator,state.skill.basisValue,computeOperatorPanel(op,state.operator));
    return [op.name,skill.name,getSkillLevel(skill,state.skill.level).label,`${basisLabels[rule.basis]} ${basis?.value??'待填'}`].join(' · ');
  }
  if(subject) return [op.name,skill.name,getSkillLevel(skill,state.skill.level).label,subject,state.skill.subjectAttack?`攻击力 ${state.skill.subjectAttack}`:'待填独立面板'].join(' · ');
  return [op.name, skill.name, getSkillLevel(skill, state.skill.level).label, `潜能 ${state.operator.potential}`,
    mod ? `${mod.name} Lv.${state.operator.moduleStage}` : '无模组'].join(' · ');
}

function renderScenarios(s) {
  if(!s) return '';
  const blast=s.type==='blast';
  const detail=blast ? `${s.count} 个单元均从新目标、首层开始。每单元普通首击 ${fmt(s.normal)}，自爆 ${fmt(s.blast)}，首击自爆率 ${fmt(s.chance*100)}%。`
    : '单个浮游单元从新目标开始，分别计算协同一次和连续协同两次的伤害。技能倍率与单元倍率相乘。';
  const dist=blast?`<p>单个单元首次自爆的累计概率（按连续判定次数统计）：${s.firstBlast.filter(r=>[5,10,20,s.firstBlast.length].includes(r.attempt)).map(r=>`${r.attempt} 次内 ${fmt(r.cumulative*100,4)}%`).join(' · ')}</p>`:'';
  const note=blast
    ? '此处仅列浮游单元首轮伤害参考值；本体伤害单独统计。'
    : '此处仅列单个浮游单元的伤害参考值；本体伤害单独统计。';
  return `<details><summary>浮游单元情景对照 · ${blast?'仅首轮':'单个单元'}期望</summary><p>${esc(detail)}${note}</p>${s.values.map(([label,value])=>`<div>${esc(label)}：<strong>${fmt(value,4)}</strong></div>`).join('')}${dist}</details>`;
}

export function renderCoverage(result, state, compact = false) {
  const c = result?.coverage;
  if (!c) return '';
  const op = getOperatorById(state.operator.id);
  const reason = [...new Set([c.reason, ...c.missing])].filter(Boolean).map(s => s.replace(/。$/, '')).join(' · ');
  return `<div class="lab-coverage ${compact ? 'compact' : ''}">
    <strong>${esc(c.label)}${c.manual ? ' · 手动参数' : ''}</strong> ${esc(reason)}
    ${compact?'':renderScenarios(result.scenarios)}
    ${compact ? '' : `<div>${link(prtsPageUrl(op), `${op.name} · PRTS`)} · <button type="button" data-action="set-view" data-view="sources">来源与致谢</button></div>`}
  </div>`;
}

export { skillOutputTrigger, damageSummary };

/** 本体独立参考：按应用层规则识别停攻或单枚棋子等独立参考。 */
export function isIndependentReference(result, state = null) {
  if (isIndependentSkillReference(result)) return true;
  if (!result || typeof result !== 'object') return false;
  const facts = result.facts && typeof result.facts === 'object' ? result.facts : {};
  const operatorId = facts.operatorId ?? state?.operator?.id;
  const skillId = facts.skillId ?? state?.skill?.id;
  if (operatorId === facts.operatorId && skillId === facts.skillId) return false;
  return isIndependentSkillReference({
    ...result,
    facts: {
      ...facts,
      ...(operatorId != null ? { operatorId } : {}),
      ...(skillId != null ? { skillId } : {}),
    },
  });
}

export function isSingleNoCycle(output) {
  return output?.type === 'single' && output.dpsLabel === null;
}

export function bodyMetricLabel(label, droneReference) {
  const text = String(label ?? '').replace(/\s*·\s*含浮游单元/g, '').replace(/含浮游单元/g, '').trim();
  if (!droneReference) return text;
  if (!text) return '本体伤害';
  if (text.includes('本体')) return text;
  if (/^(?:技能|窗口|整匣)?总伤$/.test(text)) return '本体总伤';
  return `本体${text}`;
}

function metricLabel(metric) {
  const label = typeof metric?.label === 'string' ? metric.label.trim() : '';
  if (label) return label;
  const unit = typeof metric?.unit === 'string' ? metric.unit.trim() : '';
  return unit || '—';
}

function metricValue(metric) {
  return typeof metric?.value === 'number' && Number.isFinite(metric.value) ? metric.value : null;
}

function metricUnit(metric) {
  return typeof metric?.unit === 'string' ? metric.unit.trim() : '';
}

/** 带符号差值；基准为 0 或负数时只列差值，不做除法。 */
function deltaText(base, current, unit = '') {
  const diff = current - base;
  const diffText = `${diff > 0 ? '+' : ''}${fmt(diff)}${unit ? ` ${unit}` : ''}`;
  if (!(base > 0)) return diffText;
  const pct = (current / base - 1) * 100;
  return Number.isFinite(pct) ? `${diffText}（${pct > 0 ? '+' : ''}${fmt(pct)}%）` : diffText;
}

function sameOutputSeconds(a, b) {
  const aFinite = Number.isFinite(a?.seconds);
  const bFinite = Number.isFinite(b?.seconds);
  if (aFinite !== bFinite) return false;
  return !aFinite || Math.abs(a.seconds - b.seconds) <= 1e-9;
}

function outputComparable(pinnedOutput, currentOutput, pinnedIndependent, currentIndependent, pinnedMetric, currentMetric) {
  if (!pinnedOutput || !currentOutput || !pinnedMetric || !currentMetric) return false;
  if (pinnedOutput.type !== currentOutput.type) return false;
  if (isSingleNoCycle(pinnedOutput) !== isSingleNoCycle(currentOutput)) return false;
  if (pinnedIndependent !== currentIndependent) return false;
  if (pinnedOutput.type === 'duration' || pinnedOutput.type === 'ammo') {
    if (!sameOutputSeconds(pinnedOutput, currentOutput)) return false;
    if (skillOutputTimeLabel(pinnedOutput) !== skillOutputTimeLabel(currentOutput)) return false;
  }
  return metricLabel(pinnedMetric) === metricLabel(currentMetric);
}

export function renderPin(pin, result) {
  if (!pin) return '';
  const m = pin.summary;
  const n = result.ok ? result.summary : null;
  const droneReference = Boolean(pin.summary?.drones);
  const pinnedOutput = pin.skillOutput ?? null;
  const pinnedIndependent = Boolean(pinnedOutput
    && isIndependentReference({ skillOutput: pinnedOutput, facts: pin.facts }, pin.state));
  const currentOutput = result.ok ? result.skillOutput ?? null : null;
  const currentIndependent = Boolean(currentOutput && isIndependentReference(result));
  const pinnedMetric = pinnedOutput ? displayMetric(pin.summary, pinnedOutput) : null;
  const currentMetric = currentOutput ? displayMetric(result.summary, currentOutput) : null;
  const outputSame = Boolean(pinnedOutput && currentOutput
    && outputComparable(pinnedOutput, currentOutput, pinnedIndependent, currentIndependent, pinnedMetric, currentMetric));
  if (pinnedOutput?.type === 'permanent') {
    const label = metricLabel(pinnedMetric);
    const value = metricValue(pinnedMetric);
    const next = outputSame ? metricValue(currentMetric) : null;
    const currentPending = needsSkillTimeInput(currentOutput) ? '待输入' : '待补';
    let tail = '仅作参考';
    if (outputSame) {
      if (value !== null && next !== null) tail = `当前 ${deltaText(value, next, metricUnit(pinnedMetric))}`;
      else if (value === null && next !== null) {
        const unit = metricUnit(currentMetric);
        tail = `当前 ${fmt(next)}${unit ? ` ${esc(unit)}` : ''}`;
      } else tail = `当前${currentPending}`;
    }
    const line = value === null
      ? `<div><strong>${esc(label)} 待补</strong>${tail}</div>`
      : `<div><strong>${fmt(value)} ${esc(label)}</strong>${tail}</div>`;
    const pinnedTrigger = skillOutputTrigger(pinnedOutput);
    const currentTrigger = outputSame && !pinnedIndependent && !currentIndependent ? skillOutputTrigger(currentOutput) : null;
    let triggerLine = '';
    if (pinnedTrigger) {
      const triggerComparable = Boolean(currentTrigger
        && currentTrigger.label === pinnedTrigger.label
        && currentTrigger.unit === pinnedTrigger.unit);
      let triggerTail = '仅作参考';
      if (triggerComparable) {
        const currentCount = `（${fmt(currentTrigger.count, 0)} ${esc(currentTrigger.unit)}）`;
        triggerTail = Number.isFinite(pinnedTrigger.value) && Number.isFinite(currentTrigger.value)
          ? `当前 ${deltaText(pinnedTrigger.value, currentTrigger.value)}${currentCount}`
          : `当前 ${fmt(currentTrigger.value)}${currentCount}`;
      }
      triggerLine = `<div><strong>${esc(pinnedTrigger.label)} ${fmt(pinnedTrigger.value)}（${fmt(pinnedTrigger.count, 0)} ${esc(pinnedTrigger.unit)}）</strong>${triggerTail}</div>`;
    }
    return `<aside class="lab-pin"><div><b>已固定 · ${esc(pin.label)}</b><br>计算条件：${esc(pin.conditions)}</div>
      ${line}
      ${triggerLine}
      <button type="button" data-action="restore-pin">恢复</button><button type="button" data-action="unpin">取消固定</button></aside>`;
  }
  if (pinnedOutput) {
    let outputExtra = '';
    if (pinnedIndependent) {
      const mainLabel = pinnedOutput.type === 'single' ? '本次伤害'
        : pinnedOutput.type === 'ammo' ? '整匣总伤' : '总伤';
      outputExtra += `<div><strong>本体${esc(mainLabel)} 不适用</strong>仅作参考</div>`;
      if (!isSingleNoCycle(pinnedOutput)) {
        outputExtra += '<div><strong>本体 DPS 不适用</strong>仅作参考</div>';
      }
    } else {
      const label = bodyMetricLabel(metricLabel(pinnedMetric), droneReference);
      const value = metricValue(pinnedMetric);
      const next = outputSame ? metricValue(currentMetric) : null;
      const pending = needsSkillTimeInput(pinnedOutput) ? '待输入' : '待补';
      const currentPending = needsSkillTimeInput(currentOutput) ? '待输入' : '待补';
      let tail = '仅作参考';
      if (outputSame) {
        if (value !== null && next !== null) tail = `当前 ${deltaText(value, next, metricUnit(pinnedMetric))}`;
        else if (value === null && next !== null) {
          const unit = metricUnit(currentMetric);
          tail = `当前 ${fmt(next)}${unit ? ` ${esc(unit)}` : ''}`;
        } else tail = `当前${currentPending}`;
      }
      outputExtra += value === null
        ? `<div><strong>${esc(label)} ${pending}</strong>${tail}</div>`
        : `<div><strong>${fmt(value)} ${esc(label)}</strong>${tail}</div>`;
      if (value === null) {
        const fragment = [m.scenarioDamage, m.castDamage, m.roundDamage]
          .find(item => typeof item === 'number' && Number.isFinite(item));
        if (fragment !== undefined) {
          outputExtra += `<div><strong>部分伤害 ${fmt(fragment)}</strong>完整释放其余部分待补</div>`;
        }
      }
    }
    return `<aside class="lab-pin"><div><b>已固定 · ${esc(pin.label)}</b><br>计算条件：${esc(pin.conditions)}</div>
      ${outputExtra}
      <button type="button" data-action="restore-pin">恢复</button><button type="button" data-action="unpin">取消固定</button></aside>`;
  }
  const windowed = m.measure === 'window';
  const same = n && n.measure === m.measure && Boolean(n.singleCast)===Boolean(m.singleCast)
    && (n.scenarioDamage != null) === (m.scenarioDamage != null)
    && Boolean(n.tickOnly)===Boolean(m.tickOnly) && (!windowed || n.windowDuration === m.windowDuration);
  const summaryComparable = Boolean(same && !pinnedIndependent && !currentIndependent && !currentOutput);
  const base = damageSummary(pin);
  const current = summaryComparable ? damageSummary(result) : null;
  const compare = (value, unit, next) => {
    const head = `<strong>${value === null ? '—' : fmt(value)} ${esc(unit)}</strong>`;
    if (!summaryComparable || !Number.isFinite(value) || typeof next !== 'number' || !Number.isFinite(next)) {
      return `<div>${head}仅作参考</div>`;
    }
    return `<div>${head}当前 ${deltaText(value, next, unit)}</div>`;
  };
  return `<aside class="lab-pin"><div><b>已固定 · ${esc(pin.label)}</b><br>计算条件：${esc(pin.conditions)}</div>
    ${m.scenarioDamage != null ? compare(m.scenarioDamage, bodyMetricLabel('本次合计', droneReference), n?.scenarioDamage) : windowed ? (Number.isFinite(m.dps) ? compare(m.dps, bodyMetricLabel('DPS', droneReference), n?.dps) : '') : m.singleCast ? compare(m.castDamage ?? base.round, bodyMetricLabel('每次释放', droneReference), n?.castDamage ?? current?.round) : compare(base.hit, bodyMetricLabel(m.tickOnly ? '单跳' : 'DPH', droneReference), current?.hit)}
    ${!windowed && !m.singleCast && !m.tickOnly && (base.byRound || current?.byRound) ? compare(base.round, bodyMetricLabel('每轮', droneReference), current?.round) : ''}
    <button type="button" data-action="restore-pin">恢复</button><button type="button" data-action="unpin">取消固定</button></aside>`;
}

export function makePin(state, result, adapter) {
  const m = result.summary;
  const summary = { ...m };
  delete summary.parts;
  const output = result.skillOutput ?? null;
  const facts = result.facts ?? {};
  const independent = Boolean(output && isIndependentReference(result, state));
  const target = state.moduleOverrides.enemy ? '外部目标' : !state.enemy.enabled ? '敌方已关闭' : `防御 ${state.enemy.defense} · 法抗 ${state.enemy.resistance}`;
  const legacyMeasure = m.independentOnly ? `${result.executions[0].count} 跳 · 本次合计` : m.measure === 'window' ? `${m.windowDuration} 秒` : m.singleCast ? '一次释放' : m.tickOnly ? '单跳' : '单次命中';
  const measure = output
    ? `${output.label || '技能输出'} · ${displayMetric(result.summary, output).label}`
    : legacyMeasure;
  return { state: structuredClone(state), summary: { ...summary }, executions: result.executions,
    ...(output ? { skillOutput: structuredClone(output) } : {}),
    ...(independent ? { facts: {
      primaryUnit: facts.primaryUnit,
      operatorId: facts.operatorId ?? state.operator?.id,
      skillId: facts.skillId ?? state.skill?.id,
    } } : {}),
    label: describeSelection(state),
    conditions: [adapter.name, target, measure, m.drones ? '按本体伤害计算' : '', result.damageComponents?.length ? '含附伤' : '', result.coverage?.label, result.coverage?.manual ? '手动参数' : ''].filter(Boolean).join(' · ') };
}

let counts;
let countsGeneration = -1;
function coverageSummary() {
  const generation = getDataGeneration();
  if (counts && generation === countsGeneration) return counts;
  const totals = { verified: 0, partial: 0, estimate: 0, zero: 0, unsupported: 0, input:0 };
  for (const operator of PRTS_OPERATORS) for (const skill of operator.skills) {
    if (skill.id === 'normal') continue;
    const selection = { operator: { id: operator.id, moduleId: 'none' }, skill: createSkillState(operator, skill, skill.levels.at(-1)) };
    totals[resolveCoverage(selection).status]++;
  }
  const labels = [
    ['verified', '已验证'],
    ['partial', '部分支持'],
    ['estimate', '自动估算'],
    ['zero', '无直接伤害'],
    ['input', '待填面板或条件'],
    ['unsupported', '暂不支持'],
  ];
  const rows = labels
    .filter(([key]) => totals[key] > 0)
    .map(([key, label]) => `${label} ${totals[key]}`);
  counts = {
    rows,
    partialNote: totals.partial > 0 ? '「部分支持」指按当前条件估算干员对单个目标的伤害。具体计入项见计算详情。' : '',
  };
  countsGeneration = generation;
  return counts;
}

export function renderSources(state) {
  const sources = new Map();
  for (const formula of FORMULAS) for (const source of formula.sources ?? []) {
    if (source.dataExample) continue;
    sources.set(source.url || source.label, source);
  }
  const coverage = coverageSummary();
  return `<main class="page lab-sources"><section class="page-head"><div><span class="eyebrow">SOURCES & CREDITS</span><h1>来源与致谢</h1></div>
    <p>应用 v${APP_VERSION} · 引擎 ${ENGINE_VERSION} · 数据 ${getActiveDatasetVersion() ?? DATASET_VERSION}</p></section>
    <section class="card"><span class="eyebrow">01 / DATA</span><h2>干员数据</h2>
      <p>干员数据来自 ${link('https://prts.wiki/', 'PRTS Wiki')}，截至 ${esc(PRTS_SNAPSHOT.fetchedAt)}，共收录 ${PRTS_SNAPSHOT.operatorCount} 名干员 / ${PRTS_SNAPSHOT.skillCount} 个战斗技能 / ${PRTS_SNAPSHOT.moduleCount} 个模组。</p>
      <div class="lab-coverage"><strong>最高技能等级 · 无模组</strong>
        <div class="coverage-counts">${coverage.rows.join(' · ')}</div>
        ${coverage.partialNote ? `<p class="fineprint">${coverage.partialNote}</p>` : ''}
      </div>
    </section>
    <section class="card"><span class="eyebrow">02 / REFERENCES</span><h2>计算参考</h2>
      <p>伤害公式参考 PRTS Wiki、NGA 玩家的数值研究和实测资料，以及 stronghold-dps 的建模说明。本站计算干员对单个目标的理论伤害。<button type="button" data-action="set-view" data-view="formulas">公式手册 →</button></p>
      <details><summary>查看参考资料</summary>
        <ul>${Array.from(sources.values(), s => `<li>${s.url ? link(s.url, s.label) : esc(s.label)}</li>`).join('')}</ul>
      </details>
    </section>
    <section class="card"><span class="eyebrow">03 / CREDITS</span><h2>致谢与许可</h2>
      <p>感谢 PRTS 的编辑和维护者、NGA 分享研究和实测数据的玩家，以及参与纠错和开发的贡献者。感谢 Asuka01124 分享 stronghold-dps 的建模方法。</p>
      <p>非官方、非商业玩家工具，不代表以上各方。原创代码采用 ${link('./LICENSE', 'MIT')}；游戏原文等权利归鹰角网络及相关权利人。PRTS 可授权整理内容按其${link('https://prts.wiki/w/PRTS:版权', '版权说明')}及适用的 ${link('https://creativecommons.org/licenses/by-nc-sa/4.0/', 'CC BY-NC-SA 4.0')} 条款处理，不纳入 MIT。</p>
      <p>${link('./NOTICE.md', '详细来源说明')} · 反馈时请附版本、配置、实测条件及差异。</p>
    </section></main>`;
}
