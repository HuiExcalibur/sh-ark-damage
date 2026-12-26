import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { TALENT_SPECS } from './talent-specials.mjs';
import { compileStaminaSpecials } from './stamina-specials.mjs';
import { writeReport } from './write-report.mjs';

// Approval binds identity and scope, never numeric effects or unlock thresholds.
const additions = new Map([
  ['char_281_popka', ['生命攻击提升']], ['char_260_durnar', ['攻守兼备']],
  ['char_4063_quartz', ['行于荒野']], ['char_211_adnach', ['短板突破']],
  ['char_210_stward', ['铠甲突破']], ['char_4032_provs', ['卡西米尔法律专精']],
  ['char_4122_grabds', ['好好听话']],
]);
const reviewed = new Map([
  ...additions,
  ['char_010_chen', ['呵斥', '持刀格斗术']],
  ['char_240_wyvern', ['攻击提升']], ['char_192_falco', ['攻击提升']],
  ['char_208_melan', ['攻击提升']], ['char_278_orchid', ['施法速度提升']],
  ['char_235_jesica', ['快速弹匣']], ['char_133_mm', ['维多利亚探员']],
  ['char_4004_pudd', ['电磁波']], ['char_103_angel', ['快速弹匣', '天使的祝福']],
]);

const allowedKeys = new Set(['text', 'elite', 'level', 'moduleType', 'moduleStage']);

// Newer operators have richer module talent text than the original self-stat
// extractor. Each entry below is still approved by operator and talent name,
// extracts only one unconditional self attack/ASPD package from PRTS text,
// and checks that module-panel updates agree with the talent variants.
const normalizedModuleType = type => {
  const normalized = String(type).replaceAll('ɑ', 'α').replaceAll('Α', 'α');
  return normalized === 'ISW-A' ? 'ISW-α' : normalized;
};
function firstNumber(text, pattern, fallback = 0) {
  const match = text.match(pattern);
  if (!match) return fallback;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0) throw Error('常驻天赋数值异常');
  return value;
}
const extended = [
  {
    id: 'char_291_aglina', talent: '加速力场',
    // The own high-ground tile is shown in the attack-range preview but is not
    // actually counted as being inside that range; the in-range extra buff is
    // therefore not assumed for Angelina herself.
    parse: text => [0, firstNumber(text, /全场友方单位攻速\+(\d+)/, 0)],
  },
  {
    id: 'char_172_svrash', talent: '领袖',
    parse: text => [firstNumber(text, /^攻击力\+(\d+)%/, 0), 0],
  },
  {
    id: 'char_180_amgoat', talent: '炎息',
    parse: text => [firstNumber(text, /所有友方【术师】职业干员的攻击力\+(\d+)%/, 0), 0],
  },
  {
    id: 'char_197_poca', talent: '学生楷模',
    parse: text => [firstNumber(text, /^编入队伍时，所有【乌萨斯学生自治团】干员攻击力\+(\d+)%/, 0), 0],
  },
  {
    id: 'char_1013_chen2', talent: '假日余韵',
    parse: text => {
      if (!/攻击速度\+/.test(text)) throw Error('假日余韵攻速文本变化');
      if (text.includes('技能开启时，场地视为水地形')) {
        const wet = text.match(/改为攻击力\+(\d+)%，攻击速度\+(\d+)/);
        if (!wet) throw Error('假日余韵水地形替换数值变化');
        return [Number(wet[1]), Number(wet[2])];
      }
      return [firstNumber(text, /攻击力\+(\d+)%/, 0), firstNumber(text, /攻击速度\+(\d+)/, 0)];
    },
  },
  {
    id: 'char_4009_irene', talent: '净化之剑',
    parse: text => [firstNumber(text, /攻击力\+(\d+)%/, 0), firstNumber(text, /攻击速度\+(\d+)/, 0)],
  },
  {
    id: 'char_4058_pepe', talent: '弥漫莲香',
    parse: text => [firstNumber(text, /所有【近卫】干员的攻击力\+(\d+)%/, 0), 0],
  },
  {
    id: 'char_4039_horn', talent: '军事要塞',
    parse: text => [firstNumber(text, /所有重装干员的攻击力\+(\d+)%/, 0), 0],
  },
  {
    id: 'char_258_podego', talent: '园丁',
    parse: text => [firstNumber(text, /所有【辅助】干员攻击力\+(\d+)%/, 0), firstNumber(text, /攻击速度\+(\d+)/, 0)],
  },
  {
    id: 'char_4102_threye', talent: '隐居者',
    parse: text => [firstNumber(text, /攻击力\+(\d+)%/, 0), firstNumber(text, /攻击速度\+(\d+)/, 0)],
  },
  {
    id: 'char_4208_wintim', talent: '疾笔撰录',
    parse: text => [0, firstNumber(text, /攻击速度\+(\d+)/, 0)],
  },
  {
    id: 'char_4132_ascln', talent: '噬光残影',
    parse: text => [0, firstNumber(text, /攻击速度\+(\d+)/, 0)],
  },
  {
    id: 'char_1029_yato2', talent: '鬼人强化状态',
    parse: text => [firstNumber(text, /技能期间及技能结束后的10秒内攻击力\+(\d+)%/, 0) + firstNumber(text, /技能期间攻击力额外\+(\d+)%/, 0), 0],
  },
  {
    id: 'char_1050_chen3', talent: '形意洞照',
    parse: text => [firstNumber(text, /攻击力\+(\d+)%/, 0), firstNumber(text, /攻击速度\+(\d+)/, 0)],
  },
  {
    id: 'char_263_skadi', talent: '深海掠食者',
    parse: text => [firstNumber(text, /所有【深海猎人】干员的攻击力\+(\d+)%/, 0), 0],
  },
  {
    id: 'char_112_siege', talent: '万兽之王',
    parse: text => [firstNumber(text, /所有【先锋】职业干员的攻击力和防御力各\+(\d+)%/, 0)
      + firstNumber(text, /自身攻击力和防御力额外\+(\d+)%/, 0), 0],
  },
  {
    id: 'char_1026_gvial2', talent: '战地巨斧',
    parse: text => [firstNumber(text, /^攻击力和防御力提升(\d+)%/, 0), 0],
  },
  {
    id: 'char_1039_thorn2', talent: '心相',
    parse: text => [firstNumber(text, /^攻击力\+(\d+)%/, 0), 0],
  },
  {
    id: 'char_1039_thorn2', talent: '视界',
    parse: text => [0, firstNumber(text, /所有友方单位攻击速度\+(\d+)/, 0)],
  },
  {
    id: 'char_1032_excu2', talent: '铳弹共感',
    skillIds: ['sk1', 'sk2', 'sk3'],
    allowZeroBase: true,
    parse: text => [firstNumber(text, /自身(?:的)?弹药类技能期间攻击力\+(\d+)%/, 0), 0],
  },
  {
    id: 'char_367_swllow', talent: '顺风',
    parse: text => [0, firstNumber(text, /攻击速度\+(\d+)/, 0)],
  },
  {
    id: 'char_118_yuki', talent: '重型手里剑',
    parse: text => [
      firstNumber(text, /攻击力\+(\d+)%/, 0),
      0,
      firstNumber(text, /攻击间隔[^，。]*?[（(]([+-]?[\d.]+)s?[）)]/, 0),
    ],
  },
  {
    id: 'char_193_frostl', talent: '掩护打击',
    parse: text => [
      0, 0,
      firstNumber(text, /攻击间隔[^，。]*?[（(]([+-]?[\d.]+)s?[）)]/, 0),
    ],
  },
  {
    id: 'char_195_glassb', talent: '探知者',
    parse: text => [0, firstNumber(text, /攻击速度\+(\d+)/, 0), 0],
  },
];

function compileExtended(op, spec) {
  const talent = op.talents.find(t => t.variants[0]?.name === spec.talent);
  if (!talent) throw Error(`${op.name} ${spec.talent}: 天赋名称变化`);
  const gate = talent.potentialEnhanceAt;
  const rule = { name: spec.talent, ...(gate ? { potential: gate } : {}) };
  if (spec.skillIds) rule.skillIds = spec.skillIds;
  const keys = new Set();
  for (const variant of talent.variants) {
    const req = variant.requirements;
    if (req.elite !== 2) continue;
    const parsed = spec.parse(variant.text);
    const enhanced = variant.enhanced ? spec.parse(variant.enhanced.text) : null;
    if (!parsed.some(v => v > 0) && !(spec.allowZeroBase && !req.moduleType) || (gate ? !enhanced : enhanced)) throw Error(`${op.name} ${spec.talent}: 常驻属性或强化阶位不明`);
    if (gate && variant.enhanced.requirements.potentialMin !== gate) throw Error(`${op.name} ${spec.talent}: 潜能门槛不符`);
    const mod = req.moduleType ? op.modules.find(m => {
      const type = normalizedModuleType(m.type), wanted = normalizedModuleType(req.moduleType);
      return type === wanted || type.endsWith(`-${wanted}`);
    }) : null;
    if (req.moduleType && (!mod || ![2, 3].includes(req.moduleStage))) throw Error(`${op.name} ${spec.talent}: 模组分支或阶位不明确`);
    const key = mod ? `${mod.type}:${req.moduleStage}` : 'base';
    if (!req.moduleType && !(req.moduleStage === undefined)) throw Error(`${op.name} ${spec.talent}: 非模组版本含模组阶位`);
    if (keys.has(key)) throw Error(`${op.name} ${spec.talent}: 同档版本重复`);
    keys.add(key);
    rule[key] = enhanced ? [parsed, enhanced] : [parsed];
  }
  if (!rule.base) throw Error(`${op.name} ${spec.talent}: 缺少满级无模组版本`);
  for (const mod of op.modules) for (const update of mod.talents ?? []) {
    if (update.targetTalent !== spec.talent) continue;
    const key = `${mod.type}:${update.stage}`;
    if (update.change !== 'update' || !rule[key]) throw Error(`${op.name} ${spec.talent}: 模组更新缺少已审核版本`);
    const parsed = [spec.parse(update.text)];
    if (update.potential) parsed.push(spec.parse(update.potential.text));
    if (!isDeepStrictEqual(parsed, update.potential ? rule[key] : [rule[key][0]])) throw Error(`${op.name} ${spec.talent}: 模组更新数值不一致`);
  }
  return rule;
}

// Strip only the reviewed non-self or dynamic suffix, not arbitrary conditional clauses.
function ownStats(op, row) {
  let text = row.text.replace(/（\+\d+(?:\.\d+)?%?）/g, '').replace(/。$/, '');
  if (op.id === 'char_010_chen' && row.name === '持刀格斗术') text = text.replace(/，物理闪避\+\d+%$/, '');
  if (op.id === 'char_211_adnach') text = text.replace(/，优先攻击使用远程武器的敌人$/, '');
  if (op.id === 'char_210_stward') text = text.replace(/，优先攻击防御力最高的敌人$/, '');
  if (op.id === 'char_4032_provs') text = text.replace(/，置入战场后这个效果会同样赋予给一名随机【卡西米尔】干员$/, '');
  if (op.id === 'char_4122_grabds') text = text.replace(/，若目标为【野生动物】则特性的停顿(?:时间|更?进一步)延长（\+0\.[468]s）$/, '');
  if (op.id === 'char_103_angel' && row.name === '天使的祝福') {
    text = text.replace(/。置入战场后这个效果会同样赋予给[一两]名随机友方单位$/, '');
  }
  if (op.id === 'char_103_angel' && row.name === '快速弹匣' && row.requirements.moduleType === 'Y') {
    text = text.replace(/；连续造成伤害时逐渐无视敌人防御力，最高无视\d+点防御力（每次造成伤害提升\d+点），\d+秒内未攻击则失去加成$/, '');
  }
  const stats = new Map();
  for (const clause of text.split(/[，、；]/)) {
    const match = /^(攻击力|攻击速度|生命上限|生命值|防御力)\+(\d+(?:\.\d+)?)(%?)$/.exec(clause);
    if (!match) throw Error('含条件、对象或非纯属性语句');
    const [, key, raw, unit] = match;
    if (stats.has(key) || !(Number(raw) > 0) || !Number.isFinite(Number(raw))) throw Error('重复或异常属性');
    if ((key === '攻击力' && !unit) || (key === '攻击速度' && unit)) throw Error('属性单位待核对');
    stats.set(key, Number(raw));
  }
  if (!stats.has('攻击力') && !stats.has('攻击速度')) throw Error('无常驻攻击属性');
  return [stats.get('攻击力') ?? 0, stats.get('攻击速度') ?? 0];
}

function compileTalent(op, talent, parse = ownStats) {
  const gate = talent.potentialEnhanceAt;
  const name = talent.variants[0]?.name;
  if (!name) throw Error('无天赋名称');
  const steps = op.potential.filter(p => p.kind === 'talentEnhancement' && p.talentIndex === talent.order);
  if (gate == null ? steps.length : steps.length !== 1 || steps[0].step !== gate) throw Error('潜能门槛与阶位不符');
  const slots = new Map();
  const bases = [];
  for (const v of talent.variants) {
    const r = v.requirements;
    const expected = `精英${r.elite}` + (r.level ? ` ${r.level}级` : '') + (r.moduleType ? ` ${r.moduleType}模组${r.moduleStage}级` : '');
    if (Object.keys(r).some(k => !allowedKeys.has(k)) || Boolean(r.moduleType) !== Boolean(r.moduleStage) ||
        r.text !== expected || ![0, 1, 2].includes(r.elite) || v.name !== name ||
        (r.level != null && (!Number.isInteger(r.level) || r.level < 1 || r.level > 90))) throw Error('特殊解锁条件或名称变化');
    if (!r.moduleType) {
      bases.push(v);
      continue;
    }
    const matches = op.modules.filter(m => m.type === r.moduleType || m.type.endsWith(`-${r.moduleType}`));
    if (matches.length !== 1 || ![2, 3].includes(r.moduleStage)) throw Error('模组分支或等级不明确');
    const mod = matches[0];
    const key = `${mod.type}:${r.moduleStage}`;
    const update = mod.talents.find(t => t.stage === r.moduleStage);
    const variantText=op.id==='char_1014_nearl2' && name==='破晓' ? v.text.replace(/^无视防御（百分比）/,'') : v.text;
    if (slots.has(key) || update?.change !== 'update' || update.targetTalent !== name || update.text !== variantText ||
        (update.potential && update.potential.text !== v.enhanced?.text)) throw Error('模组更新与天赋版本不一致');
    slots.set(key, v);
  }
  const rank = v => v.requirements.elite * 1000 + (v.requirements.level ?? 0);
  bases.sort((a, b) => rank(b) - rank(a));
  if (!bases.length || (bases[1] && rank(bases[0]) === rank(bases[1]))) throw Error('无法唯一选定满级版本');
  for (const mod of op.modules) {
    if (mod.talents.length !== 2 || ![2, 3].every(n => mod.talents.some(t => t.stage === n))) throw Error('模组天赋阶位不全');
    for (const update of mod.talents) {
      if (!update.targetTalent || update.change !== 'update') throw Error('新增或未知模组天赋');
      if (update.targetTalent === name && !slots.has(`${mod.type}:${update.stage}`)) throw Error('缺少模组天赋版本');
    }
  }
  const rule = { name, ...(gate ? { potential: gate } : {}) };
  for (const [key, v] of [['base', bases[0]], ...slots]) {
    if (Boolean(gate) !== Boolean(v.enhanced)) throw Error('强化版本缺失或门槛不明确');
    rule[key] = [parse(op, v)];
    if (gate) {
      const r = v.enhanced.requirements;
      if (v.enhanced.name !== name || !isDeepStrictEqual(r, { ...v.requirements, potentialMin: gate })) throw Error('强化条件与基础版不符');
      rule[key].push(parse(op, v.enhanced));
    }
  }
  return rule;
}

function compileDroneTalents(operators) {
  return [
    ['char_328_cammou','协调一致',/^自身与浮游单元的攻击速度\+(\d+)$/],
    ['char_4013_kjera','低眉',/^攻击力\+(\d+)%，攻击范围内存在2格以上的地面地形时，改为攻击力\+\d+%$/],
    ['char_4236_tmslot','新产品测评',/^攻击力\+(\d+)%，浮游单元攻击时有\d+%概率使目标停顿[\d.]+秒$/],
  ].map(([id,name,pattern])=>{
    const op=operators.find(o=>o.id===id);
    const talent=op?.talents.find(t=>t.variants[0].name===name);
    if(!talent) throw Error(`${id} 浮游天赋身份变化`);
    const rule=compileTalent(op,talent,(_,v)=>{
      const match=pattern.exec(v.text.replace(/（\+\d+%）/g,''));
      if(!match) throw Error(`${id} 浮游天赋语义变化`);
      return id==='char_328_cammou'?[0,+match[1]]:[+match[1],0];
    });
    return [id,rule];
  });
}

function compileProcs(operators) {
  const rules=[
    ['char_4054_malist','忽有所悟',/^攻击时，(\d+)％几率当次攻击的攻击力提升至(\d+)％$/],
    ['char_124_kroos','要害瞄准·初级',/^攻击时，(\d+)%几率当次攻击的攻击力提升至(\d+)%$/],
    ['char_1021_kroos2','中的',/^攻击时，(\d+)%几率当次攻击的攻击力提升至(\d+)%，并使敌人晕眩0.2秒$/],
    ['char_222_bpipe','精密填弹',/^每次攻击有(\d+)%的概率攻击力提升至(\d+)%，且额外攻击一个目标$/],
    ['char_264_f12yin','巨力重拳',/^攻击时有(\d+)%的几率攻击力提升至(\d+)%，并在3秒内使目标攻击力降低\d+%（不可叠加）$/],
    ['char_4023_rfalcn','蛮力重击',/^攻击时有(\d+)%的概率使攻击力提升至(\d+)%$/],
    ['char_367_swllow','顺风',/^攻击速度\+\d+，攻击时有(\d+)%的概率攻击力提升至(\d+)%$/],
    ['char_4116_blkkgt','“天生的武者”',/^造成伤害时有(\d+)%的几率攻击力提升至(\d+)%，并使目标战栗5秒$/],
  ];
  const output=rules.map(([id,name,pattern])=>{
    const op=operators.find(o=>o.id===id);
    const talent=op?.talents.find(t=>t.variants[0].name===name);
    if(!talent) throw Error(`${id} 概率天赋身份变化`);
    return [id,compileTalent(op,talent,(_,v)=>{
      const match=pattern.exec(v.text.replace(/（\+\d+%）/g,''));
      if(!match || !(+match[1]>0 && +match[1]<=100 && +match[2]>100)) throw Error(`${id} 概率天赋改变`);
      return [Number(match[1])/100,Number(match[2])/100];
    })];
  });
  const black=operators.find(o=>o.id==='char_340_shwaz');
  const blackTalent=black?.talents.find(t=>t.variants.some(v=>v.name==='破甲箭头'));
  const parseBlack=value=>{
    const match=/^攻击时，(\d+)%几率当次攻击的攻击力提升至(\d+)%，并使命中目标的防御力下降\d+%，持续5秒$/.exec(value);
    if(!match) throw Error('char_340_shwaz 概率天赋改变');
    return [Number(match[1])/100,Number(match[2])/100];
  };
  if(!blackTalent) throw Error('char_340_shwaz 概率天赋身份变化');
  const base=blackTalent.variants.find(v=>v.name==='破甲箭头' && v.requirements.elite===2 && !v.requirements.moduleType);
  const y2=blackTalent.variants.find(v=>v.name==='破甲箭头' && v.requirements.moduleType==='Y' && v.requirements.moduleStage===2);
  const y3=blackTalent.variants.find(v=>v.name==='破甲箭头' && v.requirements.moduleType==='Y' && v.requirements.moduleStage===3);
  if(!base || !y2 || !y3) throw Error('char_340_shwaz 概率天赋版本缺失');
  output.push(['char_340_shwaz',{name:'破甲箭头',base:[parseBlack(base.text)],'ARC-Y:2':[parseBlack(y2.text)],'ARC-Y:3':[parseBlack(y3.text)]}]);
  return output;
}

function compileKjerag(operators) {
  const op = operators.find(o => o.id === 'char_4116_blkkgt');
  const talent = op?.talents.find(t => t.variants[0]?.name === '活着的传奇');
  if (!talent) throw Error('锏：第二天赋缺失');
  const attack = compileTalent(op, talent, (_, variant) => {
    const match = /攻击力\+(\d+)%/.exec(variant.text.replace(/（\+\d+%）/g, ''));
    return match ? [Number(match[1]), 0] : [0, 0];
  });
  const penetration = compileTalent(op, talent, (_, variant) => {
    const match = /攻击被战栗的目标时，无视目标(\d+)%的防御力/.exec(variant.text.replace(/（\+\d+%）/g, ''));
    if (!match) throw Error('锏：第二天赋无视防御语义变化');
    return Number(match[1]);
  });
  Object.assign(penetration, {
    input: {
      key: 'char_4116_blkkgt:talent:2:targetTrembling',
      type: 'checkbox',
      label: '目标处于战栗状态',
      hint: '勾选后启用「活着的传奇」的无视防御；第一天赋可施加战栗，但本工具不自动推断目标状态。',
    },
  });
  return [
    { id: op.id, rule: { ...attack, template: 'talent.self-stat', shareFeature: 'talents-v1' } },
    { id: op.id, rule: { ...penetration, template: 'talent.conditional-penetration', shareFeature: 'talents-v1' } },
  ];
}

function compileSpecTalent(op, talent, parse, { moduleOnly = false, excludeModuleTypes = [] } = {}) {
  const gate = talent.potentialEnhanceAt;
  const rank = variant => (variant.requirements.elite ?? 0) * 1000 + (variant.requirements.level ?? 0);
  const bases = talent.variants.filter(variant => !variant.requirements.moduleType).sort((a, b) => rank(b) - rank(a));
  if (!bases.length && !moduleOnly) throw Error('缺少无模组版本，按模块专属条目处理');
  const slots = new Map();
  for (const variant of talent.variants) {
    const req = variant.requirements;
    if (!req.moduleType) continue;
    const wanted = normalizedModuleType(req.moduleType);
    if (excludeModuleTypes.some((type) => normalizedModuleType(type) === wanted)) continue;
    const matches = op.modules.filter(module => normalizedModuleType(module.type) === wanted ||
      normalizedModuleType(module.type).endsWith(`-${wanted}`));
    if (matches.length !== 1 || ![2, 3].includes(req.moduleStage)) throw Error('模组分支或等级不明确');
    const key = `${matches[0].type}:${req.moduleStage}`;
    if (slots.has(key)) throw Error('同档模组版本重复');
    slots.set(key, variant);
  }
  const rule = { name: talent.variants[0].name, ...(gate ? { potential: gate } : {}) };
  const variants = [...(bases.length ? [['base', bases[0]]] : []), ...slots];
  for (const [key, variant] of variants) {
    if (Boolean(gate) !== Boolean(variant.enhanced)) throw Error('强化版本缺失或门槛不明确');
    rule[key] = [parse(op, variant)];
    if (gate) rule[key].push(parse(op, variant.enhanced));
  }
  const referenceVariant = bases[0] ?? slots.values().next().value;
  const verified = new Set();
  for (const mod of op.modules) for (const update of mod.talents ?? []) {
    const key = `${mod.type}:${update.stage}`;
    if (!rule[key]) continue;
    const parsed = parse(op, { ...referenceVariant, text: update.text });
    if (!isDeepStrictEqual(parsed, rule[key][0])) {
      throw Error(`模组 ${key} 更新文本的解析结果与天赋版本不一致`);
    }
    if (update.potential && (rule[key].length < 2 ||
        !isDeepStrictEqual(parse(op, { ...referenceVariant, text: update.potential.text }), rule[key][1]))) {
      throw Error(`模组 ${key} 潜能强化文本的解析结果与天赋版本不一致`);
    }
    verified.add(key);
  }
  for (const key of slots.keys()) if (!verified.has(key)) throw Error(`模组 ${key} 缺少已审核的更新文本`);
  return rule;
}

export function compileSpecials(operators, specs = TALENT_SPECS) {
  const seen = new Map();
  return specs.map(spec => {
    if (spec.template && !['talent.conditional-effects', 'talent.attack-proc'].includes(spec.template)) {
      throw Error(`天赋特例 ${spec.operator ?? spec.id}: 不支持的模板 ${spec.template}`);
    }
    const matches = operators.filter(op => spec.id ? op.id === spec.id : op.name === spec.operator);
    if (matches.length !== 1) throw Error(`天赋特例 ${spec.operator ?? spec.id}: 干员匹配到 ${matches.length} 人`);
    const op = matches[0];
    const talent = op.talents.find(entry => entry.variants.some(variant => variant.name === spec.talent));
    if (!talent) throw Error(`天赋特例 ${op.name} ${spec.talent}: 天赋缺失或改名`);
    const identity = `${op.id}:${talent.order ?? talent.id ?? spec.talent}:${spec.input?.key ?? 'passive'}`;
    const previous = seen.get(identity) ?? [];
    const skills = spec.skillIds ?? ['*'];
    if (previous.length && (previous.includes('*') || skills.includes('*') || skills.some(id => previous.includes(id)))) {
      throw Error(`天赋特例 ${op.name} ${spec.talent}: 重复注册`);
    }
    seen.set(identity, [...previous, ...skills]);
    let rule;
    try {
      const parseVariant = (_, variant) => spec.parse(variant.text.replace(/（\+\d+(?:\.\d+)?%?）/g, ''), {
        op, variant, name: spec.talent,
      });
      rule = compileSpecTalent(op, talent, parseVariant, {
        moduleOnly: spec.moduleOnly === true,
        excludeModuleTypes: spec.excludeModuleTypes ?? [],
      });
      if (spec.moduleOnly && !rule.base) rule.base = [{}];
    } catch (error) {
      throw Error(`天赋特例 ${op.name} ${spec.talent}: ${error.message}`);
    }
    if (spec.input) {
      rule.input = {
        ...spec.input,
        key: `${op.id}:talent:${talent.order}:${spec.input.key}`,
        ...(spec.input.type === 'number' && Number.isFinite(rule.base?.[0]?.max) ? { max: rule.base[0].max } : {}),
      };
    }
    if (spec.skillIds) rule.skillIds = spec.skillIds;
    if (spec.skillTemplates) rule.skillTemplates = spec.skillTemplates;
    if (spec.guaranteedInput) rule.guaranteedInput = spec.guaranteedInput;
    if (spec.excludeModuleTypes) rule.excludeModuleTypes = spec.excludeModuleTypes;
    if (spec.omissions?.length) rule.omissions = spec.omissions;
    rule.template = spec.template ?? 'talent.conditional-effects';
    rule.shareFeature = 'talents-v1';
    return { id: op.id, rule };
  });
}

function compilePenetration(operators) {
  const approved = [
    ['char_279_excu','终结改装','defPen','flat',/^攻击时无视目标(\d+)的防御力$/],
    ['char_391_rosmon','歼灭战装备','defPen','flat',/^攻击无视目标(\d+)防御力$/],
    ['char_350_surtr','熔火','resPen','flat',/^无视攻击目标(\d+)法术抗性$/],
    ['char_1014_nearl2','破晓','defPen','pct',/^(?:无视防御（百分比）)?攻击无视敌人(\d+)%的防御力$/],
    ['char_377_gdglow','精准导流','resPen','flat',/^自身与浮游单元无视敌人(\d+)点法术抗性$/],
  ];
  return approved.map(([id,name,type,mode,pattern])=>{
    const op=operators.find(o=>o.id===id);
    const talent=op?.talents.find(t=>t.variants[0].name===name);
    const stat=type==='resPen'?'法术穿透':'物理穿透';
    const evidence=`增加自身${stat}${mode==='pct'?'（百分比）':''}属性（直接加算）`;
    if(!talent?.note?.includes(evidence)) throw Error(`${id} 穿透作用范围待核实`);
    const rule=compileTalent(op,talent,(_,v)=>{
      const match=pattern.exec(v.text.replace(/（\+\d+%?）/g,''));
      if(!match || Number(match[1])<=0 || (mode==='pct' && Number(match[1])>100)) throw Error(`${id} 穿透数值或条件变化`);
      return Number(match[1]);
    });
    return [id,{type,mode,...rule}];
  });
}

export function extractPassives(operators) {
  const rules = new Map();
  const records = [];
  const errors = [];
  for (const op of operators) {
    const names = reviewed.get(op.id);
    const accepted = [];
    for (const talent of op.talents) {
      const versions = talent.variants.flatMap(v => [v, v.enhanced]).filter(Boolean);
      const sample = versions.find(v => /攻击(?:力|速度)\s*[+＋]/.test(v.text));
      const record = { id: op.id, operator: op.name, revision: op.source.revid, talent: talent.id, name: talent.variants[0]?.name,
        variants: talent.variants.map(v => ({ index: v.index, condition: v.requirements.text })), note: talent.note };
      try {
        const spOnly = op.id === 'char_010_chen' && record.name === '呵斥';
        const rule = compileTalent(op, talent, spOnly ? (_, v) => {
          if (!/^在场时每\d+秒回复全场友方角色1点攻击\/受击技力(?:，自身额外回复1点技力)?$/.test(v.text)) throw Error('技力天赋范围变化');
          return [0, 0];
        } : ownStats);
        record.rule = rule;
        record.status = '候选';
        accepted.push(rule);
      } catch (err) {
        record.status = sample ? '待复核' : '非目标';
        if (err.constructor !== Error) throw err;
        record.reason = err.message;
        if (sample) record.sample = sample.text;
        if (names) errors.push(`${op.name} ${record.name}: ${err.message}`);
      }
      records.push(record);
    }
    if (!names) continue;
    if (rules.has(op.id) || names.length !== op.talents.length || names.some((n, i) => n !== accepted[i]?.name) ||
        op.modules.some(m => m.talents.some(t => !names.includes(t.targetTalent)))) {
      errors.push(`${op.name}: 审核范围不匹配`);
    } else {
      rules.set(op.id, accepted.filter(rule => rule.base[0].some(Boolean)));
    }
  }
  for (const spec of extended) {
    const op = operators.find(o => o.id === spec.id);
    const record = records.find(r => r.id === spec.id && r.name === spec.talent);
    if (!op || !record) throw Error(`${spec.id} ${spec.talent}: 扩展审核对象缺失`);
    try {
      const rule = compileExtended(op, spec);
      if (reviewed.has(op.id)) throw Error('同时命中基础常驻清单');
      const existing = rules.get(op.id);
      if (existing) existing.push(rule); else rules.set(op.id, [rule]);
      record.rule = rule;
      record.status = '已接入';
    } catch (err) {
      errors.push(`${op.name} ${spec.talent}: ${err.message}`);
    }
  }
  for (const id of reviewed.keys()) if (!operators.some(o => o.id === id)) errors.push(`${id}: 缺少已审核干员`);
  for (const r of records) if (rules.has(r.id)) r.status = rules.get(r.id).includes(r.rule) ? '已接入' : '非目标';
  return { rules, records, errors };
}

export function buildTalentCatalog(operators) {
  const catalog = new Map();
  for (const op of operators) {
    if (!op.talents?.length) continue;
    catalog.set(op.id, op.talents.map((talent, index) => ({
      id: talent.id,
      order: talent.order ?? index + 1,
      label: talent.label ?? `天赋${index + 1}`,
      baseName: talent.variants[0]?.name ?? '',
      variants: talent.variants.map(variant => ({
        name: variant.name,
        requirements: variant.requirements.text,
        elite: variant.requirements.elite ?? 0,
        level: variant.requirements.level ?? 0,
        moduleType: variant.requirements.moduleType ?? null,
        moduleStage: variant.requirements.moduleStage ?? null,
        potentialMin: variant.requirements.potentialMin ?? null,
        text: variant.text,
        ...(variant.enhanced ? {
          enhancedText: variant.enhanced.text,
          enhancedPotential: variant.enhanced.requirements?.potentialMin ?? null,
        } : {}),
      })),
    })));
  }
  return catalog;
}

function hpRules(operators) {
  const result = new Map();
  for (const op of operators) {
    if (op.id === 'char_4083_chimes') {
      const talent = op.talents.find(t => t.variants[0]?.name === '走山路');
      if (!talent) throw Error('铎铃：走山路缺失');
      result.set(op.id, compileTalent(op, talent, (_, v) => {
        const match = /^生命上限\+\d+%，生命值高于(\d+)%时获得\+(\d+)%(?:（\+\d+%）)?攻击力的精力充沛$/.exec(v.text);
        if (!match || +match[1] >= 100) throw Error('铎铃：精力充沛条件变更');
        return [+match[1], +match[2], 0];
      }));
    }
  }
  const pallas = operators.find(o => o.id === 'char_485_pallas');
  const pallasTalent = pallas?.talents.find(t => t.variants[0]?.name === '英雄的诞生');
  if (!pallasTalent) throw Error('帕拉斯：英雄的诞生缺失');
  result.set(pallas.id, compileTalent(pallas, pallasTalent, (_, v) => {
    const match = /^在场时，所有【米诺斯】干员生命值高于(\d+)%时获得\+(\d+)%攻击力的精力充沛$/.exec(v.text);
    if (!match || +match[1] >= 100) throw Error('帕拉斯：精力充沛条件变更');
    return [+match[1], +match[2], 0];
  }));
  if (result.size !== 2) throw Error('缺少已审核的生命条件干员');
  return result;
}

export function buildPassives(operators, roster) {
  const { rules, records, errors } = extractPassives(operators);
  if (errors.length) throw Error(`常驻天赋审核失败，停止生成：\n${errors.join('\n')}`);
  const hp = hpRules(operators);
  const penetration=compilePenetration(operators);
  const procs=compileProcs(operators);
  const kjerag=compileKjerag(operators);
  const specials=compileSpecials(operators);
  const stamina=compileStaminaSpecials(operators, compileSpecials);
  const drones=compileDroneTalents(operators);
  const glow=operators.find(o=>o.id==='char_377_gdglow');
  const explosion=glow.talents.find(t=>t.variants[0].name==='信标的愤怒');
  const odds=explosion.note.match(/每层([\d.]+)%概率，初始1层；未成功自爆时对应浮游单元层数增加1层，叠加至(\d+)层后下次攻击必定自爆/);
  if(!odds || !explosion.note.includes('自爆伤害不受特性影响')) throw Error('澄闪自爆概率或倍率范围变化');
  const blast=compileTalent(glow,explosion,(_,v)=>{
    const raw=v.text.replace(/（\+\d+%）/g,'');
    const match=raw.match(/造成澄闪(\d+)%攻击力的法术伤害$/);
    if(!match) throw Error('澄闪自爆基础倍率变化');
    return Number(match[1])/100;
  });
  Object.assign(blast,{step:Number(odds[1])/100,guaranteed:Number(odds[2])});
  const physical = operators.find(o => o.id === 'char_4218_aigis');
  const talent = physical?.talents.find(t => t.variants[0].name === '反暗影特殊压制兵装');
  if (!talent?.note?.includes('后于防御力计算处理')) throw Error('埃癸斯物理增伤时点待复核');
  const physicalRule = compileTalent(physical,talent,(_,v)=>{
    const match = /^造成的物理伤害\+(\d+)%，受到的物理伤害-\d+%$/.exec(v.text.replaceAll(/（\+\d+%）/g,''));
    if (!match) throw Error('物理增伤语义变化');
    return Number(match[1]);
  });
  if (roster) {
    const byId = new Map(roster.map(op => [op.id, op]));
    for (const op of operators.filter(o => hp.has(o.id))) {
      const texts = [op.trait.text, ...byId.get(op.id).skills.flatMap(s => s.levels.map(l => l.desc)),
        ...op.talents.flatMap(t => t.variants.flatMap(v => [v.text, v.enhanced?.text])),
        ...op.modules.map(m => m.trait.text)];
      if (texts.some(t => /流失|损失|扣除|失去生命|消耗.{0,10}生命|生命.{0,10}降低/.test(t))) {
        throw Error(`${op.name}：检测到可能的失血效果，需复核满生命假设`);
      }
    }
  }
  const talentRules = new Map();
  const passivesV2 = [...new Set([...additions.keys(), ...extended.map(e => e.id)])];
  const addTalentRule = (id, entry) => {
    const rows = talentRules.get(id);
    if (rows) rows.push(entry);
    else talentRules.set(id, [entry]);
  };
  for (const [id, entries] of rules) for (const rule of entries) {
    addTalentRule(id, {
      ...rule,
      template: 'talent.self-stat',
      shareFeature: id === 'char_010_chen' ? 'passives-v3' : passivesV2.includes(id) ? 'passives-v2' : 'passives-v1',
    });
  }
  for (const [id, rule] of drones) addTalentRule(id, { ...rule, template: 'talent.self-stat', shareFeature: 'drone-talent-v1' });
  for (const [id, rule] of procs) addTalentRule(id, {
    ...rule,
    template: 'talent.attack-proc',
    ...(id === 'char_4054_malist' ? { includeUnit: true } : {}),
    ...(id === 'char_4116_blkkgt' ? {
      skillTemplates: ['skill.volley', 'skill.primary-hit', 'skill.next-hit'],
      shareFeature: 'talents-v1',
    } : {}),
  });
  for (const { id, rule } of kjerag) addTalentRule(id, rule);
  for (const { id, rule } of specials) addTalentRule(id, rule);
  for (const { id, rule } of stamina) addTalentRule(id, rule);
  for (const [id, rule] of hp) addTalentRule(id, { ...rule, template: 'talent.self-hp-threshold', shareFeature: 'self-hp-v1' });
  for (const [id, rule] of penetration) addTalentRule(id, { ...rule, template: 'talent.penetration', shareFeature: 'penetration-v1' });
  for (const [id, rule] of [[physical.id, physicalRule]]) addTalentRule(id, { ...rule, template: 'talent.physical-bonus', shareFeature: 'physical-passive-v1' });
  addTalentRule(glow.id, { ...blast, template: 'talent.drone-blast' });
  const talentTemplates = new Map(records.map(record => [`${record.id}:${record.name}`, []]));
  const addTalentTemplate = (key, template) => {
    const list = (talentTemplates.get(key) ?? []).filter(item => item !== 'talent.unmodeled');
    if (!list.includes(template)) list.push(template);
    talentTemplates.set(key, list);
  };
  for (const [id, entries] of talentRules) for (const entry of entries) {
    addTalentTemplate(`${id}:${entry.name}`, entry.template);
  }
  addTalentTemplate('char_4098_vvana:燃烛施明', 'talent.arts-bonus');
  addTalentTemplate('char_437_mizuki:创伤性癔症', 'talent.module-scaled-component');
  addTalentTemplate('char_450_necras:复燃', 'talent.conditional-effects');
  addTalentTemplate('char_017_huang:严酷训练', 'talent.conditional-effects');
  addTalentTemplate('char_2013_cerber:剥壳', 'talent.conditional-effects');
  addTalentTemplate('char_136_hsguma:战术装甲', 'talent.conditional-effects');
  addTalentTemplate('char_350_surtr:余烬', 'talent.conditional-effects');
  addTalentTemplate('char_450_necras:回光黯淡', 'talent.conditional-effects');
  addTalentTemplate('char_1043_leizi2:明断', 'talent.skill-attack-scale');
  addTalentTemplate('char_4226_veen:“在挥刀之前”', 'talent.conditional-effects');
  addTalentTemplate('char_4247_oxi:绝不妥协', 'talent.conditional-effects');
  addTalentTemplate('char_293_thorns:神经腐蚀', 'talent.reviewed');
  addTalentTemplate('char_293_thorns:神经腐蚀', 'talent.input-only');
  addTalentTemplate('char_172_svrash:领袖', 'talent.conditional-effects');
  addTalentTemplate('char_4123_ela:“正中靶心”', 'talent.reviewed');
  for (const [key, templates] of [
    ['char_4226_veen:战争技艺', ['talent.reviewed', 'talent.input-only']],
    ['char_4010_etlchi:萃血', ['talent.reviewed', 'talent.input-only']],
    ['char_4132_ascln:死亡拘审', ['talent.reviewed', 'talent.input-only']],
    ['char_4146_nymph:失魂', ['talent.reviewed', 'talent.input-only']],
    ['char_2026_yu:礼尚往来', ['talent.reviewed', 'talent.input-only']],
    ['char_4230_mcnist:战斗精通Ⅱ', ['talent.reviewed', 'talent.input-only']],
    ['char_4246_dminon:实质坍缩', ['talent.reviewed', 'talent.input-only']],
    ['char_4246_dminon:此身为界', ['talent.reviewed', 'talent.input-only']],
    ['char_4244_tocka:雪的印痕', ['talent.reviewed', 'talent.input-only']],
    ['char_4247_oxi:我即火焰', ['talent.reviewed', 'talent.input-only']],
    ['char_1041_angel2:火力电台', ['talent.reviewed', 'talent.input-only']],
    ['char_4133_logos:语汇演化', ['talent.reviewed', 'talent.input-only']],
    ['char_4133_logos:剜魂具辞', ['talent.reviewed', 'talent.input-only']],
    ['char_4056_titi:凝固的时光', ['talent.reviewed', 'talent.input-only']],
    ['char_1014_nearl2:不畏苦暗', ['talent.reviewed', 'talent.input-only']],
    ['char_4064_mlynar:无动于衷', ['talent.reviewed', 'talent.input-only']],
    ['char_4065_judge:荆棘环身', ['talent.reviewed', 'talent.input-only']],
    ['char_4080_lin:计出万全', ['talent.reviewed', 'talent.input-only']],
    ['char_1040_blaze2:熔点引爆', ['talent.reviewed', 'talent.input-only']],
    ['char_1043_leizi2:追责', ['talent.reviewed', 'talent.input-only']],
    ['char_4204_mantra:噤声限域', ['talent.reviewed', 'talent.input-only']],
    ['char_1046_sbell2:无垠的雪景', ['talent.reviewed', 'talent.input-only']],
    ['char_1013_chen2:节约风气', ['talent.reviewed']],
    ['char_420_flamtl:前锋剑术', ['talent.reviewed', 'talent.input-only']],
    ['char_1032_excu2:受选之人', ['talent.reviewed', 'talent.input-only']],
    ['char_1048_orchd2:强击瓶专家', ['talent.reviewed', 'talent.input-only']],
  ]) for (const template of templates) addTalentTemplate(key, template);
  for (const [key, list] of talentTemplates) if (!list.length) talentTemplates.set(key, ['talent.unmodeled']);
  const catalog = buildTalentCatalog(operators);

  const lines = ['// Generated by src/tools/build-passives.mjs. Pairs: [attack %, ASPD], base then enhanced.',
    'export const PASSIVES = new Map([', ...[...rules].map(pair => `  ${JSON.stringify(pair)},`), ']);', '',
    `export const PASSIVES_V2 = new Set(${JSON.stringify(passivesV2)});`, '',
    `export const PHYSICAL_BONUSES = new Map(${JSON.stringify([[physical.id,physicalRule]])});`, '',
    'export const PENETRATION = new Map([', ...penetration.map(entry=>`  ${JSON.stringify(entry)},`), ']);', '',
    'export const ATTACK_PROCS = new Map([', ...procs.map(entry=>`  ${JSON.stringify(entry)},`), ']);', '',
    'export const DRONE_TALENTS = new Map([', ...drones.map(entry=>`  ${JSON.stringify(entry)},`), ']);', '',
    `export const DRONE_BLAST = ${JSON.stringify(blast)};`, '',
    '// [strict HP threshold %, attack %, ASPD]', 'export const HP_RULES = new Map([',
    ...[...hp].map(pair => `  ${JSON.stringify(pair)},`), ']);', '',
    '// Runtime bindings: each generated rule names its registered talent template.',
    'export const TALENT_RULES = new Map([',
    ...[...talentRules].map(pair => `  ${JSON.stringify(pair)},`), ']);', '',
    '// Every talent group is bound, including explicit unmodeled registrations.',
    'export const TALENT_TEMPLATES = new Map([',
    ...[...talentTemplates].map(pair => `  ${JSON.stringify(pair)},`), ']);', ''];
  lines.push('// Full reviewed talent text catalog for the dedicated operator talent panel.',
    'export const TALENT_CATALOG = new Map([',
    ...[...catalog].map(pair => `  ${JSON.stringify(pair)},`), ']);', '');
  const report = ['# 常驻攻击属性提取清单', '', '由 `npm run data:passives` 生成。按天赋块统计，每块归入一类。完整的运行时状态、条件输入与手动开关见[天赋覆盖清单](talent-coverage.md)。', '',
    `扫描 ${operators.length} 名干员、${records.length} 个天赋块，整理满级自身攻击力百分比、固定攻速与固定攻击间隔修正。状态为「已接入」的条目进入运行时数据。`, '',
    '| 分类 | 天赋块 | 涉及干员 |', '|---|---:|---:|'];
  for (const status of ['已接入', '候选', '待复核', '非目标']) {
    const rows = records.filter(r => r.status === status);
    report.push(`| ${status} | ${rows.length} | ${new Set(rows.map(r => r.id)).size} |`);
  }
  report.push('', '「待复核」表示文本含攻击力或攻击速度线索、需要进一步核对的条目；「非目标」表示不属于上述常驻攻击属性提取范围的条目。逐项数据与原因：`node src/tools/build-passives.mjs --details`。', '',
    '| 状态 | 干员（PRTS 修订） | 天赋 | 基础 [攻击力%, 攻速] | 强化潜能 | 模组版本 |', '|---|---|---|---|---|---|');
  for (const r of records.filter(x => x.rule)) {
    const modules = Object.keys(r.rule).filter(key => key.includes(':'));
    report.push(`| ${r.status} | [${r.operator}](https://prts.wiki/index.php?oldid=${r.revision}) | ${r.name} | ${JSON.stringify(r.rule.base[0])} | ${r.rule.potential ?? '-'} | ${modules.join('、') || '-'} |`);
  }
  report.push('', '## 浮游单元共享属性','', '基础天赋 [攻击力%, 攻速]，模组与潜能版本按所选配置替换一次。','');
  for(const [id,rule] of drones) {
    const op=operators.find(o=>o.id===id);
    report.push(`- [${op.name}](https://prts.wiki/index.php?oldid=${op.source.revid}) · ${rule.name}：${JSON.stringify(rule.base)}`);
  }
  report.push('',`[澄闪](https://prts.wiki/index.php?oldid=${glow.source.revid}) 自爆每层 ${odds[1]}%，第 ${odds[2]} 次保底。单元各自计数，首击按首轮自爆概率计入。`);
  report.push('', '## 概率攻击倍率（审核的攻击来源）','', '基础版本按各自扣抗、保底及最终伤害后的结果加权；潜能与模组版本按对应条目替换。','');
  for(const [id,rule] of procs) {
    const op=operators.find(o=>o.id===id);
    const [p,scale]=rule.base[0];
    report.push(`- [${op.name}](https://prts.wiki/index.php?oldid=${op.source.revid}) · ${rule.name}：${Math.round(p*100)}% 概率 ×${scale}`);
  }
  report.push('', '## 攻击者固有穿透（独立于攻击属性）', '',
    '依据天赋中自身穿透属性直接加算的说明，按基础、潜能强化或模组替换版本取其一。','');
  for(const [id,rule] of penetration) {
    const op=operators.find(o=>o.id===id);
    const values=Object.entries(rule).filter(([,v])=>Array.isArray(v)).map(([k,v])=>`${k} ${v.join('/')}${rule.mode==='pct'?'%':''}`);
    report.push(`- [${op.name}](https://prts.wiki/index.php?oldid=${op.source.revid}) · ${rule.name} · ${rule.type}.${rule.mode} · 潜能 ${rule.potential} 强化：${values.join('、')}`);
  }
  report.push('', '## 防御后物理增伤（独立于攻击属性）', '',
    `- [${physical.name}](https://prts.wiki/index.php?oldid=${physical.source.revid}) · ${physicalRule.name}：无模组 +${physicalRule.base[0]}%，潜能 ${physicalRule.potential} 起 +${physicalRule.base[1]}%。模组按对应阶位替换。`,
    '', '## 自身生命条件（独立于常驻分类）', '', '生命条件按自身满生命计算，以下列出基础版本。', '');
  for (const op of operators.filter(o => hp.has(o.id))) {
    const rule = hp.get(op.id);
    const [threshold, atk, speed] = rule.base[0];
    report.push(`- [${op.name}](https://prts.wiki/index.php?oldid=${op.source.revid}) · ${rule.moduleType ?? rule.name}：生命值高于 ${threshold}% 时${atk ? `攻击力 +${atk}%` : `攻速 +${speed}`}`);
  }
  report.push('', '## 待复核条目：按首个拦截原因分组', '');
  const groups = new Map();
  for (const r of records.filter(x => x.status === '待复核')) {
    if (!groups.has(r.reason)) groups.set(r.reason, []);
    groups.get(r.reason).push(`[${r.operator} · ${r.name}](https://prts.wiki/index.php?oldid=${r.revision})`);
  }
  for (const [reason, items] of groups) {
    report.push(`### ${reason}（${items.length}）`, '', ...items.map(item => `- ${item}`), '');
  }
  return { data: lines.join('\n'), report: report.join('\n').trimEnd() + '\n', records, catalog };
}

export async function savePassives(output, check = false, reportsOnly = false) {
  for (const [path, text, isReport] of [
    ['../runtime/data/passives.generated.js', output.data, false],
    ['../../reports/passives.md', output.report, true],
  ]) {
    if (reportsOnly && !isReport) continue;
    const url = new URL(path, import.meta.url);
    if (check) {
      if ((await readFile(url, 'utf8')).replaceAll('\r\n', '\n') !== text) throw Error(`${path} 已过期，请运行 npm run data:passives`);
    } else if (isReport) await writeReport(url, text);
    else await writeFile(url, text, 'utf8');
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { PRTS_INTRINSICS } = await import('./source/prts-intrinsics.js');
  const { PRTS_OPERATORS } = await import('../runtime/data/prts-operators.js');
  const output = buildPassives(PRTS_INTRINSICS, PRTS_OPERATORS);
  if (process.argv.includes('--details')) console.log(JSON.stringify(output.records, null, 2));
  else {
    await savePassives(output, process.argv.includes('--check'), process.argv.includes('--reports-only'));
    console.log(output.report.split('\n').slice(4, 12).join('\n'));
  }
}
