import { SKILL_RULES } from '../data/active-data.js';
import { conditionInputOn } from './condition-inputs.js';
import { nearl2Window } from './nearl2-window.js';
import { countInput, num, tickCount } from './talent-inputs.js';

export function registerTalentTriggerRules(rules) {
  // ---------------------------------------------------------- 2.7 批 D：一次性与受击反伤（耀骑士临光 / 玛恩纳 / 斥罪 / 林）
  const nearl2Valor = panel => {
    const y = panel.module?.type === 'DRE-Y' && panel.moduleStage >= 2;
    return y
      ? { scale: panel.moduleStage === 3 ? 1 : 0.8, maxTriggers: 2 }
      : { scale: 0.8, maxTriggers: 1 };
  };
  const NEARL2_COUNT = countInput('char_1014_nearl2:talent:1:explicitCount', '不畏苦暗触发次数',
    '部署时对周围四格造成一次伤害；DRE-Y 二级及以上部署时及首次被击倒时各触发一次（最多 2 次）。默认按 1 次估算，填 0 不计；次数仅在高级配置生效。不推断部署或击倒时机，不计晕眩。',
    panel => nearl2Valor(panel).maxTriggers);
  const NEARL2_S3_COUNT = {
    ...num('char_1014_nearl2:skill:sk3:explicitCount', '技能期间首次被击倒次数',
      '不计部署伤害。只有首次被击倒发生在本次技能内时才填 1，按当前攻击力计入不畏苦暗。免死后的攻速另按所选状态固定计算。', 1, '次'),
    default: 0,
  };
  const nearl2CanTrigger = (panel, context) => !nearl2Window(context) || nearl2Valor(panel).maxTriggers === 2;
  const NEARL2_SURROUND = {
    type: 'checkbox', key: 'char_1014_nearl2:talent:1:inSurrounding', label: '目标位于周围四格',
    hint: '开启按当前目标处于周围四格计入不畏苦暗真实伤害；关闭不计。不推断站位。',
  };
  const NEARL2_KAZIMIERZ = {
    type: 'checkbox', key: 'char_1014_nearl2:talent:1:prevKazimierz', label: '上一名部署干员势力为【卡西米尔】',
    hint: '开启按每次触发额外造成一次伤害计入（每次触发 2 段）；关闭按每次触发 1 段计入。不推断部署顺序。',
  };
  rules.set('char_1014_nearl2', [
    {
      name: '不畏苦暗', template: 'talent.reviewed', shareFeature: 'talents-v1',
      evaluate({ panel, inputs, context }) {
        const window = nearl2Window(context);
        if (!nearl2CanTrigger(panel, context)) return { note: '部署时的伤害不在耀阳颔首窗口内。' };
        const data = nearl2Valor(panel);
        const input = window ? NEARL2_S3_COUNT : NEARL2_COUNT;
        const triggers = tickCount(input, inputs[input.key], window ? 1 : data.maxTriggers);
        if (window && !triggers) return { note: '本次技能内未计首次被击倒的真伤。' };
        const missing = window ? [] : ['仅按输入触发次数汇总部署时与首次被击倒时的真实伤害，按当前最终攻击力结算；不推断触发时机，不计晕眩。'];
        if (!conditionInputOn(NEARL2_SURROUND, inputs[NEARL2_SURROUND.key])) {
          return { missing: [...missing, '未勾选「目标位于周围四格」，未计入不畏苦暗'] };
        }
        if (!(triggers > 0)) return { missing: [...missing, '不畏苦暗触发次数为 0，未计入不畏苦暗'] };
        const extra = conditionInputOn(NEARL2_KAZIMIERZ, inputs[NEARL2_KAZIMIERZ.key]);
        if (!extra) missing.push('未勾选「上一名部署干员势力为【卡西米尔】」，每次触发按 1 段计入');
        return {
          components: [{
            id: 'nearl2-valor', name: '不畏苦暗', kind: 'additional', damageType: 'true',
            base: { ref: 'finalAtk', scale: data.scale },
            trigger: { type: 'explicitCount', count: triggers }, hits: extra ? 2 : 1,
          }],
          missing,
        };
      },
    },
    { name: '不畏苦暗', template: 'talent.input-only', input: NEARL2_COUNT, applies: (_, context) => !nearl2Window(context) },
    { name: '不畏苦暗', template: 'talent.input-only', input: NEARL2_S3_COUNT,
      applies: (panel, context) => nearl2Window(context) && nearl2CanTrigger(panel, context) },
    { name: '不畏苦暗', template: 'talent.input-only', input: NEARL2_SURROUND, applies: nearl2CanTrigger },
    { name: '不畏苦暗', template: 'talent.input-only', input: NEARL2_KAZIMIERZ, applies: nearl2CanTrigger },
  ]);

  const MLYNAR_REFLECT = {
    type: 'checkbox', key: 'char_4064_mlynar:talent:2:selfReflect', label: '本次反伤仅取本体受击',
    hint: '开启按本体受到攻击时对攻击者（当前目标）反弹真实伤害计入；关闭不计。其他卡西米尔干员受击触发的部分属团队事件不计，不推断敌方攻击、嘲讽或减伤。',
  };
  const MLYNAR_COUNT = countInput('char_4064_mlynar:talent:2:explicitCount', '无动于衷受击反伤次数',
    '在场时本体每次受到攻击，对攻击者（当前目标）反弹相当于玛恩纳攻击力 15%（潜能 5 为 18%）的真实伤害，每次受击独立结算。默认按 1 次估算，填 0 不计；次数仅在高级配置生效。只计本体自身受击。');
  const MLYNAR_REFLECT_IN_AURA = {
    type: 'checkbox', key: 'char_4064_mlynar:talent:2:reflectInAura', label: '反伤命中时目标在三技能范围内',
    hint: '范围内每次本体反伤另触发一次技能真伤。关闭仅移除反伤触发的附加段，不影响本体主击。',
  };
  const mlynarAura = context => context.skillId === 'sk3' && SKILL_RULES.get('char_4064_mlynar:sk3')?.kind === 'steady';
  const MLYNAR_AURA_SCALE = [0.08, 0.08, 0.08, 0.1, 0.1, 0.1, 0.11, 0.11, 0.11, 0.12];
  rules.set('char_4064_mlynar', [
    {
      name: '无动于衷', template: 'talent.reviewed', shareFeature: 'talents-v1',
      evaluate({ panel, inputs, context }) {
        const components = [];
        const scale = mlynarAura(context) && MLYNAR_AURA_SCALE[context.skillLevel - 1];
        // mlynar_s_3[aura] 接收卡西米尔来源的普通伤害。反伤属于 NORMAL，技能真伤为 ADDITION。
        const aura = { kind: 'additional', damageType: 'true', base: { ref: 'finalAtk', scale }, hits: 1 };
        if (scale) components.push({ ...aura, id: 'mlynar-aura', name: '未照耀的荣光 · 主击附加真伤', trigger: { type: 'onAttack' } });
        if (!conditionInputOn(MLYNAR_REFLECT, inputs[MLYNAR_REFLECT.key])) {
          return { components, missing: ['未勾选「本次反伤仅取本体受击」，未计入无动于衷'] };
        }
        const hits = tickCount(MLYNAR_COUNT, inputs[MLYNAR_COUNT.key], MLYNAR_COUNT.max);
        if (!(hits > 0)) return { components, missing: ['无动于衷受击反伤次数为 0，未计入无动于衷'] };
        const trigger = { type: 'explicitCount', count: hits };
        components.push({
          id: 'mlynar-reflect', name: '无动于衷', kind: 'additional', damageType: 'true',
          base: { ref: 'finalAtk', scale: panel.selectedPotential >= 5 ? 0.18 : 0.15 }, trigger, hits: 1,
        });
        if (scale && conditionInputOn(MLYNAR_REFLECT_IN_AURA, inputs[MLYNAR_REFLECT_IN_AURA.key])) {
          components.push({ ...aura, id: 'mlynar-reflect-aura', name: '未照耀的荣光 · 反伤附加真伤', trigger });
        }
        return { components };
      },
    },
    { name: '无动于衷', template: 'talent.input-only', input: MLYNAR_COUNT },
    { name: '无动于衷', template: 'talent.input-only', input: MLYNAR_REFLECT },
    { name: '无动于衷', template: 'talent.input-only', input: MLYNAR_REFLECT_IN_AURA, applies: (_, context) => mlynarAura(context) },
  ]);

  const judgeThornsScale = panel => {
    const y = panel.module?.type === 'UNY-Y' && panel.moduleStage >= 2;
    const p5 = panel.selectedPotential >= 5;
    if (y && panel.moduleStage === 3) return p5 ? 0.61 : 0.58;
    if (y) return p5 ? 0.58 : 0.55;
    return p5 ? 0.53 : 0.50;
  };
  const JUDGE_BARRIER = {
    type: 'checkbox', key: 'char_4065_judge:talent:2:hasBarrier', label: '拥有来源于自身的屏障',
    hint: '开启按拥有来源于自身的屏障计入受击反伤；关闭不计。不推算屏障层数或击倒刷新，屏障本身不计伤害。',
  };
  const JUDGE_COUNT = countInput('char_4065_judge:talent:2:explicitCount', '荆棘环身受击反伤次数',
    '拥有自身屏障时每次受到攻击，对攻击者（当前目标）造成相当于斥罪攻击力 50% 的法术伤害（潜能 5 为 53%，UNY-Y 二级/三级 55%/58%，再 +3%）。默认按 1 次估算，填 0 不计；次数仅在高级配置生效。不推断敌方攻击或屏障层数。');
  rules.set('char_4065_judge', [
    {
      name: '荆棘环身', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['只计拥有自身屏障时本体受击对当前目标造成的法术反伤，不推算屏障生成与敌方攻击。'],
      evaluate({ panel, inputs }) {
        if (!conditionInputOn(JUDGE_BARRIER, inputs[JUDGE_BARRIER.key])) {
          return { missing: ['未勾选「拥有来源于自身的屏障」，未计入荆棘环身'] };
        }
        const hits = tickCount(JUDGE_COUNT, inputs[JUDGE_COUNT.key], JUDGE_COUNT.max);
        if (!(hits > 0)) return { missing: ['荆棘环身受击反伤次数为 0，未计入荆棘环身'] };
        return {
          components: [{
            id: 'judge-thorns', name: '荆棘环身', kind: 'additional', damageType: 'arts',
            base: { ref: 'finalAtk', scale: judgeThornsScale(panel) },
            trigger: { type: 'explicitCount', count: hits }, hits: 1,
          }],
        };
      },
    },
    { name: '荆棘环身', template: 'talent.input-only', input: JUDGE_COUNT },
    { name: '荆棘环身', template: 'talent.input-only', input: JUDGE_BARRIER },
  ]);

  const linBreaks = panel => {
    const y = panel.module?.type === 'PLX-Y' && panel.moduleStage >= 2;
    const base = y && panel.moduleStage === 3 ? 1.10 : y ? 1.05 : 1.00;
    return { scale: base + (panel.selectedPotential >= 5 ? 0.10 : 0) };
  };
  const LIN_COUNT = countInput('char_4080_lin:talent:1:explicitCount', '计出万全琉璃璧破碎次数',
    '拥有可以抵挡所有伤害的琉璃璧，单次受到超过 200 点伤害时破碎，对周围所有敌人造成相当于林攻击力 100% 的法术伤害（潜能 5 与 PLX-Y 二级/三级提高至 110%–120%）。基础 8 秒再生（PLX-Y 二级 7 秒、三级 6 秒）。默认按 1 次破碎估算，填 0 不计；次数仅在高级配置生效，不建护盾受击仿真。');
  const LIN_SURROUND = {
    type: 'checkbox', key: 'char_4080_lin:talent:1:inSurrounding', label: '目标位于周围',
    hint: '开启按当前目标处于周围计入琉璃璧破碎法伤；关闭不计。不推断站位或范围。',
  };
  rules.set('char_4080_lin', [
    {
      name: '计出万全', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['只按输入破碎次数汇总琉璃璧破碎法伤，不建护盾受击仿真；不计 200 点伤害阈值触发过程、晕眩与再生时序。'],
      evaluate({ panel, inputs }) {
        if (!conditionInputOn(LIN_SURROUND, inputs[LIN_SURROUND.key])) {
          return { missing: ['未勾选「目标位于周围」，未计入计出万全'] };
        }
        const breaks = tickCount(LIN_COUNT, inputs[LIN_COUNT.key], LIN_COUNT.max);
        if (!(breaks > 0)) return { missing: ['计出万全琉璃璧破碎次数为 0，未计入计出万全'] };
        return {
          components: [{
            id: 'lin-jade', name: '计出万全', kind: 'additional', damageType: 'arts',
            base: { ref: 'finalAtk', scale: linBreaks(panel).scale },
            trigger: { type: 'explicitCount', count: breaks }, hits: 1,
          }],
        };
      },
    },
    { name: '计出万全', template: 'talent.input-only', input: LIN_COUNT },
    { name: '计出万全', template: 'talent.input-only', input: LIN_SURROUND },
  ]);

  // ---------------------------------------------------------- 2.7 批 E：一次性触发（烛煌 / 司霆惊蛰 / 真言 / 圣聆初雪）
  const blaze2Melting = panel => {
    const x = panel.module?.type === 'PRI-X' && panel.moduleStage >= 2;
    const p5 = panel.selectedPotential >= 5;
    if (x && panel.moduleStage === 3) return p5 ? 4.50 : 4.20;
    if (x) return p5 ? 4.20 : 3.90;
    return p5 ? 3.80 : 3.50;
  };
  const BLAZE2_BURST = {
    type: 'checkbox', key: 'char_1040_blaze2:talent:1:burnBurst', label: '当前目标在本窗口发生灼燃损伤爆发',
    hint: '开启按当前目标灼燃损伤爆发开始时计入熔点引爆；关闭不计。不推断灼燃损伤积累、爆发时长或冷却，回血不计。',
  };
  const BLAZE2_COUNT = countInput('char_1040_blaze2:talent:1:explicitCount', '熔点引爆触发次数',
    '全场有敌人灼燃损伤爆发开始时，立即对其造成相当于攻击力 350% 的元素伤害（潜能 5 为 380%；PRI-X 二级 390%、三级 420%，各档再 +30%）。按当前目标每次爆发触发 1 次估算，默认 1 次，填 0 不计；次数仅在高级配置生效。回血与 PRI-X 触发后 10 秒加攻未计入。');
  rules.set('char_1040_blaze2', [
    {
      name: '熔点引爆', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['只按触发次数汇总对当前目标的元素伤害；回血、灼燃损伤积累与爆发时长不计。PRI-X 二/三级触发后 10 秒内攻击力 +5%/+10% 未计入（持续状态与触发时序待定）。'],
      evaluate({ panel, inputs }) {
        if (!conditionInputOn(BLAZE2_BURST, inputs[BLAZE2_BURST.key])) {
          return { missing: ['未勾选「当前目标在本窗口发生灼燃损伤爆发」，未计入熔点引爆'] };
        }
        const bursts = tickCount(BLAZE2_COUNT, inputs[BLAZE2_COUNT.key], BLAZE2_COUNT.max);
        if (!(bursts > 0)) return { missing: ['熔点引爆触发次数为 0，未计入熔点引爆'] };
        return {
          components: [{
            id: 'blaze2-melting', name: '熔点引爆', kind: 'additional', damageType: 'elemental',
            base: { ref: 'finalAtk', scale: blaze2Melting(panel) },
            trigger: { type: 'explicitCount', count: bursts }, hits: 1,
          }],
        };
      },
    },
    { name: '熔点引爆', template: 'talent.input-only', input: BLAZE2_COUNT },
    { name: '熔点引爆', template: 'talent.input-only', input: BLAZE2_BURST },
  ]);

  const LEIZI2_GROUND = {
    type: 'checkbox', key: 'char_1043_leizi2:talent:2:targetGroundInRange', label: '当前目标位于地面且在攻击范围内',
    hint: '开启按当前目标处于落雷范围（地面）计入追责；关闭不计。不推断站位、地形或范围。',
  };
  const LEIZI2_COUNT = countInput('char_1043_leizi2:talent:2:explicitCount', '追责触发次数',
    '开启技能时，使攻击范围内所有地面地块落雷，对当前目标造成相当于攻击力 100% 的法术伤害（战栗不改变伤害数值）。默认按本次计算开技 1 次估算，填 0 不计；次数仅在高级配置生效。不推断多次开技或战栗时长。');
  rules.get('char_1043_leizi2').push(
    {
      name: '追责', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['只按输入触发次数汇总开技落雷对当前目标的法术伤害；不推断多次开技、战栗时长或其他地块。'],
      evaluate({ inputs }) {
        if (!conditionInputOn(LEIZI2_GROUND, inputs[LEIZI2_GROUND.key])) {
          return { missing: ['未勾选「当前目标位于地面且在攻击范围内」，未计入追责'] };
        }
        const strikes = tickCount(LEIZI2_COUNT, inputs[LEIZI2_COUNT.key], LEIZI2_COUNT.max);
        if (!(strikes > 0)) return { missing: ['追责触发次数为 0，未计入追责'] };
        return {
          components: [{
            id: 'leizi2-duty', name: '追责', kind: 'additional', damageType: 'arts',
            base: { ref: 'finalAtk', scale: 1 }, trigger: { type: 'explicitCount', count: strikes }, hits: 1,
          }],
        };
      },
    },
    { name: '追责', template: 'talent.input-only', input: LEIZI2_COUNT },
    { name: '追责', template: 'talent.input-only', input: LEIZI2_GROUND },
  );

  const mantraSilence = panel => {
    const x = panel.module?.type === 'PRI-X' && panel.moduleStage >= 2;
    const add = panel.selectedPotential >= 5 ? 0.10 : 0;
    if (x && panel.moduleStage === 3) return 1.60 + add;
    if (x) return 1.55 + add;
    return 1.35 + add;
  };
  const MANTRA_FIELD = {
    type: 'checkbox', key: 'char_4204_mantra:talent:1:onField', label: '真言在场',
    hint: '开启按真言在场计入噤声限域；关闭不计。不推断真言是否在场或离场。',
  };
  const MANTRA_COUNT = countInput('char_4204_mantra:talent:1:explicitCount', '噤声限域触发次数',
    '场上敌人（包括当前目标）触发麻痹效果时，立即受到相当于真言攻击力 135% 的元素伤害（潜能 5 为 145%；PRI-X 二级 155%、三级 160%，各档再 +10%）。触发麻痹时 10%（PRI-X 三级 15%）概率不消耗麻痹层数不影响伤害。默认按 1 次触发估算，填 0 不计；次数仅在高级配置生效。不推断麻痹施加或元素损伤积累。');
  rules.set('char_4204_mantra', [
    {
      name: '噤声限域', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['只按触发次数汇总对当前目标的元素伤害；不消耗麻痹层数仅资源未计入，不推断麻痹施加、元素损伤积累或爆发时长。'],
      evaluate({ panel, inputs }) {
        if (!conditionInputOn(MANTRA_FIELD, inputs[MANTRA_FIELD.key])) {
          return { missing: ['未勾选「真言在场」，未计入噤声限域'] };
        }
        const triggers = tickCount(MANTRA_COUNT, inputs[MANTRA_COUNT.key], MANTRA_COUNT.max);
        if (!(triggers > 0)) return { missing: ['噤声限域触发次数为 0，未计入噤声限域'] };
        return {
          components: [{
            id: 'mantra-silence', name: '噤声限域', kind: 'additional', damageType: 'elemental',
            base: { ref: 'finalAtk', scale: mantraSilence(panel) },
            trigger: { type: 'explicitCount', count: triggers }, hits: 1,
          }],
        };
      },
    },
    { name: '噤声限域', template: 'talent.input-only', input: MANTRA_COUNT },
    { name: '噤声限域', template: 'talent.input-only', input: MANTRA_FIELD },
  ]);

  const sbell2Snow = panel => {
    const y = panel.module?.type === 'PLX-Y' && panel.moduleStage >= 2;
    const p5 = panel.selectedPotential >= 5;
    if (y && panel.moduleStage === 3) return p5 ? 1.05 : 1.00;
    if (y) return p5 ? 0.95 : 0.90;
    return p5 ? 0.80 : 0.75;
  };
  const SBELL2_GROUND = {
    type: 'checkbox', key: 'char_1046_sbell2:talent:1:groundTarget', label: '目标为地面敌人',
    hint: '开启按当前目标为地面敌人经过积雪时计入无垠的雪景；关闭不计。不推断目标类型、地形、积雪层数或减速。',
  };
  const SBELL2_COUNT = countInput('char_1046_sbell2:talent:1:explicitCount', '无垠的雪景触发次数',
    '攻击范围内的地面每隔 5.5 秒产生一层积雪（PLX-Y 二级/三级 5 秒），地面敌人经过时立即受到相当于攻击力 75% 的法术伤害（潜能 5 与 PLX-Y 档位提高至 80%–105%）。默认按 1 次经过触发估算，填 0 不计；次数仅在高级配置生效。不建地块、层数、减速或冻结。');
  rules.set('char_1046_sbell2', [
    {
      name: '无垠的雪景', template: 'talent.reviewed', shareFeature: 'talents-v1',
      omissions: ['只按触发次数汇总积雪经过时的法术伤害；不建地块生成、层数、减速或冻结，不推断目标经过时序。'],
      evaluate({ panel, inputs }) {
        if (!conditionInputOn(SBELL2_GROUND, inputs[SBELL2_GROUND.key])) {
          return { missing: ['未勾选「目标为地面敌人」，未计入无垠的雪景'] };
        }
        const passes = tickCount(SBELL2_COUNT, inputs[SBELL2_COUNT.key], SBELL2_COUNT.max);
        if (!(passes > 0)) return { missing: ['无垠的雪景触发次数为 0，未计入无垠的雪景'] };
        return {
          components: [{
            id: 'sbell2-snow', name: '无垠的雪景', kind: 'additional', damageType: 'arts',
            base: { ref: 'finalAtk', scale: sbell2Snow(panel) },
            trigger: { type: 'explicitCount', count: passes }, hits: 1,
          }],
        };
      },
    },
    { name: '无垠的雪景', template: 'talent.input-only', input: SBELL2_COUNT },
    { name: '无垠的雪景', template: 'talent.input-only', input: SBELL2_GROUND },
  ]);
}
