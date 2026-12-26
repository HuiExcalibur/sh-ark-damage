/**
 * 业务层执行前绑定：固定分段关闭时点、末段倍率与执行前组件过滤。
 * 通用执行器只消费这里解析出的参数；本模块不复制 fixed-approval 的名单或专属数值。
 */
import { TALENT_RULES, getActiveDatasetVersion } from '../data/active-data.js';
import { DATASET_VERSION } from '../data/versions.js';
import { num as finite } from '../engine/format.js';
import { DEFAULT_WINDOW_SECONDS } from '../engine/timing.js';
import { fixedApproval } from './fixed-approval.js';
import { OXI_S3_REPEAT_PER_WAVE } from './skill-assumptions.js';
import { selectTalentVersion } from './templates/talents.js';

const hasAfterPart = approval => Boolean(approval?.parts?.some(part => part.id === 'after'));

/** 斩业星熊 S3 主动关闭时点，缺省为审核声明的自然时长。 */
export function fixedCloseAt(state, operator = state?.operator, skill = state?.skill) {
  const approval = fixedApproval(operator?.id, skill?.id);
  if (!hasAfterPart(approval)) return 0;
  const key = `${operator.id}:skill:${skill.id}:closeAt`;
  return Math.max(0, Math.min(approval.duration,
    Math.trunc(finite(state?.talentInputs?.[key], approval.duration))));
}

/** 仅窗口模式传入 fixed 组合；含关闭后阶段且提前关闭并覆盖时点时才启用分段。 */
export function resolveWindowComposition(rule, state, operator, skill, measure, windowDuration) {
  const composition = measure === 'window' ? rule?.data?.composition : null;
  if (composition?.type !== 'fixed') return { composition, closeAt: null };
  const approval = fixedApproval(operator?.id, skill?.id);
  if (!hasAfterPart(approval)) return { composition, closeAt: null };
  const closeAt = fixedCloseAt(state, operator, skill);
  if (!(closeAt < approval.duration && finite(windowDuration, DEFAULT_WINDOW_SECONDS) >= closeAt)) {
    return { composition: null, closeAt: null };
  }
  return { composition, closeAt };
}

/** 锏 S3 末段与主组共用「天生的武者」：按已选模组/潜能取攻击力倍率。 */
function resolveBlkkgtFinalSegment({ operator, panel, segments }) {
  if (segments.length !== 1) return segments;
  const [segment] = segments;
  if (segment?.damageType !== 'physical' || segment.hits !== 1) return segments;
  const rule = TALENT_RULES.get(operator.id)?.find(item => item.template === 'talent.attack-proc');
  if (!rule) return segments;
  const scale = selectTalentVersion(rule, panel)[1];
  return [{ ...segment, scale: Number((segment.scale * scale).toFixed(10)) }];
}

const rewriteFootprint = components => components.map(item => (
  item.id === 'oxi-flame-footprint' && item.trigger?.type === 'onAttack'
    ? { ...item, trigger: { type: 'explicitCount', count: item.hits ?? 1 }, hits: 1 }
    : item
));

/** 已审核业务绑定，按干员技能键查询；条目只读，不随单次求值修改。 */
const EXECUTION_BINDINGS = new Map([
  ['char_4065_judge:sk2', Object.freeze({
    periodicComponents: components => components.filter(item => (
      item.id === 'judge-thorns' && item.trigger.type === 'explicitCount'
    )),
  })],
  ['char_4247_oxi:sk2', Object.freeze({
    transformComponents: (components, facts) => (
      facts.composition?.type === 'fixed' ? rewriteFootprint(components) : components
    ),
  })],
  ['char_4247_oxi:sk3', Object.freeze({
    waveLimits: OXI_S3_REPEAT_PER_WAVE,
    transformComponents: (components, facts) => (
      facts.composition?.timing === 'waves' ? rewriteFootprint(components) : components
    ),
  })],
  ['char_423_blemsh:sk3', Object.freeze({
    components: ({ rule }) => [{
      id: 'blemsh-extra', name: '先贤化身 · 额外法术伤害', kind: 'additional', damageType: 'arts',
      hits: 1, base: { ref: 'finalAtk', scale: rule.data.arts }, trigger: { type: 'onAttack' },
    }],
  })],
  ['char_391_rosmon:normal', Object.freeze({
    normalOnly: true,
    components: ({ mod }) => [{
      id: 'rosmon-aftershock', name: '余震', kind: 'additional', damageType: 'physical',
      hits: mod === 'BOM-X' ? 2 : 1, base: { ref: 'finalAtk', scale: 0.5 }, trigger: { type: 'onAttack' },
    }],
  })],
  ['char_4116_blkkgt:sk3', Object.freeze({
    segments: resolveBlkkgtFinalSegment,
  })],
  ['char_4026_vulpis:sk2', Object.freeze({
    impactOnHitIds: Object.freeze(['talent-always-zhuixiong']),
  })],
]);

function bindingFor(input) {
  return EXECUTION_BINDINGS.get(`${input?.operator?.id}:${input?.skill?.id}`) ?? null;
}

/** 按当前干员技能绑定解析塔露拉 S3 同波追加次数上限；其他技能返回 null。 */
export function resolveWaveLimits(facts) {
  const binding = EXECUTION_BINDINGS.get(`${facts?.operatorId}:${facts?.skillId}`);
  return binding?.waveLimits ?? null;
}

/** 技能构建期业务绑定：瑕光 S3 附伤、迷迭香普攻余震与猎手普攻倍率。 */
export function resolveBuildContributions({ operator, skill, rule, mod }) {
  const effects = [];
  const components = [];
  const binding = bindingFor({ operator, skill });
  const normal = Boolean(skill?.normal);
  if (binding?.components && (!binding.normalOnly || normal)) {
    components.push(...binding.components({ operator, skill, rule, mod }));
  }
  if (normal && operator?.subProfession === '猎手') {
    effects.push({
      type: 'attackScale', mode: 'mult', value: mod === 'HUN-Y' ? 1.33 : 1.2,
      source: '猎手 · 消耗一发子弹', primaryOnly: true,
    });
  }
  return { effects, components };
}

/** 按当前干员技能解析技能附加段，其他干员技能保持原段不变。 */
export function resolveSkillSegments(operator, skill, panel, segments) {
  if (!Array.isArray(segments)) return segments;
  const binding = EXECUTION_BINDINGS.get(`${operator?.id}:${skill?.id}`);
  return binding?.segments
    ? binding.segments({ operator, skill, panel, segments })
    : segments;
}

/** 执行前按当前干员技能绑定处理附伤过滤、足迹整窗化与受击反伤。 */
export function prepareExecution(plan, input) {
  const facts = plan.facts;
  const binding = bindingFor(input);
  if (facts.subject || facts.tickOnly) {
    // 停攻期间的周期伤害不触发随击附伤。荆棘环身由受击独立触发。
    plan.damageComponents = facts.tickOnly && binding?.periodicComponents
      ? binding.periodicComponents(plan.damageComponents)
      : [];
  }
  if (binding?.transformComponents) {
    plan.damageComponents = binding.transformComponents(plan.damageComponents, facts);
  }
  if (facts.primaryUnit === 'impact' && facts.composition?.type !== 'fixed') {
    const currentPackage = (getActiveDatasetVersion() ?? DATASET_VERSION) === DATASET_VERSION;
    const allowedOnHitIds = currentPackage && Array.isArray(binding?.impactOnHitIds)
      ? binding.impactOnHitIds : [];
    plan.damageComponents = plan.damageComponents.filter(item => (
      item.trigger.type === 'explicitCount'
      || (item.trigger.type === 'onHit' && allowedOnHitIds.includes(item.id))
    ));
    const counter = plan.damageComponents.find(item => item.id === 'astx-counter');
    if (counter) facts.primaryTrigger = counter.trigger;
  }
  return plan;
}
