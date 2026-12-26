import { encodeState } from '../application/share.js';
import { versions } from './workbench.js';

/** 供「复制 JSON」与调试使用：模块输出 + 指标 + trace。 */
export function buildJsonPayload(result, state) {
  return {
    schema: 'sh-ark-damage.result/v5',
    versions,
    configuration: encodeState(state),
    coverage: result.coverage,
    ...(result.scenarios?{scenarios:result.scenarios}:{}),
    mode: state.mode,
    modules: (result.modules ?? []).map((module) => ({
      id: module.id,
      name: module.name,
      enabled: module.enabled !== false,
      ...(module.facts && Object.keys(module.facts).length ? { facts: module.facts } : {}),
      effects: module.effects,
      ...(module.skillSegments ? { skillSegments: module.skillSegments } : {}),
      ...(module.damageComponents?.length ? { damageComponents: module.damageComponents } : {}),
      ...(module.warnings?.length ? { warnings: module.warnings } : {}),
      ...(module.notes?.length ? { notes: module.notes } : {}),
      ...(module.replaced ? { replaced: true } : {}),
    })),
    activeEffects: result.effects,
    damageComponents: result.damageComponents ?? [],
    ...(result.attackBreakdown ? { attackBreakdown: result.attackBreakdown } : {}),
    shared: result.shared,
    executions: result.executions,
    summary: result.summary,
    warnings: result.warnings,
    notes: result.notes,
  };
}
