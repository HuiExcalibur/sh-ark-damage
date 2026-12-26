import { ok } from 'node:assert/strict';

const textSeconds = ({ id, d, text }) => {
  d.seconds=Number(text.match(/(\d+)秒/)?.[1]);
  ok(d.seconds>0,id);
};

const observation = ({ id, row, d, text }) => {
  ok(row.trigger==='被动' || text.includes('持续时间无限'),`${id} 未核准的持续时间`);
  d.observation=text.includes('持续时间无限')?30:15;
};

const fixedSeconds = ({ duration, seconds, evidence }) => ({ id, d, l, text }) => {
  ok(l.duration===duration && evidence.every(fragment=>text.includes(fragment)), id);
  d.seconds=seconds;
};

const STEADY_DURATION_RULES = Object.freeze({
  textSeconds,
  observation,
  fixedSeconds,
});

const STEADY_RULES = Object.freeze({
  // 无 duration，按文案取秒。
  'char_263_skadi:sk2': Object.freeze({ duration: STEADY_DURATION_RULES.textSeconds }),
  'char_337_utage:sk2': Object.freeze({ duration: STEADY_DURATION_RULES.textSeconds }),
  'char_250_phatom:sk1': Object.freeze({ duration: STEADY_DURATION_RULES.textSeconds }),
  'char_237_gravel:sk1': Object.freeze({ duration: STEADY_DURATION_RULES.textSeconds }),
  'char_237_gravel:sk2': Object.freeze({ duration: STEADY_DURATION_RULES.textSeconds }),

  'char_474_glady:sk2': Object.freeze({
    strategy: ({ id, d, l, text }) => {
      ok(text.includes('攻击间隔增大(+50%)') && l.markers.some(m=>m.symbol==='*' && m.algorithm==='50%'),id);
      d.interval=['directPct',0.5];
    },
  }),
  'char_423_blemsh:sk3': Object.freeze({
    strategy: ({ id, d, text }) => {
      const magic=text.match(/每次攻击额外造成相当于攻击力(\d+)%的法术伤害/);
      ok(magic && Number(magic[1])>0, id);
      d.arts=Number(magic[1])/100;
    },
  }),
  'char_174_slbell:sk2': Object.freeze({
    strategy: ({ id, d, l, text }) => {
      const pct=Number(text.match(/法术抗性-(\d+)%/)?.[1]);
      ok(l.markers.some(m=>m.symbol==='**' && m.algorithm===`${100-pct}%`),id);
      d.resFactor=(100-pct)/100;
    },
  }),
  'char_369_bena:sk1': Object.freeze({
    strategy: ({ id, d, text }) => {
      d.defPctPen=Number(text.match(/无视攻击目标(\d+)%的防御力/)?.[1])/100;
      ok(d.defPctPen>0 && d.defPctPen<=1,id);
    },
  }),
  'char_363_toddi:sk1': Object.freeze({
    strategy: ({ id, d, text }) => {
      d.defPctReduce=Number(text.match(/防御力-(\d+)%/)?.[1])/100;
      ok(d.defPctReduce>0 && d.defPctReduce<=1,id);
    },
  }),

  'char_1046_sbell2:sk3': Object.freeze({
    strategy: ({ id, d, text }) => {
      d.resPen=Number(text.match(/无视目标(\d+)点法术抗性/)?.[1]);
      ok(d.resPen>0,id);
    },
  }),
  'char_1015_aglna2:sk2': Object.freeze({
    // 假设：22 秒技能含 2.5 秒滑翔吟唱，默认有效攻击窗 19.5 秒，可手调回 22 秒。
    strategy: STEADY_DURATION_RULES.fixedSeconds({
      duration:22, seconds:19.5, evidence:['向前方滑翔','攻击变为法术伤害'],
    }),
  }),
  'char_4231_clemnt:sk2': Object.freeze({
    // 假设：16 秒技能按放逐舱走满 3 格、速度 2 估缴械 1.5 秒，默认有效攻击窗 14.5 秒，可手调回 16 秒。
    strategy: STEADY_DURATION_RULES.fixedSeconds({
      duration:16, seconds:14.5, evidence:['攻击速度+100','向前方召唤浮游放逐舱'],
    }),
  }),
  'char_4236_tmslot:sk2': Object.freeze({
    // 假设：40 秒技能过载占后半程且自身停攻；仅计目标不离开时前 20 秒本体普通攻击。
    strategy: STEADY_DURATION_RULES.fixedSeconds({
      duration:40, seconds:20, evidence:['过载','停止攻击','离开自身攻击范围','可随时主动关闭技能'],
    }),
  }),
});

export function applySteadyDuration(id, context) {
  const rule = Object.hasOwn(STEADY_RULES, id)
    ? STEADY_RULES[id].duration ?? STEADY_DURATION_RULES.observation
    : STEADY_DURATION_RULES.observation;
  rule(context);
}

export function applySteadyStrategy(id, context) {
  if (Object.hasOwn(STEADY_RULES, id)) STEADY_RULES[id].strategy?.(context);
}
