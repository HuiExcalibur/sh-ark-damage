import { strict as assert } from 'node:assert';
import { pathToFileURL } from 'node:url';
import { PRTS_OPERATORS, maxPotentialOf, getOperatorById } from '../runtime/data/prts-dataset.js';
import { createInitialState, createSkillState } from '../runtime/state/defaults.js';
import { calculate } from '../runtime/application/calculate.js';
import { ZERO_RULES } from '../runtime/data/skill-rules.generated.js';
import { DATASET_VERSION, ENGINE_VERSION } from '../runtime/data/versions.js';
import { readFileSync } from 'node:fs';
import { verifyCalculatorCrosschecks } from './check-calculator-crosschecks.mjs';
import { loadDataPackageSync } from './node-data.mjs';
import { fixedApproval } from '../runtime/mechanics/fixed-approval.js';
import { resolveWindowComposition } from '../runtime/application/modules.js';

const records=JSON.parse(readFileSync(new URL('./release-evidence.json',import.meta.url),'utf8'));
const evidence=new Map(records.map(row=>[row.id,row]));
assert.equal(evidence.size,records.length,'验收证据编号重复');

export function evidenceAccepted(c,state,metrics,registry=evidence) {
  if(!state || c.manual || c.invalid || c.missing?.length!==0 || !Array.isArray(c.evidenceIds) || !c.evidenceIds.length) return false;
  const {operator,skill}=state;
  const key=`${operator.id}:${skill.id}`;
  const revision=getOperatorById(operator.id)?.source.revid;
  if(c.status==='zero') {
    const rule=ZERO_RULES.get(key);
    return Boolean(rule && metrics===null && rule.revision===revision && Number.isInteger(skill.level) && skill.level>=1 && skill.level<=rule.levels &&
      c.evidenceIds.includes(`prts:${revision}:${key}:${skill.level}:${rule.kind}`));
  }
  if(c.status!=='verified'|| !metrics) return false;
  const fields=['finalDamage','roundDamage',...(metrics.measure==='window'?['totalDamage','hitCount','attackRounds','dps']:[]),
    ...(metrics.castDamage!=null?['castDamage']:[])];
  return c.evidenceIds.some(id=>{
    const record=registry.get(id);
    return typeof id==='string' && id.trim()!=='' && record?.kind==='game' && typeof record.source==='string' && record.source.trim()!=='' &&
      typeof record.reviewer==='string' && record.reviewer.trim()!=='' && record.engine===ENGINE_VERSION &&
      record.dataset===DATASET_VERSION && record.revision===revision && record.skill===key && record.level===skill.level &&
      record.potential===operator.potential && record.moduleId===operator.moduleId && record.moduleStage===operator.moduleStage &&
      record.measure===metrics.measure && record.fps===metrics.fps && record.firstHit===metrics.firstHit &&
      record.defense===state.enemy.defense && record.resistance===state.enemy.resistance &&
      fields.every(field=>Number.isFinite(metrics[field]) && Number.isFinite(record.expected?.[field]) &&
        Math.abs(record.expected[field]-metrics[field])<=1e-6);
  });
}

export const accepted=evidenceAccepted;

const FIXED_PART_IDS = new Set(['open', 'window', 'end', 'after']);
const FIXED_TIMED_PARTS = new Set(['window', 'after']);

function releaseFixedResolution(state) {
  const approval = fixedApproval(state?.operator?.id, state?.skill?.id);
  if (!approval) return { approval: undefined, composition: null, closeAt: null };
  const resolved = resolveWindowComposition(
    { data: { composition: { type: 'fixed', ...approval } } },
    state, state.operator, state.skill, state.skill.measure, state.skill.windowDuration,
  );
  return { approval, ...resolved };
}

function hasFixedMetricsParts(metrics) {
  return Array.isArray(metrics?.parts) && metrics.parts.some(part => FIXED_PART_IDS.has(part?.id));
}

function finiteFixedMetrics(metrics, approval, closeAt, state) {
  if (metrics.measure !== 'window') return false;
  const hasOpen = approval.parts.some(part => part?.id === 'open');
  if (hasOpen ? metrics.dps !== null : (!Number.isFinite(metrics.dps) || metrics.dps < 0)) return false;
  for (const field of ['finalDamage', 'roundDamage', 'totalDamage', 'hitCount', 'attackRounds']) {
    if (!Number.isFinite(metrics[field]) || metrics[field] < 0) return false;
  }
  if (metrics.castDamage != null && (!Number.isFinite(metrics.castDamage) || metrics.castDamage < 0)) return false;
  if (metrics.primary?.label !== '分段合计' || metrics.primary.value !== metrics.totalDamage) return false;
  if (!Number.isFinite(approval.duration) || !(approval.duration > 0)) return false;
  const hasTiming = metrics.fps !== undefined || metrics.frames !== undefined || metrics.firstHit !== undefined;
  if (hasTiming && (!Number.isFinite(metrics.fps) || !(metrics.fps > 0) ||
    !Number.isFinite(metrics.frames) || !(metrics.frames > 0) ||
    !['after', 'immediate'].includes(metrics.firstHit))) return false;
  const rawWindow = Number(state?.skill?.windowDuration);
  const requested = Number.isFinite(rawWindow) && rawWindow > 0 ? Math.min(rawWindow, 3600) : 15;
  const expectedWindow = closeAt !== null ? Math.min(requested, closeAt) : Math.min(requested, approval.duration);
  const activeParts = approval.parts.filter(part => {
    if (part.id === 'after') return closeAt !== null;
    if (part.id === 'end') return Number.isFinite(part.at) && expectedWindow > part.at;
    return true;
  });
  if (!Array.isArray(metrics.parts) || metrics.parts.length !== activeParts.length) return false;
  const seen = new Set();
  let totalDamage = 0;
  let hitCount = 0;
  let attackRounds = 0;
  let timedDuration = 0;
  for (const [index, part] of metrics.parts.entries()) {
    const approved = activeParts[index];
    if (!part || typeof part !== 'object' || typeof part.id !== 'string' || part.id !== approved.id || seen.has(part.id)) return false;
    seen.add(part.id);
    if (part.damageType !== approved.damageType) return false;
    if (!Number.isFinite(part.duration) || part.duration < 0) return false;
    if (!Number.isInteger(part.attackRounds) || part.attackRounds < 0) return false;
    if (!Number.isInteger(part.hitCount) || part.hitCount < 0) return false;
    if (!Number.isFinite(part.totalDamage) || part.totalDamage < 0) return false;
    if (FIXED_TIMED_PARTS.has(part.id)) {
      const expectedDuration = part.id === 'window' ? expectedWindow : approved.duration;
      if (!Number.isFinite(expectedDuration) || Math.abs(part.duration - expectedDuration) > 1e-9) return false;
      if (hasTiming) {
        const offset = metrics.firstHit === 'immediate' ? 0 : 1;
        const expectedRounds = Math.max(0, Math.ceil(part.duration * metrics.fps / metrics.frames - 1e-9) - offset);
        if (part.attackRounds !== expectedRounds) return false;
      }
      if (part.hitCount !== approved.hits * part.attackRounds) return false;
      if (!Number.isFinite(part.dps) || part.dps < 0) return false;
      if (Math.abs(part.dps * part.duration - part.totalDamage) > 1e-6 * Math.max(1, part.totalDamage)) return false;
      attackRounds += part.attackRounds;
      timedDuration += part.duration;
    } else {
      if (part.duration !== 0 || part.attackRounds !== 1 || part.hitCount !== approved.hits) return false;
      if (part.dps !== null) return false;
    }
    totalDamage += part.totalDamage;
    hitCount += part.hitCount;
  }
  if (!Number.isFinite(metrics.windowDuration) || Math.abs(timedDuration - metrics.windowDuration) > 1e-9) return false;
  if (Math.abs(hitCount - metrics.hitCount) > 1e-6 || Math.abs(attackRounds - metrics.attackRounds) > 1e-6) return false;
  if (Math.abs(totalDamage - metrics.totalDamage) > 1e-6) return false;
  if (!hasOpen) {
    if (!(timedDuration > 0)
      || Math.abs(metrics.dps * timedDuration - metrics.totalDamage) > 1e-6 * Math.max(1, metrics.totalDamage)) {
      return false;
    }
  }
  return true;
}

function finiteMetrics(metrics, state) {
  if (!metrics || typeof metrics !== 'object') return false;
  const { approval, composition, closeAt } = releaseFixedResolution(state);
  if (composition) return metrics.measure === 'window' && finiteFixedMetrics(metrics, approval, closeAt, state);
  if (hasFixedMetricsParts(metrics)) return false;
  const fields=['finalDamage','roundDamage',...(metrics.measure==='window'?['totalDamage','hitCount','attackRounds','dps']:[]),
    ...(metrics.castDamage!=null?['castDamage']:[])];
  return fields.every(field=>Number.isFinite(metrics[field]) && metrics[field]>=0);
}

/**
 * Theoretical release gate: computed scope, input validation and reviewed notes.
 * Real-game evidence is optional and tracked separately by evidenceAccepted().
 */
export function releaseAccepted(c,state,metrics,registry=evidence) {
  if(!state || c.manual || c.invalid || !Array.isArray(c.missing) ||
    typeof c.reason!=='string' || !c.reason.trim()) return false;
  const {operator,skill}=state;
  const sourceOperator=getOperatorById(operator.id);
  if(!sourceOperator || !Number.isInteger(skill.level) || skill.level<1) return false;
  const key=`${operator.id}:${skill.id}`;
  if(c.status==='zero') {
    const rule=ZERO_RULES.get(key);
    const revision=sourceOperator.source.revid;
    return Boolean(rule && metrics===null && rule.revision===revision && skill.level<=rule.levels &&
      Array.isArray(c.evidenceIds) &&
      c.evidenceIds.includes(`prts:${revision}:${key}:${skill.level}:${rule.kind}`));
  }
  if(c.status==='input') return metrics===null && c.missing.length>0;
  if(c.status==='partial') return finiteMetrics(metrics,state);
  if(c.status==='verified') return finiteMetrics(metrics,state) && evidenceAccepted(c,state,metrics,registry);
  return false;
}

function withSampleInput(state) {
  const key=Object.hasOwn(state.skill,'basisValue')?'basisValue':'subjectAttack';
  return {...state,skill:{...state.skill,[key]:key==='basisValue'?100:1000}};
}

export function releaseMatrix(roster = PRTS_OPERATORS) {
  const state = createInitialState();
  const rows = [];
  for (const op of roster) {
    const maxPotential=maxPotentialOf(op);
    const builds = [{moduleId:'none',moduleStage:1}, ...op.modules.flatMap(m => [1,2,3].map(moduleStage => ({moduleId:m.id,moduleStage})))];
    for (const skill of op.skills) {
      if (skill.id === 'normal') continue;
      const levels = skill.levels.map(l => {
        state.operator = {id:op.id,potential:1,...builds[0]};
        state.skill = createSkillState(op,skill,l);
        const {coverage:c, summary:m, ok} = calculate(state, { trace: false, withBreakdown: false });
        assert(!c.invalid && !c.manual, `${op.name} ${skill.name} ${l.level}`);
        assert(['zero','partial','input'].includes(c.status), `${op.name} ${skill.name} ${l.level} 状态不可发布：${c.status}`);
        assert.equal(ok, c.status==='partial', `${op.name} ${skill.name} ${l.level}`);
        if(c.status==='input') {
          const sample=calculate(withSampleInput(state), { trace: false, withBreakdown: false });
          assert(sample.ok && sample.coverage.status==='partial' && releaseAccepted(sample.coverage,state,sample.summary),
            `${op.name} ${skill.name} ${l.level} 输入后无法进入理论口径`);
          assert(Number.isFinite(sample.summary.roundDamage) && sample.summary.roundDamage>0,
            `${op.name} ${skill.name} ${l.level} 输入样本结果无效`);
        }
        if (ok) {
          assert(finiteMetrics(m, state), `${op.name} ${skill.name} ${l.level} 缺少有限指标`);
        } else assert.equal(m,null);
        // Release readiness must hold for every potential and module configuration, not only the default build.
        const ready=releaseAccepted(c,state,m);
        if (ready) for (const build of builds) for (let potential=1;potential<=maxPotential;potential++) {
          state.operator = {id:op.id,potential,...build};
          const result=calculate(state, { trace: false, withBreakdown: false });
          const independent = c.status === 'zero' && result.coverage.status === 'partial'
            && result.coverage.independentOnly && result.summary?.independentOnly
            && result.summary.attackRounds === 0 && result.summary.hitCount === 0
            && result.executions?.length === 1 && result.executions[0].trigger === 'explicitCount'
            && Number.isFinite(result.summary.scenarioDamage) && result.summary.scenarioDamage >= 0
            && result.summary.scenarioDamage === result.executions[0].total
            && result.coverage.evidenceIds?.includes(c.evidenceIds[0]);
          if ((!independent && result.coverage.status!==c.status) || !releaseAccepted(result.coverage,state,result.summary)) {
            return {level:l.level,status:c.status,ready:false,failedBuild:{...state.operator}};
          }
          if(c.status==='input') {
            const sample=calculate(withSampleInput(state), { trace: false, withBreakdown: false });
            if(sample.coverage.status!=='partial' || !releaseAccepted(sample.coverage,state,sample.summary)) {
              return {level:l.level,status:c.status,ready:false,failedBuild:{...state.operator},inputSample:true};
            }
          }
        }
        return {level:l.level,status:c.status,ready};
      });
      rows.push({id:`${op.id}:${skill.id}`,profession:op.profession,levels,ready:levels.length>0 && levels.every(l=>l.ready)});
    }
  }
  return rows;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  loadDataPackageSync();
  const rows = releaseMatrix();
  const levels = rows.flatMap(r=>r.levels);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  assert.equal(rows.length,978,'技能总数变化，请重新复核验收范围');
  assert.equal(levels.length,9729,'等级总数变化，请重新复核验收范围');
  const blocked = rows.filter(r=>!r.ready);
  const readyLevels=levels.filter(l=>l.ready).length;
  const count=(predicate)=>rows.filter(predicate).length;
  const countLevels=(predicate)=>levels.filter(predicate).length;
  const crosschecks=verifyCalculatorCrosschecks();
  const verifiedSkills=count(r=>r.levels.every(l=>l.status==='verified'));
  const summary={
    partial:[count(r=>r.levels.every(l=>l.status==='partial')),countLevels(l=>l.status==='partial')],
    zero:[count(r=>r.levels.every(l=>l.status==='zero')),countLevels(l=>l.status==='zero')],
    input:[count(r=>r.levels.every(l=>l.status==='input')),countLevels(l=>l.status==='input')],
  };
  console.log(`理论发布检查：${rows.length-blocked.length}/${rows.length} 技能、${readyLevels}/${levels.length} 档满足发布条件（部分口径 ${summary.partial[0]}/${summary.partial[1]}、零直接伤害 ${summary.zero[0]}/${summary.zero[1]}、待填面板或条件 ${summary.input[0]}/${summary.input[1]}）。`);
  console.log(`社区口径对账：${crosschecks.length} 个指标通过（ArkDPS，非实机验证）。实机证据：verified 状态 ${verifiedSkills} 个技能，release-evidence.json 登记 ${records.length} 条（独立统计，不阻断理论发布）。`);
  if (blocked.length) {
    console.error('禁止发布：存在未建模、无口径说明、输入校验失败或配置不一致的技能档。逐档状态见 reports/skill-coverage.json。');
    process.exitCode = 1;
  }
}
