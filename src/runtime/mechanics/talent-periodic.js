import { SKILL_RULES } from '../data/active-data.js';
import { conditionInputOn } from './condition-inputs.js';
import { isCurrentPackage } from './assumption-helpers.js';
import { layerCount, layerNumber, num, periodic, tickCount } from './talent-inputs.js';

export function registerTalentPeriodicRules(rules) {
  // ---------------------------------------------------------- 2.7 批 A：五名本体周期伤害天赋
  // 维伊 · 战争技艺（第二天赋）：固定法伤，5 跳；Y 模组二/三级 100/120 且上限 4 层。
  const veenWarCraft = panel => {
    const mod = panel.module?.type === 'MSC-Y' && panel.moduleStage >= 2;
    if (mod) return { tick: panel.moduleStage === 2 ? 100 : 120, maxTicks: 5, maxLayers: 4 };
    return { tick: 90, maxTicks: 5, maxLayers: 3 };
  };
  const VEEN_TICKS = num('char_4226_veen:talent:2:ticks', '战争技艺有效跳数',
    '中毒持续 5 秒、每秒 1 跳；默认满 5 跳，填 0 不计战争技艺。不推算储存/转置能量弹道。', 5, '跳');
  const VEEN_LAYERS = layerNumber('char_4226_veen:talent:2:layers', '战争技艺叠加层数',
    '每秒伤害按层数线性叠加：基础最多 3 层，Y 模组二、三级最多 4 层；默认按上限满层。',
    panel => veenWarCraft(panel).maxLayers);

  // 隐德来希 · 萃血（第一天赋）：固定法伤，5 跳（REA-Y3 6 跳）；潜能 5 每跳 +50。
  const etlchiEssence = panel => {
    const p5 = panel.selectedPotential >= 5;
    const y = panel.module?.type === 'REA-Y' && panel.moduleStage >= 2;
    if (y && panel.moduleStage === 3) return { tick: p5 ? 500 : 450, maxTicks: 6 };
    if (y) return { tick: p5 ? 400 : 350, maxTicks: 5 };
    return { tick: p5 ? 250 : 200, maxTicks: 5 };
  };
  const ETLCHI_TICKS = num('char_4010_etlchi:talent:1:ticks', '萃血有效跳数',
    '持续 5 秒、每秒 1 跳（REA-Y 三级持续 6 秒）；默认满跳，填 0 不计萃血。重复施加仅刷新持续时间，不叠层。',
    panel => etlchiEssence(panel).maxTicks, '跳');

  // 阿斯卡纶 · 死亡拘审（第一天赋）：每秒 10% 当前攻击力（AMB-X 二/三级 11%），持续 25/27/30 秒，最多 3 层。
  const asclnJudgement = panel => {
    const x = panel.module?.type === 'AMB-X' && panel.moduleStage >= 2;
    if (x && panel.moduleStage === 3) return { scale: 0.11, maxTicks: 30, maxLayers: 3 };
    if (x) return { scale: 0.11, maxTicks: 27, maxLayers: 3 };
    return { scale: 0.10, maxTicks: 25, maxLayers: 3 };
  };
  const ASCLN_TICKS = num('char_4132_ascln:talent:1:ticks', '死亡拘审有效跳数',
    '每秒 1 跳；基础持续 25 秒（AMB-X 二级 27 秒、三级 30 秒），默认满跳，填 0 不计死亡拘审。不推算刷新与退场。',
    panel => asclnJudgement(panel).maxTicks, '跳');
  const ASCLN_LAYERS = layerNumber('char_4132_ascln:talent:1:layers', '死亡拘审叠加层数',
    '攻击已有该效果的目标叠加 1 层并重置持续时间，最多 3 层；按所选层数线性乘每跳伤害，默认满 3 层。', 3);

  // 妮芙 · 失魂（第一天赋）：目标处于凋亡损伤爆发期间，每秒 40% 攻击力元素伤害（PRI-Y 每 0.8/0.7 秒一跳）；
  // 二技能命中时按技能等级 60%–100% 攻击力计算。
  const NYMPH_S2_SCALES = Object.freeze([0.6, 0.6, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1]);
  const nymphLingering = panel => {
    const y = panel.module?.type === 'PRI-Y' && panel.moduleStage >= 2;
    const maxTicks = panel.moduleStage === 3 && y ? 21 : y ? 18 : 15;
    return { scale: 0.4, maxTicks };
  };
  const NYMPH_TICKS = num('char_4146_nymph:talent:1:ticks', '失魂有效跳数',
    '按目标处于凋亡损伤爆发期间估算：基础每秒 1 跳、15 秒满 15 跳；PRI-Y 二级每 0.8 秒、18 跳，三级每 0.7 秒、21 跳。填 0 不计失魂。',
    panel => nymphLingering(panel).maxTicks, '跳');
  const NYMPH_BURST = {
    type: 'checkbox', key: 'char_4146_nymph:talent:1:necrosisBurst', label: '目标处于凋亡损伤爆发期间',
    hint: '开启按攻击处于凋亡损伤爆发期间的目标计入失魂；关闭不计。不累计凋亡损伤、不推算爆发开始与结束。',
  };

  // 余 · 礼尚往来（第一天赋）：阻挡目标时每秒 40% 攻击力法伤。
  const YU_TICKS = num('char_2026_yu:talent:1:ticks', '礼尚往来有效跳数',
    '目标被自身阻挡时每秒 1 跳法伤；按输入的有效跳数（0–30）汇总，默认按 30 跳观察上限，可调低或填 0。不推算阻挡中断。', 30, '跳');
  const YU_BLOCKED = {
    type: 'checkbox', key: 'char_2026_yu:talent:1:blockingTarget', label: '目标被自身阻挡',
    hint: '勾选按自身阻挡目标计入礼尚往来的法术持续伤害；关闭不计。不推断目标阻挡状态，不计灼燃损伤与庇护。',
  };
  rules.get('char_4226_veen').push(
    {
      name: '战争技艺', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['仅按有效跳数与层数汇总，不推算储存/转置能量弹道、减速或重复刷新顺序。'],
      evaluate({ panel, inputs, context }) {
        const data = veenWarCraft(panel);
        const ticks = tickCount(VEEN_TICKS, inputs[VEEN_TICKS.key], data.maxTicks);
        const layers = layerCount(VEEN_LAYERS, inputs[VEEN_LAYERS.key], data.maxLayers);
        if (!(layers > 0)) return { missing: ['战争技艺叠加层数为 0，未计入战争技艺'] };
        if (!(ticks > 0)) return { missing: ['战争技艺有效跳数为 0，未计入战争技艺'] };
        return { components: [periodic({
          id: 'veen-war-craft', name: '战争技艺',
          base: { value: data.tick * layers }, ticks,
          absolute: ['sk1', 'sk2', 'sk3'].includes(context?.skillId),
        })] };
      },
    },
    { name: '战争技艺', template: 'talent.input-only', input: VEEN_TICKS },
    { name: '战争技艺', template: 'talent.input-only', input: VEEN_LAYERS },
  );
  rules.set('char_4010_etlchi', [
    {
      name: '萃血', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['仅按有效跳数汇总，不推算重复施加刷新、偷取生命上限与自身回复。'],
      evaluate({ panel, inputs, context }) {
        const data = etlchiEssence(panel);
        const ticks = tickCount(ETLCHI_TICKS, inputs[ETLCHI_TICKS.key], data.maxTicks);
        if (!(ticks > 0)) return { missing: ['萃血有效跳数为 0，未计入萃血'] };
        return { components: [periodic({
          id: 'etlchi-essence', name: '萃血', base: { value: data.tick }, ticks,
          absolute: context?.skillId === 'sk3',
        })] };
      },
    },
    { name: '萃血', template: 'talent.input-only', input: ETLCHI_TICKS },
  ]);
  rules.set('char_4132_ascln', [
    {
      name: '死亡拘审', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['仅按有效跳数与层数汇总，不推算叠加刷新、退场结束或减速。'],
      evaluate({ panel, inputs, context }) {
        const data = asclnJudgement(panel);
        const ticks = tickCount(ASCLN_TICKS, inputs[ASCLN_TICKS.key], data.maxTicks);
        const layers = layerCount(ASCLN_LAYERS, inputs[ASCLN_LAYERS.key], data.maxLayers);
        if (!(layers > 0)) return { missing: ['死亡拘审叠加层数为 0，未计入死亡拘审'] };
        if (!(ticks > 0)) return { missing: ['死亡拘审有效跳数为 0，未计入死亡拘审'] };
        return { components: [periodic({
          id: 'ascln-judgement', name: '死亡拘审', base: { ref: 'finalAtk', scale: data.scale * layers }, ticks,
          absolute: context?.skillId === 'sk2' || context?.skillId === 'sk3',
        })] };
      },
    },
    { name: '死亡拘审', template: 'talent.input-only', input: ASCLN_TICKS },
    { name: '死亡拘审', template: 'talent.input-only', input: ASCLN_LAYERS },
  ]);
  rules.set('char_4146_nymph', [
    {
      name: '失魂', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['仅按有效跳数汇总，不推算凋亡损伤积累、爆发时长或二技能的伤害倍率提升。'],
      evaluate({ panel, inputs, context }) {
        const data = nymphLingering(panel);
        if (!conditionInputOn(NYMPH_BURST, inputs[NYMPH_BURST.key])) {
          return { missing: ['未勾选「目标处于凋亡损伤爆发期间」，未计入失魂'] };
        }
        const ticks = tickCount(NYMPH_TICKS, inputs[NYMPH_TICKS.key], data.maxTicks);
        if (!(ticks > 0)) return { missing: ['失魂有效跳数为 0，未计入失魂'] };
        // 二技能命中处于凋亡损伤爆发期间的单位时，失魂每跳倍率按技能等级为 60%–100% 攻击力。
        const current = isCurrentPackage();
        const levelIndex = Math.max(0, Math.min(NYMPH_S2_SCALES.length - 1,
          Math.trunc(Number(context?.skillLevel) || 10) - 1));
        const scale = context?.skillId === 'sk2'
          ? (current ? NYMPH_S2_SCALES[levelIndex] : 1)
          : data.scale;
        return { components: [periodic({
          id: 'nymph-lingering', name: '失魂', damageType: 'elemental',
          base: { ref: 'finalAtk', scale }, ticks,
          absolute: context?.skillId === 'sk3'
            || (context?.skillId === 'sk2' && current)
            || (context?.skillId === 'sk1' && SKILL_RULES.get('char_4146_nymph:sk1')?.kind === 'steady'),
        })] };
      },
    },
    { name: '失魂', template: 'talent.input-only', input: NYMPH_TICKS },
    { name: '失魂', template: 'talent.input-only', input: NYMPH_BURST },
  ]);
  rules.set('char_2026_yu', [
    {
      name: '礼尚往来', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['只计法术持续伤害；庇护、灼燃损伤与回复未计入，不推算阻挡中断或重复刷新。'],
      evaluate({ panel, inputs, context }) {
        if (!conditionInputOn(YU_BLOCKED, inputs[YU_BLOCKED.key])) {
          return { missing: ['未勾选「目标被自身阻挡」，未计入礼尚往来'] };
        }
        const ticks = tickCount(YU_TICKS, inputs[YU_TICKS.key], YU_TICKS.max);
        if (!(ticks > 0)) return { missing: ['礼尚往来有效跳数为 0，未计入礼尚往来'] };
        return { components: [periodic({
          id: 'yu-hospitality', name: '礼尚往来',
          base: { ref: 'finalAtk', scale: 0.4 }, ticks,
          absolute: context?.skillId === 'sk1'
            || (context?.skillId === 'sk2' && SKILL_RULES.get('char_2026_yu:sk2')?.kind === 'steady')
            || (context?.skillId === 'sk3' && SKILL_RULES.get('char_2026_yu:sk3')?.kind === 'steady'),
        })] };
      },
    },
    { name: '礼尚往来', template: 'talent.input-only', input: YU_TICKS },
    { name: '礼尚往来', template: 'talent.input-only', input: YU_BLOCKED },
  ]);

  // ---------------------------------------------------------- 2.7 批 B：周期伤害与一次性触发（机械师/国度/冻河/塔露拉）
  const mcnistCombatII = panel => ({
    scale: 0.5, maxTicks: 30,
  });
  const MCNIST_TICKS = num('char_4230_mcnist:talent:8:ticks', '战斗精通Ⅱ有效跳数',
    '在【沉沦者的黑流树海】中，机械师本体对阻挡目标每秒 1 跳 50% 攻击力法伤；仅计本体一份，不含召唤物。按有效跳数（0–30）汇总，默认 30 跳。',
    panel => mcnistCombatII(panel).maxTicks, '跳');
  const MCNIST_BLOCKED = {
    type: 'checkbox', key: 'char_4230_mcnist:talent:8:blockedTarget', label: '目标被机械师本体阻挡（黑流树海）',
    hint: '开启按【沉沦者的黑流树海】中本体阻挡目标计入每秒 50% 攻击力法伤；关闭不计。不推断阻挡状态，不含召唤物那份伤害。',
  };
  rules.set('char_4230_mcnist', [
    {
      name: '战斗精通Ⅱ', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['只计机械师本体对阻挡目标的一份；召唤物那份伤害、阻挡状态变化与模式其他效果未计入。'],
      evaluate({ inputs, context }) {
        if (!conditionInputOn(MCNIST_BLOCKED, inputs[MCNIST_BLOCKED.key])) {
          return { missing: ['未勾选「目标被机械师本体阻挡（黑流树海）」，未计入战斗精通Ⅱ'] };
        }
        const ticks = tickCount(MCNIST_TICKS, inputs[MCNIST_TICKS.key], 30);
        if (!(ticks > 0)) return { missing: ['战斗精通Ⅱ有效跳数为 0，未计入战斗精通Ⅱ'] };
        return { components: [periodic({
          id: 'mcnist-combat-ii', name: '战斗精通Ⅱ',
          base: { ref: 'finalAtk', scale: 0.5 }, ticks,
          absolute: context?.skillId === 'sk1'
            || (context?.skillId === 'sk3' && SKILL_RULES.get('char_4230_mcnist:sk3')?.kind === 'steady')
            || (context?.skillId === 'sk2' && isCurrentPackage()),
        })] };
      },
    },
    { name: '战斗精通Ⅱ', template: 'talent.input-only', input: MCNIST_TICKS },
    { name: '战斗精通Ⅱ', template: 'talent.input-only', input: MCNIST_BLOCKED },
  ]);

  const dminonCollapse = panel => {
    const x = panel.module?.type === 'AMB-X' && panel.moduleStage >= 2;
    if (x && panel.moduleStage === 3) return { scale: 0.20, maxTicks: 30 };
    if (x) return { scale: 0.17, maxTicks: 30 };
    return { scale: 0.13, maxTicks: 30 };
  };
  const DMINON_TICKS = num('char_4246_dminon:talent:1:ticks', '实质坍缩有效跳数',
    '国度内地面敌人每秒 1 跳：基础 13% 攻击力法伤，AMB-X 二级 17%、三级 20%。按有效跳数（0–30）汇总，默认 30 跳；不推算国度位置或持续时间。',
    30, '跳');
  const DMINON_DOMAIN = {
    type: 'checkbox', key: 'char_4246_dminon:talent:1:inDomain', label: '目标在国度内且为地面',
    hint: '开启按目标处于国度内且为地面敌人计入实质坍缩；关闭不计。不推断国度地形或站位，不叠加多个国度。',
  };
  const DMINON_LEAVE = {
    type: 'checkbox', key: 'char_4246_dminon:talent:2:leavingField', label: '本次窗口本体离场',
    hint: '开启按本次窗口内本体离场一次计入此身为界；关闭不计。不推断再部署或击倒时机，每次部署最多一次。',
  };
  const DMINON_LEAVE_DOMAIN = {
    type: 'checkbox', key: 'char_4246_dminon:talent:2:inDomainGround', label: '目标位于国度内且为地面',
    hint: '开启按目标处于国度内且为地面敌人计入此身为界；关闭不计。不推断国度位置或地形。',
  };
  rules.set('char_4246_dminon', [
    {
      name: '实质坍缩', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['仅按有效跳数汇总，不推算国度位置、持续时间、攻速降低或退场清除。'],
      evaluate({ panel, inputs, context }) {
        if (!conditionInputOn(DMINON_DOMAIN, inputs[DMINON_DOMAIN.key])) {
          return { missing: ['未勾选「目标在国度内且为地面」，未计入实质坍缩'] };
        }
        const data = dminonCollapse(panel);
        const ticks = tickCount(DMINON_TICKS, inputs[DMINON_TICKS.key], data.maxTicks);
        if (!(ticks > 0)) return { missing: ['实质坍缩有效跳数为 0，未计入实质坍缩'] };
        return { components: [periodic({
          id: 'dminon-collapse', name: '实质坍缩',
          base: { ref: 'finalAtk', scale: data.scale }, ticks,
          absolute: context?.skillId === 'sk1' || context?.skillId === 'sk3'
            || (context?.skillId === 'sk2' && SKILL_RULES.get('char_4246_dminon:sk2')?.kind === 'steady'),
        })] };
      },
    },
    { name: '实质坍缩', template: 'talent.input-only', input: DMINON_TICKS },
    { name: '实质坍缩', template: 'talent.input-only', input: DMINON_DOMAIN },
    {
      name: '此身为界', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['离场一次性法伤按独立触发次数结算，不乘攻击轮数；不计晕眩、国度消失时序与延迟伤害。'],
      evaluate({ panel, inputs }) {
        const missing = [];
        if (!conditionInputOn(DMINON_LEAVE, inputs[DMINON_LEAVE.key])) missing.push('未勾选「本次窗口本体离场」，未计入此身为界');
        if (!conditionInputOn(DMINON_LEAVE_DOMAIN, inputs[DMINON_LEAVE_DOMAIN.key])) missing.push('未勾选「目标位于国度内且为地面」，未计入此身为界');
        if (missing.length) return { missing };
        const scale = panel.selectedPotential >= 5 ? 6 : 5;
        return { components: [{
          id: 'dminon-leaving', name: '此身为界', kind: 'additional', damageType: 'arts',
          base: { ref: 'finalAtk', scale }, trigger: { type: 'explicitCount', count: 1 }, hits: 1,
        }] };
      },
    },
    { name: '此身为界', template: 'talent.input-only', input: DMINON_LEAVE },
    { name: '此身为界', template: 'talent.input-only', input: DMINON_LEAVE_DOMAIN },
  ]);

  const tockaSnow = panel => ({ maxTicks: panel.selectedPotential >= 5 ? 8 : 6 });
  const TOCKA_TICKS = num('char_4244_tocka:talent:2:ticks', '雪的印痕有效跳数',
    '施加触发型效果后的下次普攻命中时，目标每秒受到 80% 攻击力法伤；基础持续 6 秒 6 跳，潜能 5 持续 8 秒 8 跳。填 0 不计。',
    panel => tockaSnow(panel).maxTicks, '跳');
  const TOCKA_APPLIED = {
    type: 'checkbox', key: 'char_4244_tocka:talent:2:appliedAndHit', label: '已施加触发型效果且本次普攻命中',
    hint: '开启按目标已获得触发型效果且本次普攻命中计入雪的印痕持续法伤；关闭不计。不推断施加时机、虚弱或溅射其他目标。',
  };
  rules.set('char_4244_tocka', [
    {
      name: '雪的印痕', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['仅按有效跳数汇总持续法伤；不计 20% 虚弱、范围溅射的其他目标或再次触发。'],
      evaluate({ panel, inputs, context }) {
        if (!conditionInputOn(TOCKA_APPLIED, inputs[TOCKA_APPLIED.key])) {
          return { missing: ['未勾选「已施加触发型效果且本次普攻命中」，未计入雪的印痕'] };
        }
        const ticks = tickCount(TOCKA_TICKS, inputs[TOCKA_TICKS.key], tockaSnow(panel).maxTicks);
        if (!(ticks > 0)) return { missing: ['雪的印痕有效跳数为 0，未计入雪的印痕'] };
        return { components: [periodic({
          id: 'tocka-snowmark', name: '雪的印痕',
          base: { ref: 'finalAtk', scale: 0.8 }, ticks,
          absolute: context?.skillId === 'sk3'
            && SKILL_RULES.get('char_4244_tocka:sk3')?.kind === 'steady',
        })] };
      },
    },
    { name: '雪的印痕', template: 'talent.input-only', input: TOCKA_TICKS },
    { name: '雪的印痕', template: 'talent.input-only', input: TOCKA_APPLIED },
  ]);

  const oxiFlame = panel => {
    const p5 = panel.selectedPotential >= 5;
    return { scale: p5 ? 0.15 : 0.12, maxTicks: p5 ? 13 : 10 };
  };
  const OXI_TICKS = num('char_4247_oxi:talent:2:ticks', '我即火焰足迹有效跳数',
    '目标站在足迹上每 0.3 秒受 12% 攻击力法伤，持续 3 秒约 10 跳；潜能 5 为每跳 15%、持续 4 秒约 13 跳。按有效受击跳数汇总，填 0 不计。',
    panel => oxiFlame(panel).maxTicks, '跳');
  rules.get('char_4247_oxi').push(
    {
      name: '我即火焰', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['仅按有效受击跳数汇总足迹法伤；不计灼燃损伤积累、足迹位置、最多 25 格与多片足迹重叠。'],
      evaluate({ panel, inputs, context }) {
        const data = oxiFlame(panel);
        const ticks = tickCount(OXI_TICKS, inputs[OXI_TICKS.key], data.maxTicks);
        if (!(ticks > 0)) return { missing: ['我即火焰有效跳数为 0，未计入我即火焰'] };
        return { components: [periodic({
          id: 'oxi-flame-footprint', name: '我即火焰',
          base: { ref: 'finalAtk', scale: data.scale }, ticks,
          absolute: context?.skillId === 'sk1' && isCurrentPackage(),
        })] };
      },
    },
    { name: '我即火焰', template: 'talent.input-only', input: OXI_TICKS },
  );
}
