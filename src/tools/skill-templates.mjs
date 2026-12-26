import { cleanInline } from './parsers/wikitext.mjs';
import { extractSkillFields } from './parsers/skill-extract.mjs';
import { PRTS_INTRINSICS } from './source/prts-intrinsics.js';
import { parameter } from './skill-source.mjs';

function intervalTiming(level) {
  const markers = level.markers.filter(m => m.before.endsWith('攻击间隔'));
  if (markers.length !== 1) return null;
  const { symbol, algorithm, display } = markers[0];
  const { value, percent } = parameter(algorithm);
  const shown = display.match(/\(([+*\-])([\d.]+%?)\)$/);
  if (!shown || !(symbol === '**' || (symbol === '*' && percent))) return null;
  const visible = parameter(shown[2]).value;
  const factor = symbol === '*' ? 1 + value : value;
  const expected = shown[1] === '*' ? visible : 1 + (shown[1] === '-' ? -visible : visible);
  if (!(factor > 0) || Math.abs(factor - expected) >= 1e-8) return null;
  return [symbol === '*' ? 'directPct' : 'finalMult', value];
}

function inferredDamageType(operator, desc, extractedType) {
  if (/伤害类型变为物理/.test(desc)) return 'physical';
  if (/(?:普通攻击的)?伤害类型变为.{0,3}法术/.test(desc)) return 'arts';
  if (extractedType === 'true' || extractedType === 'elemental') return extractedType;
  const trait = PRTS_INTRINSICS.find(item => item.id === operator.id)?.trait?.text ?? '';
  if (/法术伤害/.test(trait) && !/物理伤害/.test(trait)) return 'arts';
  return extractedType === 'arts' && /造成法术伤害/.test(desc) ? 'arts' : 'physical';
}

const PRIMARY_COUNT_DIGITS = Object.freeze({ 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 });

function primaryCount(value) {
  if (/^\d+$/.test(value)) return Number(value);
  if (value === '十') return 10;
  if (value.includes('十')) {
    const [tens, ones] = value.split('十');
    return (tens ? PRIMARY_COUNT_DIGITS[tens] ?? NaN : 1) * 10 + (ones ? PRIMARY_COUNT_DIGITS[ones] ?? NaN : 0);
  }
  return PRIMARY_COUNT_DIGITS[value] ?? NaN;
}

function primaryPhraseScale(desc) {
  const candidates = [];
  for (const match of desc.matchAll(/攻击力(?:提升|提高)至\s*(\d+(?:\.\d+)?)\s*%/g)) candidates.push(Number(match[1]) / 100);
  for (const match of desc.matchAll(/(\d+(?:\.\d+)?)\s*%\s*的?攻击力/g)) candidates.push(Number(match[1]) / 100);
  for (const match of desc.matchAll(/(\d+(?:\.\d+)?)\s*%\s*的?(?:物理|法术|真实|元素)伤害/g)) candidates.push(Number(match[1]) / 100);
  return candidates[0];
}

function primaryPhraseHits(desc) {
  let match = desc.match(/([一二两三四五六七八九十\d]+)\s*连击/);
  if (match) return primaryCount(match[1]);
  match = desc.match(/(?:造成|进行|发动|总计)\s*(?:[^，。；]{0,18}?的)?([一二两三四五六七八九十\d]+)\s*次(?:[^，。；]{0,30}?)?(?:攻击|斩击|伤害)/);
  if (match) return primaryCount(match[1]);
  match = desc.match(/([一二两三四五六七八九十\d]+)\s*把[^。；]{0,24}?每把/);
  if (match) return primaryCount(match[1]);
  match = desc.match(/额外射击\s*([一二两三四五六七八九十\d]+)\s*次/);
  if (match) return 1 + primaryCount(match[1]);
  return undefined;
}

function primaryMainDesc(desc) {
  let text = desc;
  const sustained = text.match(/；?(攻击力[+＋]\d+(?:\.\d+)?%，攻击变为[^；。]*?连击[^；。]*)/);
  if (sustained) text = sustained[1];
  text = text.replace(/；?若目标处于[^；。]*?爆发期间[^；。]*?额外造成[^；。]*/g, '');
  text = text.replace(/；?攻击对处于[^；。]*?爆发期间的目标额外造成[^；。]*/g, '');
  text = text.replace(/，?[^，；。]*?(?:回复|恢复)[^，；。]*?生命(?:值)?[，；]?/g, '，');
  text = text.replace(/携带此技能时：[^。；]*?(?:装置|我方干员)[^。；]*?攻击力[+＋]\d+(?:\.\d+)?%[，。；]?/g, '');
  text = text.replace(/，攻击生命比例[^。；]*?额外造成[^。；]*/g, '');
  text = text.replace(/；?攻击经过[^；。]*?额外造成[^；。]*/g, '');
  return text.replace(/，{2,}/g, '，').replace(/[，；]$/g, '').trim();
}

function primaryMainDamageType(operator, desc, extractedType) {
  if (/伤害类型变为物理/.test(desc)) return 'physical';
  if (/(?:普通攻击的)?伤害类型变为.{0,3}法术/.test(desc)) return 'arts';
  const explicit = desc.match(/造成[^。；，]{0,40}?(物理|法术|真实|元素)伤害/);
  if (explicit) return { 物理: 'physical', 法术: 'arts', 真实: 'true', 元素: 'elemental' }[explicit[1]];
  return inferredDamageType(operator, desc, extractedType);
}

// Calculation templates are reusable, reviewed skill shapes. They only match
// complete descriptions and return level data; skill identity and digests stay
// in skill-approvals.json until a template family is moved fully out of it.
export const SKILL_TEMPLATES = Object.freeze([
  {
    id: 'single-release-percent',
    label: '独立释放 · 单次/两段百分比伤害',
    kinds: ['burst'],
    summary: '立刻造成一次或两段伤害；每级只从原文读取伤害类型、倍率和段数。',
    slots: ['damageType', 'scale', 'hits'],
    boundary: '不继承普通攻击、充能或目标数；有技能持续时间或同一技能出现第二处伤害倍率时不匹配。范围、控制、回费等其他效果仍由覆盖率提示。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        if (l.duration) return null;
        const desc = cleanInline(l.source);
        const matches = [...desc.matchAll(/造成(两次)?相当于(?:自己)?攻击力(\d+)%的(物理|法术|真实)的?伤害/g)];
        if (matches.length !== 1) return null;
        const [, twice, pct, type] = matches[0];
        const scale = Number(pct) / 100;
        if (!(scale > 0)) return null;
        levels.push({ hits: twice ? 2 : 1, scale, damageType: ({ 物理: 'physical', 法术: 'arts', 真实: 'true' })[type] });
      }
      return levels;
    },
  },
  {
    id: 'multi-hit-volley',
    label: '同倍率二/三连击',
    kinds: ['volley'],
    summary: '下次攻击连续造成固定次数、每次同倍率的伤害；从完整句式读取段数和倍率。',
    slots: ['hits', 'scale'],
    boundary: '不含额外独立伤害段或目标数倍率；不同倍率或异种段由 sequence 规则处理。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        if (l.duration) return null;
        const desc = cleanInline(l.source);
        const text = desc.replace(/ (?:可|可以)充能\d+次$/, '');
        const match = /^下次攻击时连续射击2次，每次射击造成相当于攻击力(\d+)%的物理伤害$/.exec(text)
          ?? /^下次攻击的攻击力提升至(\d+)%，并连续攻击两次$/.exec(text)
          ?? /^下次攻击造成相当于攻击力(\d+)%的物理伤害，并连续攻击[两三]次$/.exec(text)
          ?? /^下次攻击连续攻击两次，每次造成相当于攻击力(\d+)%的法术伤害$/.exec(text)
          ?? /^下次攻击对(?:目标|周围最多\d+名地面敌人)造成两次相当于攻击力(\d+)%的物理伤害$/.exec(text);
        if (!match) return null;
        const scale = Number(match[1]) / 100;
        if (!(scale > 0)) return null;
        levels.push([text.endsWith('三次') ? 3 : 2, scale]);
      }
      return levels;
    },
  },
  {
    id: 'periodic-single-tick',
    label: '周期伤害 · 单跳',
    kinds: ['periodic'],
    summary: '只读取周期伤害的单跳倍率、伤害类型与持续秒数；不推算首跳、跳数或刷新。',
    slots: ['duration', 'damageType', 'scale', 'atk'],
    boundary: '仍只在 hit 口径输出单跳；周期计时、首跳和总跳数不在模板内。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        const desc = cleanInline(l.source);
        const textSeconds = desc.match(/持续(\d+)秒的孢子群/);
        const duration = textSeconds ? Number(textSeconds[1]) : l.duration;
        const magic = desc.match(/相当于攻击力(\d+)%的法术伤害/);
        const physical = desc.match(/攻击力\+(\d+)%.*每秒受到一次攻击/);
        if (!Number.isInteger(duration) || !(duration > 0) || !desc.includes('每秒') || (!magic && !physical)) return null;
        const scale = magic ? Number(magic[1]) / 100 : 1;
        if (!(scale > 0)) return null;
        levels.push({ duration, damageType: physical ? 'physical' : 'arts', scale, atk: physical ? Number(physical[1]) : 0 });
      }
      return levels;
    },
  },
  {
    id: 'proc-window',
    label: '概率天赋 · 固定状态窗口',
    kinds: ['procWindow'],
    summary: '读取攻击强化、连射或概率倍率，再由攻击天赋规则按每轮取期望。',
    slots: ['atk', 'hits', 'aspd', 'chanceMult'],
    boundary: '计算主击期望；控制、回费或其他触发来源由对应技能规则说明。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        const desc = cleanInline(l.source);
        const multi = /^攻击力\+(\d+)%，攻击变为(\d+)连射，并获得迷彩$/.exec(desc);
        const boost = /^技能持续时间内逐渐获得\d+点部署费用，攻击力\+(\d+)%，攻击速度\+(\d+)，第一天赋的触发几率提升至([\d.]+)倍$/.exec(desc);
        if (!(l.duration > 0) || (!multi && !boost)) return null;
        levels.push(multi
          ? { atk: Number(multi[1]), hits: Number(multi[2]), aspd: 0 }
          : { atk: Number(boost[1]), hits: 1, aspd: Number(boost[2]), chanceMult: Number(boost[3]) });
      }
      return levels;
    },
  },
  {
    id: 'next-hit-scale',
    label: '下次攻击 · 显式伤害类型与倍率',
    kinds: ['nextHit'],
    summary: '从“下次攻击”句式读取明确的伤害类型、倍率、段数与二连击/连射写法。',
    slots: ['damageType', 'scale', 'hits'],
    boundary: '要求伤害类型明确；带独立额外段或特殊解释的写法由逐技能规则定义。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        if (l.duration) return null;
        const desc = cleanInline(l.source);
        if (!/^下(?:一)?次/.test(desc)) return null;
        const direct = desc.match(/造成相当于攻击力(\d+)%的(物理|法术)?伤害/);
        const basic = desc.match(/攻击力(?:提高至|提升至)(\d+)%/);
        const double = desc.match(/变为攻击力(\d+)%的二连击/);
        const triple = desc.match(/三连击，每次造成相当于(\d+)%攻击力的物理伤害/);
        const scale = Number((direct ?? basic ?? double ?? triple)?.[1]) / 100;
        const hits = triple ? 3 : double || desc.includes('额外攻击一次') ? 2 : Number(desc.match(/变为(\d+)连射/)?.[1] ?? 1);
        const writtenType = direct?.[2];
        if (!(scale > 0) || hits < 1 || hits > 3 || !['物理', '法术'].includes(writtenType)) return null;
        levels.push({ hits, scale, damageType: writtenType === '法术' ? 'arts' : 'physical' });
      }
      return levels;
    },
  },
  {
    id: 'next-hit-field-parser',
    label: '下次攻击 · 通用字段提取',
    kinds: ['nextHit'],
    summary: '对没有逐技能优先句式的下次攻击，读取直接倍率、强化至倍率、二连击/连射段数，并用当前提取字段补足未明写的伤害类型。',
    slots: ['damageType', 'scale', 'hits'],
    boundary: '提取提示保留在审核依据中；模板槽位与逐级审核值一致时采用，其余由逐技能规则定义。',
    compile({ row, skill, operator }) {
      const levels = [];
      for (let i = 0; i < row.levels.length; i++) {
        const l = row.levels[i];
        if (l.duration) return null;
        const desc = cleanInline(l.source);
        if (!/^下(?:一)?次/.test(desc)) return null;
        const direct = desc.match(/造成相当于攻击力(\d+)%的(物理|法术)?伤害/);
        const basic = desc.match(/攻击力(?:提高至|提升至)(\d+)%/);
        const double = desc.match(/变为攻击力(\d+)%的二连击/);
        const triple = desc.match(/三连击，每次造成相当于(\d+)%攻击力的物理伤害/);
        const scale = Number((direct ?? basic ?? double ?? triple)?.[1]) / 100;
        const hits = triple ? 3 : double || desc.includes('额外攻击一次') ? 2 : Number(desc.match(/变为(\d+)连射/)?.[1] ?? 1);
        if (!(scale > 0) || !Number.isInteger(hits) || hits < 1 || hits > 3) return null;
        const writtenType = direct?.[2];
        const damageType = writtenType
          ? ({ 物理: 'physical', 法术: 'arts' })[writtenType]
          : extractSkillFields(operator, skill, skill.levels[i]).fields.damageType;
        if (!['physical', 'arts', 'true', 'elemental'].includes(damageType)) return null;
        levels.push({ hits, scale, damageType });
      }
      return levels;
    },
  },
  {
    id: 'next-attack-single-hit',
    label: '下次攻击 · 单次倍率',
    kinds: ['strike'],
    summary: '从“下次攻击”句式读取单次主击倍率；允许末尾附带不改变主击倍率的回复、停顿或推力说明。',
    slots: ['scale'],
    boundary: '计算主击；额外伤害、其他目标与充能次数由逐技能规则补充。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        if (l.duration) return null;
        const desc = cleanInline(l.source);
        const sheath = /^下次攻击使用刀鞘砸向敌人，造成相当于攻击力(\d+)%的物理伤害，令命中目标晕眩[\d.]+秒$/.exec(desc);
        const generic = /^下次攻击的攻击力提高至(\d+)%(?:，并回复自身[\d.]+%的生命|，并使目标停顿[\d.]+秒|，将目标朝攻击方向以小力度推开并造成[\d.]+秒停顿)?$/.exec(desc);
        const scale = Number((sheath ?? generic)?.[1]) / 100;
        if (!(scale > 0)) return null;
        levels.push(scale);
      }
      return levels;
    },
  },
  {
    id: 'interval-marker-factor',
    label: '攻击间隔 · 标记乘区',
    kinds: ['interval'],
    summary: '从 PRTS 算法标记读取攻击间隔的直接乘算或最终乘算因子，并核对显示括号。',
    slots: ['intervalMode', 'value'],
    boundary: '输出间隔标记；额外攻击、连击和属性变化由 basicHits 或逐技能规则补充，复合连击写法由组合模板处理。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        const desc = cleanInline(l.source);
        if (/攻击变为[三2]连击/.test(desc)) return null;
        const timing = intervalTiming(l);
        if (!timing) return null;
        levels.push(timing);
      }
      return levels;
    },
  },
  {
    id: 'interval-combo-window',
    label: '攻击间隔 · 连击与加攻组合',
    kinds: ['interval'],
    summary: '识别间隔乘区、攻击变为二/三连击和攻击力百分比的组合句式，生成间隔与连击槽位。',
    slots: ['intervalMode', 'value', 'hits', 'atk'],
    boundary: '用于能同时从描述完整读出的连击加攻窗口；其余复合效果由 basicHits 或逐技能规则处理。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        const desc = cleanInline(l.source);
        const combo = /攻击变为(三|2)连击/.exec(desc);
        if (!combo) return null;
        const timing = intervalTiming(l);
        const atk = desc.match(/攻击力(?:和防御力)?\+(\d+)%/);
        if (!timing || !atk) return null;
        levels.push([...timing, combo[1] === '三' ? 3 : 2, Number(atk[1])]);
      }
      return levels;
    },
  },
  {
    id: 'pure-stat-window',
    label: '固定属性窗口 · 纯自身属性',
    kinds: ['fixedWindow'],
    summary: '逐句读取纯攻击力百分比和固定攻速加成，生成强化后的普通攻击窗口。',
    slots: ['atk', 'aspd'],
    boundary: '每个逗号分句均为纯自身属性时采用；复合效果由逐技能规则定义。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        if (!(l.duration > 0)) return null;
        const stats = {};
        for (const clause of cleanInline(l.source).split(/，(?!使至多)/)) {
          const m = /^(攻击力|攻击速度|防御力|法术抗性)\+(\d+)(%?)$/.exec(clause);
          if (!m || Object.hasOwn(stats, m[1]) || (m[1] === '攻击速度') !== !m[3]) return null;
          stats[m[1]] = Number(m[2]);
        }
        if (!stats.攻击力 && !stats.攻击速度) return null;
        levels.push({ atk: stats.攻击力 ?? 0, aspd: stats.攻击速度 ?? 0 });
      }
      return levels;
    },
  },
  {
    id: 'compound-stat-window',
    label: '固定属性窗口 · 攻击与防御复合写法',
    kinds: ['fixedWindow'],
    summary: '识别“攻击力和防御力各+X%”或“所有先锋干员攻击力和防御力+X%”等常见复合句式，只取其中属于自身的攻击力百分比。',
    slots: ['atk'],
    boundary: '需要额外战斗条件才能确定自身是否受加成时不匹配。',
    compile({ row, operator }) {
      const levels = [];
      for (const l of row.levels) {
        const desc = cleanInline(l.source);
        const both = /(?:^|，)攻击力和防御力各\+(\d+)%$/.exec(desc);
        const vanguard = operator.profession === '先锋'
          ? desc.match(/所有先锋干员攻击力和防御力\+(\d+)%/)
          : null;
        const plain = /攻击力和防御力\+(\d+)%，阻挡数\+1/.exec(desc);
        const atk = Number((both ?? vanguard ?? plain)?.[1]);
        if (!(atk > 0)) return null;
        levels.push({ atk, aspd: 0 });
      }
      return levels;
    },
  },
  {
    id: 'extracted-stat-window',
    label: '固定属性窗口 · 提取槽位',
    kinds: ['fixedWindow'],
    summary: '对带附加说明但没有提取警告的属性窗口，读取自身攻击力和攻速字段，再按普通攻击结算。',
    slots: ['atk', 'aspd'],
    boundary: '有提取警告、未匹配纯属性句式且字段提取与审核值不一致时退出，继续走逐技能窗口槽位。',
    compile({ row, skill, operator, audit }) {
      if (row.warnings?.length || audit?.warnings?.length) return null;
      return row.levels.map((l, i) => {
        const extracted = extractSkillFields(operator, skill, skill.levels[i]).fields;
        return { atk: extracted.selfAtkPct ?? 0, aspd: extracted.selfAspd ?? 0 };
      });
    },
  },
  {
    id: 'direct-stat-replacement',
    label: '等价替换 · 自身攻击/攻速',
    kinds: ['stats'],
    summary: '仅采用算法初审已标记为 eligible 的纯自身属性替换候选；逐级核对算法值与显示文本。',
    slots: ['atk', 'aspd'],
    boundary: '只替换属性字段，不生成伤害段；标记一致或显示值不一致时不匹配。',
    compile({ row, audit }) {
      if (!audit?.eligible) return null;
      const levels = [];
      for (const l of row.levels) {
        const effects = audit.levels.find(x => x.level === l.level)?.replacement;
        if (!Array.isArray(effects) || !effects.length) return null;
        let atk = 0;
        let aspd = 0;
        const values = [];
        for (const e of effects) {
          if (e.type === 'attack' && e.mode === 'directPct') {
            atk = Number((e.value * 100).toFixed(6));
            values.push(`攻击力+${atk}%`);
          } else if (e.type === 'aspd' && e.mode === 'add') {
            aspd = e.value;
            values.push(`攻击速度+${aspd}`);
          } else return null;
        }
        if (!atk && !aspd) return null;
        if (values.join('，') !== cleanInline(l.source)) return null;
        levels.push([atk, aspd]);
      }
      return levels;
    },
  },
  {
    id: 'extracted-primary-hit',
    label: '独立主击 · 字段提取槽位',
    kinds: ['primary'],
    summary: '读取自身加攻、攻击倍率、段数和伤害类型，生成选定的单次/单跳主击槽位。',
    slots: ['damageType', 'atk', 'scale', 'hits'],
    boundary: '生成基础主击槽位；穿透、减抗、天赋修正、分段与提取差异按逐级审核结果处理，一致时采用。',
    compile({ row, skill, operator }) {
      const levels = [];
      for (let i = 0; i < row.levels.length; i++) {
        const extracted = extractSkillFields(operator, skill, skill.levels[i]).fields;
        const desc = cleanInline(row.levels[i].source);
        const level = {
          damageType: extracted.damageType,
          atk: extracted.selfAtkPct ?? 0,
          scale: extracted.attackScale ?? 1,
          hits: extracted.hitsPerAttack ?? 1,
        };
        if (!['physical', 'arts', 'true', 'elemental'].includes(level.damageType)) return null;
        if (!(level.scale > 0) || !Number.isInteger(level.hits) || level.hits < 1 || level.hits > 100) return null;
        levels.push(level);
      }
      return levels;
    },
  },
  {
    id: 'contextual-primary-hit',
    label: '独立主击 · 语境伤害类型',
    kinds: ['primary'],
    summary: '在基础主击槽位上，按“伤害类型变为”或干员基础伤害类型修正主击类型，不改倍率、加攻或段数。',
    slots: ['damageType', 'atk', 'scale', 'hits'],
    boundary: '基础提取或其他槽位与逐级审核结果一致时采用；额外段、条件附伤和特殊主体由逐技能规则定义。',
    compile({ row, skill, operator }) {
      const levels = [];
      for (let i = 0; i < row.levels.length; i++) {
        const extracted = extractSkillFields(operator, skill, skill.levels[i]).fields;
        const desc = cleanInline(row.levels[i].source);
        const level = {
          damageType: inferredDamageType(operator, desc, extracted.damageType),
          atk: extracted.selfAtkPct ?? 0,
          scale: extracted.attackScale ?? 1,
          hits: extracted.hitsPerAttack ?? 1,
        };
        if (!['physical', 'arts', 'true', 'elemental'].includes(level.damageType)) return null;
        if (!(level.scale > 0) || !Number.isInteger(level.hits) || level.hits < 1 || level.hits > 100) return null;
        levels.push(level);
      }
      return levels;
    },
  },
  {
    id: 'primary-phrase-variant',
    label: '独立主击 · 百分比语序与显式段数',
    kinds: ['primary'],
    summary: '补充读取“X%攻击力”“X%的物理/法术/真实/元素伤害”“攻击力提高至X%”以及“N连击/N次攻击或斩击/N把飞刀/额外射击N次”等显式主伤写法。',
    slots: ['damageType', 'atk', 'scale', 'hits'],
    boundary: '补充显式主伤槽位；条件分支、额外段、目标变化、随机目标、特殊主体和技能结束爆发由逐技能规则与覆盖说明处理。',
    compile({ row, skill, operator }) {
      const levels = [];
      for (let i = 0; i < row.levels.length; i++) {
        const extracted = extractSkillFields(operator, skill, skill.levels[i]).fields;
        const desc = cleanInline(row.levels[i].source);
        const level = {
          damageType: extracted.damageType,
          atk: extracted.selfAtkPct ?? 0,
          scale: extracted.attackScale ?? 1,
          hits: extracted.hitsPerAttack ?? 1,
        };
        if (level.scale === 1) {
          const scale = primaryPhraseScale(desc);
          if (scale !== undefined) level.scale = scale;
        }
        if (level.hits === 1) {
          const hits = primaryPhraseHits(desc);
          if (hits !== undefined) level.hits = hits;
        }
        if (!['physical', 'arts', 'true', 'elemental'].includes(level.damageType)) return null;
        if (!(level.scale > 0) || !Number.isInteger(level.hits) || level.hits < 1 || level.hits > 100) return null;
        levels.push(level);
      }
      return levels;
    },
  },
  {
    id: 'primary-main-clause',
    label: '独立主击 · 主伤条款选择',
    kinds: ['primary'],
    summary: '先剥离条件额外伤害、治疗回复、装置/友军加攻和额外段等非主伤条款，再读取剩余主伤句的倍率、加攻、段数与伤害类型。',
    slots: ['damageType', 'atk', 'scale', 'hits'],
    boundary: '用于主伤句明确且剥离后与逐级审核值一致的技能；初始爆发、特性附加段和按备注拆半的爆炸由专用规则处理。',
    compile({ row, skill, operator }) {
      const levels = [];
      for (let i = 0; i < row.levels.length; i++) {
        const desc = primaryMainDesc(cleanInline(row.levels[i].source));
        const extracted = extractSkillFields(operator, skill, { ...skill.levels[i], desc }).fields;
        const level = {
          damageType: primaryMainDamageType(operator, desc, extracted.damageType),
          atk: extracted.selfAtkPct ?? 0,
          scale: extracted.attackScale ?? 1,
          hits: extracted.hitsPerAttack ?? 1,
        };
        const compoundAtk = desc.match(/攻击力和防御力\s*[+＋]\s*(\d+(?:\.\d+)?)\s*%/);
        if (compoundAtk) level.atk = Number(compoundAtk[1]);
        if (level.scale === 1) {
          const scale = primaryPhraseScale(desc);
          if (scale !== undefined) level.scale = scale;
        }
        if (level.hits === 1) {
          const hits = primaryPhraseHits(desc);
          if (hits !== undefined) level.hits = hits;
        }
        if (!['physical', 'arts', 'true', 'elemental'].includes(level.damageType)) return null;
        if (!(level.scale > 0) || !Number.isInteger(level.hits) || level.hits < 1 || level.hits > 100) return null;
        levels.push(level);
      }
      return levels;
    },
  },
  {
    id: 'extracted-steady-window',
    label: '固定状态攻击窗口 · 字段提取槽位',
    kinds: ['steady'],
    summary: '持续攻击窗口读取加攻、攻速、倍率、段数、间隔变化与伤害类型。',
    slots: ['damageType', 'atk', 'aspd', 'scale', 'hits', 'seconds/observation'],
    boundary: '生成基础窗口槽位；模组分支、特殊修正与提取差异按逐级审核结果处理，一致时采用。',
    compile({ row, skill, operator }) {
      const levels = [];
      for (let i = 0; i < row.levels.length; i++) {
        const l = row.levels[i];
        const extracted = extractSkillFields(operator, skill, skill.levels[i]).fields;
        const desc = cleanInline(l.source);
        const level = {
          damageType: inferredDamageType(operator, desc, extracted.damageType),
          atk: extracted.selfAtkPct ?? 0,
          aspd: extracted.selfAspd ?? 0,
          scale: extracted.attackScale ?? 1,
          hits: extracted.hitsPerAttack ?? 1,
          intervalAdd: extracted.intervalAdd ?? 0,
        };
        const compoundAtk = desc.match(/攻击力、[^，]{0,20}各\+(\d+)%/);
        if (compoundAtk) level.atk = Number(compoundAtk[1]);
        const signedAspd = desc.match(/攻击速度[^，]*[（(]([+\-]\d+)[）)]/);
        if (signedAspd) level.aspd = Number(signedAspd[1]);
        const projectile = desc.match(/每次攻击额外发射(\d+)个回旋投射物/);
        if (projectile) level.hits = 1 + Number(projectile[1]);
        const signedInterval = desc.match(/攻击间隔[^，()（）]*[（(]([+\-][\d.]+)s[）)]/);
        if (signedInterval) level.intervalAdd = Number(signedInterval[1]);
        if (!['physical', 'arts', 'true', 'elemental'].includes(level.damageType)) return null;
        if (!(level.scale > 0) || !Number.isInteger(level.hits) || level.hits < 1 || level.hits > 100) return null;
        if (!l.duration) {
          if (['char_263_skadi:sk2', 'char_337_utage:sk2', 'char_250_phatom:sk1', 'char_237_gravel:sk1', 'char_237_gravel:sk2'].includes(row.id)) {
            const seconds = Number(desc.match(/(\d+)秒/)?.[1]);
            if (!(seconds > 0)) return null;
            level.seconds = seconds;
          } else {
            if (row.trigger !== '被动' && !desc.includes('持续时间无限')) return null;
            level.observation = desc.includes('持续时间无限') ? 30 : 15;
          }
        }
        levels.push(level);
      }
      return levels;
    },
  },
  {
    id: 'basic-extracted-steady-window',
    label: '固定状态攻击窗口 · 基础字段提取',
    kinds: ['steady'],
    summary: '直接使用基础提取的加攻、攻速、倍率、段数、间隔与伤害类型；不猜复合句式和语境类型。',
    slots: ['damageType', 'atk', 'aspd', 'scale', 'hits', 'seconds/observation'],
    boundary: '数值与逐级审核结果一致时采用；复合句式与语境类型由对应模板处理。',
    compile({ row, skill, operator }) {
      const levels = [];
      for (let i = 0; i < row.levels.length; i++) {
        const l = row.levels[i];
        const extracted = extractSkillFields(operator, skill, skill.levels[i]).fields;
        const level = {
          damageType: extracted.damageType,
          atk: extracted.selfAtkPct ?? 0,
          aspd: extracted.selfAspd ?? 0,
          scale: extracted.attackScale ?? 1,
          hits: extracted.hitsPerAttack ?? 1,
          intervalAdd: extracted.intervalAdd ?? 0,
        };
        if (!['physical', 'arts', 'true', 'elemental'].includes(level.damageType)) return null;
        if (!(level.scale > 0) || !Number.isInteger(level.hits) || level.hits < 1 || level.hits > 100) return null;
        const desc = cleanInline(l.source);
        if (!l.duration) {
          if (['char_263_skadi:sk2', 'char_337_utage:sk2', 'char_250_phatom:sk1', 'char_237_gravel:sk1', 'char_237_gravel:sk2'].includes(row.id)) {
            const seconds = Number(desc.match(/(\d+)秒/)?.[1]);
            if (!(seconds > 0)) return null;
            level.seconds = seconds;
          } else {
            if (row.trigger !== '被动' && !desc.includes('持续时间无限')) return null;
            level.observation = desc.includes('持续时间无限') ? 30 : 15;
          }
        }
        levels.push(level);
      }
      return levels;
    },
  },
  {
    id: 'fixed-ammo-profile',
    label: '固定基础弹药 · 单发槽位',
    kinds: ['ammo'],
    summary: '从“攻击装有 N 发弹药”读取轮数（或按每次消耗多发折算攻击次数），并提取攻击力、单发倍率、伤害类型、连击数、间隔百分比和跟随伤害倍率。',
    slots: ['rounds', 'ammoCount', 'ammoPerRound', 'hits', 'scale', 'damageType', 'atk', 'interval', 'extra'],
    boundary: '只按整个基础弹匣全部命中估算；不模拟装填、打断、第二目标、爆炸落点或弹药强化。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        const desc = cleanInline(l.source);
        const rounds = desc.match(/攻击装有(\d+)发弹药/);
        if (!rounds) return null;
        const data = { rounds: Number(rounds[1]), hits: 1, scale: 1, damageType: 'physical', atk: 0 };
        const consume = desc.match(/每次攻击消耗(\d+)发/);
        if (consume) {
          data.ammoCount = Number(rounds[1]);
          data.ammoPerRound = Number(consume[1]);
          if (!Number.isInteger(data.ammoPerRound) || data.ammoPerRound < 1) return null;
          data.rounds = Math.ceil(data.ammoCount / data.ammoPerRound);
        }
        const atk = desc.match(/攻击力\+(\d+)%/);
        if (atk) data.atk = Number(atk[1]);
        const main = desc.match(/(?:每次攻击造成|每次造成|发射龙矢对敌人造成|造成)(?:相当于)?(?:自己)?攻击力(\d+)%的(?:范围)?(物理|法术|真实)伤害/);
        if (main) {
          data.scale = Number(main[1]) / 100;
          data.damageType = ({ 物理: 'physical', 法术: 'arts', 真实: 'true' })[main[2]];
        }
        if (desc.includes('五连击')) data.hits = 5;
        if (/攻击造成两次伤害/.test(desc)) data.hits = 2;
        const interval = desc.match(/攻击间隔[^()（）]*[（(]([+\-])([\d.]+)%[）)]/);
        if (interval) data.interval = ['directPct', (interval[1] === '-' ? -1 : 1) * Number(interval[2]) / 100];
        const extra = desc.match(/对目标以及周围敌人造成相当于攻击力(\d+)%的物理伤害/);
        if (extra) data.extra = Number(extra[1]) / 100;
        if (!(data.rounds > 0) || !(data.scale > 0) || !Number.isInteger(data.hits) || data.hits < 1) return null;
        levels.push(data);
      }
      return levels;
    },
  },
  {
    id: 'next-hit-follow-damage',
    label: '下次攻击 · 主击与后续伤害',
    kinds: ['follow'],
    summary: '读取一次主击倍率与后续法术伤害倍率、持续秒数；无显式主击倍率时按 100% 普通主击。',
    slots: ['primaryScale', 'artsScale', 'hits'],
    boundary: '只算一次触发后的单目标后续伤害，不模拟中断、刷新、范围或额外控制。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        const desc = cleanInline(l.source);
        const extra = desc.match(/相当于(?:伊内丝)?攻击力(\d+)%的法术伤害/) ?? desc.match(/相当于火哨(\d+)%攻击力的法术伤害/);
        const primary = desc.match(/造成(\d+)%攻击力的物理伤害/);
        const seconds = desc.match(/持续(\d+)秒|目标(\d+)秒内/);
        if (l.duration || !extra || !(desc.includes('每秒') ? seconds : desc.includes('额外造成一次'))) return null;
        levels.push([
          { damageType: 'physical', scale: primary ? Number(primary[1]) / 100 : 1 },
          { damageType: 'arts', scale: Number(extra[1]) / 100, hits: seconds ? Number(seconds[1] ?? seconds[2]) : 1 },
        ]);
      }
      return levels;
    },
  },
  {
    id: 'hit-threshold-progression',
    label: '命中推进 · 连射阈值或属性偷取',
    kinds: ['progression'],
    summary: '识别“命中 N 次后改为 M 连射”的阈值推进，或“偷取 X 点攻速/防御，最多 Y 点”的逐次成长规则。',
    slots: ['threshold', 'initial', 'after', 'step', 'limit', 'stat'],
    boundary: '只描述同一目标持续在场的推进参数；不模拟换目标、中断、偷取重置或中途打断。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        if (!(l.duration > 0)) return null;
        const desc = cleanInline(l.source);
        const pair = desc.match(/攻击变为(\d+)连射，击中目标(\d+)次后技能剩余时间内攻击变为(\d+)连射/);
        if (pair) {
          levels.push({ type: 'hits', initial: Number(pair[1]), threshold: Number(pair[2]), after: Number(pair[3]) });
          continue;
        }
        const steal = desc.match(/偷取目标(\d+)点(攻击速度|防御力)。?（最多(\d+)点/);
        if (!steal) return null;
        levels.push({ type: steal[2] === '攻击速度' ? 'aspd' : 'defense', step: Number(steal[1]), limit: Number(steal[3]) });
      }
      return levels;
    },
  },
  {
    id: 'multi-kind-sequence',
    label: '独立多段 · 异倍率或异种伤害序列',
    kinds: ['sequence'],
    summary: '识别“先 N 次普通倍率再末击加倍”“先 N 枚导弹再飞踢”“先法术后物理”等可枚举顺序，并生成有序伤害段。',
    slots: ['segments'],
    boundary: '只取选定单目标，按全部段命中估算；不含额外目标、弹道延迟、换位或技能后状态。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        const desc = cleanInline(l.source);
        const slash = desc.match(/立刻对前方进行(\d+)次斩击，每次对最多\d+名敌人造成攻击力(\d+)%的物理伤害（最后一击系数加倍/);
        if (slash) {
          const scale = Number(slash[2]) / 100;
          levels.push([
            { damageType: 'physical', hits: Number(slash[1]) - 1, scale },
            { damageType: 'physical', scale: scale * 2 },
          ]);
          continue;
        }
        const kick = desc.match(/发射(\d+)枚导弹，每枚导弹造成相当于攻击力(\d+)%的物理伤害，之后自身飞踢向目标，对目标及目标周围敌人造成相当于攻击力(\d+)%的物理伤害/);
        if (kick) {
          levels.push([
            { damageType: 'physical', hits: Number(kick[1]), scale: Number(kick[2]) / 100 },
            { damageType: 'physical', scale: Number(kick[3]) / 100 },
          ]);
          continue;
        }
        const mixed = desc.match(/对前方范围内最多\d+名敌人造成相当于攻击力(\d+)%的物理和相当于攻击力(\d+)%的法术伤害/);
        if (mixed) {
          levels.push([
            { damageType: 'arts', scale: Number(mixed[2]) / 100 },
            { damageType: 'physical', scale: Number(mixed[1]) / 100 },
          ]);
          continue;
        }
        return null;
      }
      return levels;
    },
  },
  {
    id: 'scatter-trait-window',
    label: '散射手 · 特性覆盖普攻窗口',
    kinds: ['scatter'],
    summary: '识别散射手的“全范围特性加成”和“普通攻击变二连击”两种窗口，并读取特性的基础/模组倍率。',
    slots: ['atk', 'hits', 'baseScale', 'moduleScale', 'intervalAdd'],
    boundary: '倍率来自已保存的干员特性与模组原文；不假设敌人位于正前一排，不覆盖额外目标。',
    compile({ row, operator }) {
      const intrinsic = PRTS_INTRINSICS.find(item => item.id === operator.id);
      const trait = intrinsic?.trait;
      const module = intrinsic?.modules.find(item => item.type === 'RPR-X');
      const traitScale = text => Number(text.match(/对自己前方一横排的敌人攻击力提升至(\d+)%/)?.[1]) / 100;
      if (!trait || !module) return null;
      const baseScale = traitScale(trait.text);
      const moduleScale = traitScale(module.trait.text);
      if (!(baseScale > 1) || !(moduleScale > 1)) return null;
      const levels = [];
      for (const l of row.levels) {
        if (!(l.duration > 0)) return null;
        const desc = cleanInline(l.source);
        const all = /^攻击力\+(\d+)%，攻击时对攻击范围内的所有敌人应用特性加成$/.exec(desc);
        if (all) {
          levels.push({ atk: Number(all[1]), hits: 1, baseScale, moduleScale });
          continue;
        }
        const double = /^普通攻击变为二连击，且攻击间隔[^()]+缩短\((-?[\d.]+)\)$/.exec(desc);
        if (double) {
          levels.push({ atk: 0, hits: 2, intervalAdd: Number(double[1]) });
          continue;
        }
        return null;
      }
      return levels;
    },
  },
  {
    id: 'shock-trait-window',
    label: '投掷手余震 · 追加法术或末段余震',
    kinds: ['shock'],
    summary: '识别下次攻击的一次法术追加，或技能期间攻击力、间隔与额外余震次数，生成投掷手余震参数。',
    slots: ['arts', 'extra', 'interval', 'atk'],
    boundary: '仅在目标持续位于余震范围时估算；不模拟落地延迟、范围外移出或其他敌人数量。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        const desc = cleanInline(l.source);
        const magic = /^下次攻击额外造成一次相当于攻击力(\d+)%的法术伤害$/.exec(desc);
        if (magic && !l.duration) {
          levels.push({ arts: Number(magic[1]) / 100, extra: 0 });
          continue;
        }
        const splash = /攻击间隔增大\((\+)(\d+)%\)，攻击力\+(\d+)%，溅射范围扩大，每次攻击额外造成(\d+)次余震/.exec(desc);
        if (!splash || !(l.duration > 0)) return null;
        levels.push({ interval: ['directPct', Number(splash[2]) / 100], atk: Number(splash[3]), extra: Number(splash[4]) });
      }
      return levels;
    },
  },
  {
    id: 'single-target-bonus-window',
    label: '单目标条件强化窗口',
    kinds: ['solo'],
    summary: '读取攻击力加成与“仅攻击到一个敌人时倍率提升至”的条件倍率。',
    slots: ['atk', 'scale'],
    boundary: '只在目标数量恰好为 1 时使用该倍率；额外目标和技能期间目标变化不并入。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        if (!(l.duration > 0)) return null;
        const match = /^攻击力\+(\d+)%，攻击距离\+1，攻击目标数\+1，仅攻击到一个敌人时对其攻击力提升至(\d+)%$/.exec(cleanInline(l.source));
        if (!match) return null;
        levels.push({ atk: Number(match[1]), scale: Number(match[2]) / 100 });
      }
      return levels;
    },
  },
  {
    id: 'healing-attack-strike',
    label: '攻击附带治疗 · 单次主击',
    kinds: ['healingStrike'],
    summary: '识别下次攻击提高攻击力并为另一目标附加治疗的写法，只取法术主击倍率。',
    slots: ['damageType', 'scale', 'hits'],
    boundary: '治疗量不属于伤害；不按技能倍率或额外治疗目标推算输出。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        const match = /^下次攻击的攻击力提升至(\d+)%，且触发的特性额外治疗一个目标$/.exec(cleanInline(l.source));
        if (!match || l.duration) return null;
        levels.push({ hits: 1, damageType: 'arts', scale: Number(match[1]) / 100 });
      }
      return levels;
    },
  },
  {
    id: 'barrage-fixed-hits',
    label: '有限连续斩击 · 固定同倍率次数',
    kinds: ['barrage'],
    summary: '读取“发动 N 次连续斩击、每次造成攻击力 X%”并生成全部命中时的段数与倍率。',
    slots: ['hits', 'scale'],
    boundary: '只在单目标持续在场并全部命中时估算；不模拟击杀、目标转移或技能中断。',
    compile({ row }) {
      const levels = [];
      for (const l of row.levels) {
        const match = /^向周围寻找最近的敌方目标，对其发动(\d+)次连续斩击，每次造成相当于攻击力(\d+)%的物理伤害/.exec(cleanInline(l.source));
        if (!match || l.duration) return null;
        levels.push([Number(match[1]), Number(match[2]) / 100]);
      }
      return levels;
    },
  },
]);

const BY_KIND = new Map();
for (const template of SKILL_TEMPLATES) {
  for (const kind of template.kinds) {
    const list = BY_KIND.get(kind) ?? [];
    if (list.some(existing => existing.id === template.id)) throw new Error(`技能模板重复声明规则类型 ${kind}`);
    list.push(template);
    BY_KIND.set(kind, list);
  }
}

export function templateForKind(kind) {
  return templatesForKind(kind)[0] ?? null;
}

export function templatesForKind(kind) {
  return BY_KIND.get(kind) ?? [];
}

export function compileSkillTemplates({ row, skill, operator, kind, audit, spec }) {
  const matches = [];
  for (const template of templatesForKind(kind)) {
    const levels = template.compile({ row, skill, operator, audit, spec });
    if (!levels) continue;
    if (!Array.isArray(levels) || levels.length !== skill.levels.length) {
      throw new Error(`${row.id} 模板 ${template.id} 未覆盖全部等级`);
    }
    matches.push({ id: template.id, levels });
  }
  return matches;
}

export function compileSkillTemplate(args) {
  return compileSkillTemplates(args)[0] ?? null;
}

export const SKILL_TEMPLATE_INDEX = new Map(SKILL_TEMPLATES.map(template => [template.id, template]));
