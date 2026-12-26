import { conditionInputLayers } from './condition-inputs.js';

const effectiveTickSkills = new Map();
export function effectiveTickEntry(key, level) {
  const entry = effectiveTickSkills.get(key);
  if (!entry) return null;
  const index = Math.max(0, Math.trunc(Number(level) || 10) - 1);
  const atLevel = value => Array.isArray(value) ? (value[index] ?? value.at(-1)) : value;
  const nominal = atLevel(entry.nominal);
  const max = entry.max == null ? nominal : atLevel(entry.max);
  const input = {
    type: 'number', key: key.replace(/^([^:]+):/, '$1:skill:') + ':explicitCount',
    label: entry.label, min: 0, max, default: nominal, step: 1, unit: entry.unit,
    hint: entry.hint(nominal, max),
  };
  return { input, note: count => entry.note(nominal, count), missing: entry.missing };
}
export function effectiveTickShot(operatorId, skillId, level, inputs) {
  const spec = effectiveTickEntry(`${operatorId}:${skillId}`, level);
  if (!spec) return null;
  const rounds = conditionInputLayers(spec.input, null, inputs?.[spec.input.key]);
  return {
    rounds,
    ...(rounds === 0 ? { counter: true } : {}),
    note: spec.note(rounds),
    ...(spec.missing ? { missing: spec.missing } : {}),
  };
}

effectiveTickSkills.set("char_450_necras:sk2", {
  label: "折朽有效跳数",
  nominal: 24,
  unit: "跳",
  hint: (nominal, max) => `折朽每 0.5 秒一跳，12 秒标称 ${nominal} 跳；按同一目标链接未中断的实际有效跳数填写 0–${max}，不推演中断或第二目标。`,
  note: (nominal, count) => `按整次释放估算：链接未中断时对一个目标每 0.5 秒一跳，12 秒标称 ${nominal} 跳，当前按 ${count} 跳汇总（原始单跳倍率不变）。不计第二目标、仆役或召唤物生成。`,
  missing: "仅按输入有效跳数汇总，首跳时点未核实。",
});

effectiveTickSkills.set("char_4229_aphris:sk2", {
  label: "临界瞬爆有效跳数",
  nominal: 16,
  unit: "跳",
  hint: (nominal, max) => `临界瞬爆持续 8 秒、每 0.5 秒一跳，标称 ${nominal} 跳；按光束命中同一目标的实际有效覆盖跳数填写 0–${max}，不推演转向。`,
  note: (nominal, count) => `按整次释放估算：光束持续 8 秒、每 0.5 秒一跳，标称 ${nominal} 跳，当前按 ${count} 跳汇总（原始单跳倍率不变）。只算同一目标连续覆盖，不计转向。`,
  missing: "仅按输入有效覆盖跳数汇总，首跳时点未核实。",
});

effectiveTickSkills.set("char_4010_etlchi:sk2", {
  label: "绯红壁合有效跳数",
  nominal: 24,
  unit: "跳",
  hint: (nominal, max) => `绯红壁合停攻，每 0.5 秒对单处血镰范围内目标造成一跳，12 秒标称 ${nominal} 跳；按实际有效跳数填写 0–${max}，不叠加第二处血镰。`,
  note: (nominal, count) => `按整次释放估算：停攻，每 0.5 秒造成单处血镰一跳，12 秒标称 ${nominal} 跳，当前按 ${count} 跳汇总（原始单跳倍率不变）。不叠加第二处血镰。`,
  missing: "仅按输入有效跳数汇总；首跳时点与第二处血镰重叠待核。",
});

effectiveTickSkills.set("char_4056_titi:sk2", {
  label: "封护有效跳数",
  nominal: [10,10,10,12,12,12,15,15,15,15],
  unit: "跳",
  hint: (nominal, max) => `封护停攻，可受伤的沉睡目标每秒一跳；当前等级持续 ${nominal} 秒，标称 ${nominal} 跳；按实际有效跳数填写 0–${max}。`,
  note: (nominal, count) => `按整次释放估算：停攻，可受伤的沉睡目标每秒一跳，技能倍率乘第一天赋，${nominal} 秒标称 ${nominal} 跳，当前按 ${count} 跳汇总（原始单跳倍率不变）。不计普攻、静止附伤与沉睡施加/苏醒并发伤害。`,
  missing: "仅按输入有效跳数汇总；不计攻击范围外目标，首跳时点待核。",
});

effectiveTickSkills.set("char_4202_haruka:sk3", {
  label: "夏末游鳞有效浮空跳数",
  nominal: [2,2,2,3,3,3,4,4,4,4],
  max: 4,
  unit: "跳",
  hint: (nominal, max) => `夏末游鳞只计敌人攻击浮泡后成功浮空期间每秒一次法术伤害；当前等级单次浮空 ${nominal} 秒，标称 ${nominal} 跳；按实际有效浮空跳数填写 0–${max}，不计治疗与其他目标。`,
  note: (nominal, count) => `按整次释放估算：只计成功浮空期间每秒一次法术伤害，当前等级单次浮空 ${nominal} 秒、标称 ${nominal} 跳，当前按 ${count} 跳汇总（原始单跳倍率不变）。单次上限 4。不计治疗与其他目标。`,
  missing: "不推算浮泡受击频率、多次浮空或治疗量；首跳时点未核实。",
});

effectiveTickSkills.set("char_1040_blaze2:sk1", {
  label: "炙手之援有效跳数",
  nominal: 20,
  unit: "跳",
  hint: (nominal, max) => `炙手之援火圈持续 20 秒、每秒一跳，标称 ${nominal} 跳；按同一目标实际有效跳数填写 0–${max}，不推算提前离场。`,
  note: (nominal, count) => `按整次释放估算：火圈持续 20 秒、每秒一跳，标称 ${nominal} 跳，当前按 ${count} 跳汇总（原始单跳倍率不变）。按施加时攻击力估算，不含灼燃损伤与熔点引爆。`,
  missing: "仅按输入有效跳数汇总，首跳时点未核实；持续时间取自技能文字（数据时长字段为空）；不含灼燃损伤与熔点引爆。",
});

effectiveTickSkills.set("char_1042_phatm2:sk2", {
  label: "群体性谵妄有效跳数",
  nominal: 12,
  unit: "跳",
  hint: (nominal, max) => `群体性谵妄的召唤物退场后 6 秒内每 0.5 秒一跳，标称 ${nominal} 跳；按同一目标实际有效跳数填写 0–${max}，不推算部署与退场时机。`,
  note: (nominal, count) => `按整次释放估算：本能的召唤退场后 6 秒内每 0.5 秒一跳，标称 ${nominal} 跳，当前按 ${count} 跳汇总（原始单跳倍率不变）。不含神经损伤及普攻。`,
  missing: "仅按输入有效跳数汇总，首跳时点未核实；持续时间取自技能文字（数据时长字段为空）；未按召唤物部署时记录的攻击力估算。",
});

effectiveTickSkills.set("char_472_pasngr:sk3", {
  label: "辉煌裂片有效命中次数",
  nominal: 8,
  unit: "次",
  hint: (nominal, max) => `辉煌裂片单个雷暴持续 4 秒、每 0.5 秒一跳，标称 ${nominal} 次；按同一目标实际有效命中次数填写 0–${max}，不计充能与其他目标。`,
  note: (nominal, count) => `按整次释放估算：单个雷暴持续 4 秒、每 0.5 秒一跳，标称 ${nominal} 次，当前按 ${count} 次汇总（原始单跳倍率不变）。不计跳跃目标与充能次数。`,
  missing: "仅按输入有效命中次数汇总，首击时点与条件天赋、穿抗未核实；持续时间取自技能文字（数据时长字段为空）。",
});

effectiveTickSkills.set("char_4133_logos:sk2", {
  label: "提喻有效跳数",
  nominal: 40,
  unit: "跳",
  hint: (nominal, max) => `提喻锁定同一目标，每 0.5 秒造成一次法术伤害，20 秒标称 ${nominal} 跳；按当前等级初始单跳倍率固定汇总，按实际有效跳数填写 0–${max}（默认 ${nominal}），仅作固定初始倍率参考，未计锁定渐增、重锁、打断与首跳边界。`,
  note: (nominal, count) => `20 秒、每 0.5 秒一跳标称 ${nominal} 跳，当前按 ${count} 跳 × 本等级初始单跳倍率（专三 75%）汇总；仅作固定初始倍率参考，未计锁定渐增、重锁、打断与首跳边界。剜魂具辞按条件保留，语汇演化附伤按单跳口径过滤未计入。`,
  missing: "仅作固定初始倍率参考，未计锁定渐增、重锁、打断和首跳边界；剜魂具辞按条件保留，语汇演化附伤按单跳口径过滤未计入。",
});
