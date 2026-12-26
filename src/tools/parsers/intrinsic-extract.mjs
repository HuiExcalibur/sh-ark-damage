/**
 * PRTS 固有能力结构化提取。
 *
 * 输出是「文本提取 + 候选机制分类」，用于后续逐类核对、生成计算参数；
 * 尚未接入伤害引擎。tag / signal 只表示描述中识别到某类机制，
 * 不表示已确认作用对象、乘区、常驻性、叠层方式或游戏内实测结果。
 */
import { EMPTY_SKILL_FIELDS } from '../../public/skill-fields.js';
import { cleanInline, parsePageTemplates } from './wikitext.mjs';
import { extractSkillFields } from './skill-extract.mjs';

export const INTRINSIC_SCHEMA = 'sh-ark-damage.intrinsics/v1';

export const MECHANIC_TAGS = [
  { id: 'attack.modifier', label: '攻击力数值 / 百分比变化', group: '属性变化' },
  { id: 'defense.modifier', label: '防御力变化', group: '属性变化' },
  { id: 'resistance.modifier', label: '法术抗性变化', group: '属性变化' },
  { id: 'hp.modifier', label: '生命上限 / 生命值变化', group: '属性变化' },
  { id: 'aspd.modifier', label: '攻击速度变化', group: '属性变化' },
  { id: 'interval.modifier', label: '攻击间隔变化', group: '属性变化' },
  { id: 'deployCost.modifier', label: '部署费用变化 / 获得 / 返还', group: '属性变化' },
  { id: 'redeploy.modifier', label: '再部署时间变化', group: '属性变化' },
  { id: 'attack.scale', label: '攻击力倍率（提升 / 降低至）', group: '倍率' },
  { id: 'damage.scale', label: '伤害提升 / 降低至', group: '倍率' },
  { id: 'damage.attackScale', label: '以攻击力百分比计算伤害', group: '倍率' },
  { id: 'defense.penetration', label: '无视防御 / 防御穿透', group: '穿透与增减伤' },
  { id: 'resistance.penetration', label: '无视法抗 / 法抗穿透', group: '穿透与增减伤' },
  { id: 'damage.fragile', label: '脆弱', group: '穿透与增减伤' },
  { id: 'damage.increase', label: '伤害提升（不含提升至）', group: '穿透与增减伤' },
  { id: 'damage.reduction', label: '减伤 / 受到伤害降低', group: '穿透与增减伤' },
  { id: 'damage.protection', label: '庇护', group: '穿透与增减伤' },
  { id: 'damage.shield', label: '护盾', group: '穿透与增减伤' },
  { id: 'defense.dodge', label: '闪避', group: '穿透与增减伤' },
  { id: 'damage.physical', label: '物理伤害', group: '伤害类型与方式' },
  { id: 'damage.arts', label: '法术伤害', group: '伤害类型与方式' },
  { id: 'damage.true', label: '真实伤害', group: '伤害类型与方式' },
  { id: 'damage.elemental', label: '元素伤害', group: '伤害类型与方式' },
  { id: 'elemental.impairment', label: '元素损伤', group: '伤害类型与方式' },
  { id: 'damage.additional', label: '额外伤害 / 余震 / 附加伤害', group: '伤害类型与方式' },
  { id: 'damage.dot', label: '持续伤害 / 每秒伤害', group: '伤害类型与方式' },
  { id: 'damage.reflect', label: '反击 / 反伤', group: '伤害类型与方式' },
  { id: 'damage.crit', label: '暴击', group: '伤害类型与方式' },
  { id: 'attack.multiHit', label: '连击 / 连射 / 多次攻击', group: '攻击行为' },
  { id: 'attack.range', label: '攻击范围 / 溅射范围变化', group: '攻击行为' },
  { id: 'attack.targeting', label: '优先攻击 / 索敌', group: '攻击行为' },
  { id: 'target.air', label: '空中 / 飞行单位', group: '攻击目标' },
  { id: 'target.ground', label: '地面单位', group: '攻击目标' },
  { id: 'condition.trigger', label: '触发条件 / 状态限定', group: '触发与动态机制' },
  { id: 'probability.random', label: '概率 / 随机', group: '触发与动态机制' },
  { id: 'stacking', label: '叠层 / 逐渐变化', group: '触发与动态机制' },
  { id: 'unit.summon', label: '召唤物 / 浮游单元 / 独立单位', group: '对象与资源' },
  { id: 'ammo', label: '弹药 / 装填', group: '对象与资源' },
  { id: 'trap', label: '陷阱', group: '对象与资源' },
  { id: 'heal', label: '治疗 / 生命恢复', group: '对象与资源' },
  { id: 'sp', label: '技力 / SP', group: '对象与资源' },
  { id: 'status.stun', label: '晕眩', group: '状态与位移' },
  { id: 'status.slow', label: '停顿 / 减速', group: '状态与位移' },
  { id: 'status.bind', label: '束缚', group: '状态与位移' },
  { id: 'status.cold', label: '寒冷', group: '状态与位移' },
  { id: 'status.freeze', label: '冻结', group: '状态与位移' },
  { id: 'status.sleep', label: '睡眠', group: '状态与位移' },
  { id: 'status.fear', label: '恐惧', group: '状态与位移' },
  { id: 'status.palsy', label: '麻痹', group: '状态与位移' },
  { id: 'status.silence', label: '沉默 / 特殊能力失效', group: '状态与位移' },
  { id: 'control.displacement', label: '失衡 / 浮空 / 击退 / 拖拽', group: '状态与位移' },
];
const TAG_ORDER = new Map(MECHANIC_TAGS.map((tag, index) => [tag.id, index]));
const orderTags = (set) => [...set].sort((a, b) => (TAG_ORDER.get(a) ?? 999) - (TAG_ORDER.get(b) ?? 999));

const KEYWORD_RULES = [
  ['damage.physical', /物理伤害/],
  ['damage.arts', /法术伤害/],
  ['damage.true', /真实伤害/],
  ['damage.elemental', /元素伤害/],
  ['elemental.impairment', /元素损伤|凋亡损伤|神经损伤|灼燃损伤|侵蚀损伤/],
  ['damage.additional', /额外造成|额外伤害|余震|附伤|追加(?:一次|伤害)/],
  ['damage.dot', /持续[^。；]{0,20}(?:伤害|受到)|每秒[^。；]{0,18}伤害|中毒/],
  ['damage.reflect', /反击|反伤/],
  ['damage.crit', /暴击/],
  ['damage.fragile', /脆弱/],
  ['damage.reduction', /受到的?[^。；]{0,12}伤害(?:降低|减少)|伤害减免|减伤/],
  ['damage.increase', /造成的?[^。；]{0,12}伤害(?:提升|提高|增加)(?!至)|伤害增加/],
  ['damage.protection', /庇护/],
  ['damage.shield', /护盾/],
  ['defense.dodge', /闪避/],
  ['attack.multiHit', /连击|连射|连发|总计\s*\d+\s*次|额外(?:造成)?\s*\d+\s*次|攻击变为[^。；]{0,8}(?:连击|连射)/],
  ['attack.range', /攻击范围(?:扩大|缩小|改变|提升)|攻击范围\s*[+＋\-−]\s*\d|溅射范围/],
  ['attack.targeting', /优先攻击|索敌/],
  ['target.air', /空中|飞行/],
  ['target.ground', /地面/],
  ['condition.trigger', /若|当[^。；]{0,12}时|时(?:触发|生效|获得|立即|使|，|受到|攻击|阻挡)|范围内|低于|高于|至少|存在|阻挡|部署后|置入战场|开启技能|技能期间|击倒|命中|经过|进入|离开/],
  ['probability.random', /几率|概率|随机/],
  ['stacking', /叠加|逐渐|最多[^。；]{0,12}层|每次[^。；]{0,12}(?:提升|提高|增加|降低)/],
  ['unit.summon', /召唤|浮游单元|浮游炮|打字机|召唤物|重构体/],
  ['ammo', /弹药|装填/],
  ['trap', /陷阱/],
  ['heal', /治疗|恢复[^。；]{0,15}生命|回复[^。；]{0,15}生命/],
  ['sp', /技力|\bSP\b/i],
  ['status.stun', /晕眩/],
  ['status.slow', /停顿|减速/],
  ['status.bind', /束缚/],
  ['status.cold', /寒冷/],
  ['status.freeze', /冻结/],
  ['status.sleep', /睡眠/],
  ['status.fear', /恐惧/],
  ['status.palsy', /麻痹/],
  ['status.silence', /沉默|特殊能力失效/],
  ['control.displacement', /失衡|浮空|击退|拖拽|推拉/],
  ['attack.scale', /攻击力(?:提升|提高|上升|降低|下降)?至/],
  ['damage.scale', /伤害(?:提升|提高|增加|降低|减少)?至/],
  ['defense.penetration', /无视[^。；，]{0,18}防御力|防御穿透/],
  ['resistance.penetration', /无视[^。；，]{0,18}(?:法术抗性|法抗)|法术穿透/],
  ['redeploy.modifier', /再部署时间(?:减少|缩短|降低|增加|延长)/],
  ['interval.modifier', /攻击间隔(?:缩短|降低|增加|延长|增大|减少)/],
  ['deployCost.modifier', /(?:获得|消耗|返还|减少|增加|降低)[^。；]{0,10}(?:部署费用|初始部署费用)|部署费用[^。；]{0,10}(?:减少|增加|返还|消耗)/],
  ['attack.modifier', /攻击力[^。；]{0,16}[+＋\-−]\s*\d/],
  ['defense.modifier', /防御力[^。；]{0,16}[+＋\-−]\s*\d/],
  ['resistance.modifier', /法术抗性[^。；]{0,16}[+＋\-−]\s*\d/],
  ['hp.modifier', /生命上限[^。；]{0,16}[+＋\-−]\s*\d/],
  ['aspd.modifier', /攻击速度[^。；]{0,16}[+＋\-−]\s*\d/],
];

const STAT_MAP = {
  攻击力: 'attack',
  防御力: 'defense',
  法术抗性: 'resistance',
  生命上限: 'maxHp',
  生命值: 'hp',
  攻击速度: 'attackSpeed',
  攻击间隔: 'interval',
  部署费用: 'deployCost',
  再部署时间: 'redeployTime',
};
const STAT_TAG = {
  attack: 'attack.modifier',
  defense: 'defense.modifier',
  resistance: 'resistance.modifier',
  maxHp: 'hp.modifier',
  hp: 'hp.modifier',
  attackSpeed: 'aspd.modifier',
  interval: 'interval.modifier',
  deployCost: 'deployCost.modifier',
  redeployTime: 'redeploy.modifier',
};

const cleanSpaces = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/** Clean page wikitext without letting mdi icons pollute conditions/effects. */
export function cleanIntrinsic(raw) {
  const withoutIcons = String(raw ?? '').replace(/\{\{mdi\|[^{}]*\}\}/g, ' ');
  return cleanSpaces(cleanInline(withoutIcons));
}

/** Remove blue rank-diff annotations like 攻击力+8%（+2%） from extraction input. */
export function stripInlineDiffs(text) {
  return String(text ?? '').replace(/([%点秒\d])\s*[（(]\s*[+＋]\s*\d+(?:\.\d+)?\s*(?:%|点|秒)?\s*[）)]/g, '$1');
}

function signedNumber(sign, digits) {
  const signValue = sign === '-' || sign === '−' ? -1 : 1;
  return signValue * Number(digits);
}

/** Candidate numeric signals. These are not engine effects until reviewed. */
export function extractSignals(text) {
  const source = stripInlineDiffs(cleanSpaces(text));
  const signals = [];
  const seen = new Set();
  const add = (kind, fields, snippet) => {
    const key = [kind, fields.stat ?? '', fields.value ?? '', fields.unit ?? ''].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    signals.push({ kind, ...fields, snippet: cleanSpaces(snippet).slice(0, 100) });
  };

  for (const match of source.matchAll(/(攻击力|防御力|法术抗性|生命上限|生命值|攻击速度|攻击间隔|部署费用|再部署时间)\s*([+＋\-−])\s*(\d+(?:\.\d+)?)\s*(%|点|秒)?/g)) {
    const stat = STAT_MAP[match[1]];
    const unit = match[4] === '%' ? 'percent' : match[4] === '秒' ? 'seconds' : 'flat';
    add('statModifier', { stat, value: signedNumber(match[2], match[3]), unit }, match[0]);
  }
  for (const match of source.matchAll(/攻击间隔[^()（）]{0,24}[（(]\s*([+＋\-−]?\d+(?:\.\d+)?)\s*(%)?\s*[)）]/g)) {
    add('statModifier', {
      stat: 'interval',
      value: match[1].startsWith('-') || match[1].startsWith('−') ? -Number(match[1].slice(1)) : Number(match[1]),
      unit: match[2] ? 'percent' : 'seconds',
    }, match[0]);
  }
  for (const match of source.matchAll(/攻击力\s*(?:提升|提高|上升|降低|下降)?至\s*(\d+(?:\.\d+)?)\s*%/g)) {
    add('attackScale', { value: Number(match[1]), unit: 'percent' }, match[0]);
  }
  for (const match of source.matchAll(/(?<![+＋\-−\d%])攻击力\s*(\d+(?:\.\d+)?)\s*%(?!\s*的?(?:物理|法术|真实|元素)?伤害)/g)) {
    add('attackScale', { value: Number(match[1]), unit: 'percent' }, match[0]);
  }
  for (const match of source.matchAll(/伤害\s*(?:提升|提高|增加|降低|减少)?至\s*(\d+(?:\.\d+)?)\s*%/g)) {
    add('damageScale', { value: Number(match[1]), unit: 'percent' }, match[0]);
  }
  for (const match of source.matchAll(/相当于[^。；，（）()]{0,20}?攻击力\s*(\d+(?:\.\d+)?)\s*%/g)) {
    add('attackBasedDamage', { value: Number(match[1]), unit: 'percent' }, match[0]);
  }
  for (const match of source.matchAll(/攻击力\s*(\d+(?:\.\d+)?)\s*%\s*的?(?:物理|法术|真实|元素)?伤害/g)) {
    add('attackBasedDamage', { value: Number(match[1]), unit: 'percent' }, match[0]);
  }
  for (const match of source.matchAll(/(\d+(?:\.\d+)?)\s*%\s*攻击力(?:的)?/g)) {
    add('attackBasedDamage', { value: Number(match[1]), unit: 'percent' }, match[0]);
  }
  for (const match of source.matchAll(/无视[^。；，（）()]{0,20}?(\d+(?:\.\d+)?)\s*(点|%)\s*(?:的)?(防御力|法术抗性|法抗)/g)) {
    const stat = match[3] === '防御力' ? 'defense' : 'resistance';
    add('penetration', { stat, value: Number(match[1]), unit: match[2] === '%' ? 'percent' : 'flat' }, match[0]);
  }
  return signals;
}

function signalTags(signals) {
  const tags = new Set();
  for (const signal of signals) {
    if (signal.kind === 'statModifier') {
      if (STAT_TAG[signal.stat]) tags.add(STAT_TAG[signal.stat]);
    } else if (signal.kind === 'attackScale') tags.add('attack.scale');
    else if (signal.kind === 'damageScale') tags.add('damage.scale');
    else if (signal.kind === 'attackBasedDamage') tags.add('damage.attackScale');
    else if (signal.kind === 'penetration') tags.add(signal.stat === 'defense' ? 'defense.penetration' : 'resistance.penetration');
  }
  return tags;
}

/** Classify cleaned or raw PRTS text into candidate mechanic tags + numeric signals. */
export function classifyText(raw) {
  const text = cleanIntrinsic(raw);
  const signals = extractSignals(text);
  const tagSet = signalTags(signals);
  for (const [tag, pattern] of KEYWORD_RULES) {
    if (pattern.test(text)) tagSet.add(tag);
  }
  return { text, tags: orderTags(tagSet), signals };
}

function parseSmallInt(value) {
  const match = String(value ?? '').match(/\d+/);
  return match ? Number(match[0]) : null;
}

/** Parse PRTS talent unlock conditions such as 精英2 Y模组3级 / 精英0 潜能2. */
export function parseCondition(raw) {
  const rawText = String(raw ?? '').trim();
  const text = cleanIntrinsic(rawText);
  if (!text || /^[-—–]+$/.test(text)) return { text: text || '', always: true };
  const result = { text };
  let rest = text;
  const elite = rest.match(/精英\s*([0-9])/);
  if (elite) {
    result.elite = Number(elite[1]);
    rest = rest.replace(elite[0], ' ');
  }
  const moduleCode = rest.match(/([A-Za-z0-9\u0250-\u02AF\u0370-\u03FF-]+)\s*模组\s*(\d+)\s*级/);
  const moduleSpaced = moduleCode ? null : rest.match(/([A-Za-z0-9\u0250-\u02AF\u0370-\u03FF-]+)\s+(\d)\s*级/);
  const moduleMatch = moduleCode ?? moduleSpaced;
  if (moduleMatch) {
    result.moduleType = moduleMatch[1];
    result.moduleStage = Number(moduleMatch[2]);
    rest = rest.replace(moduleMatch[0], ' ');
  } else {
    const genericStage = rest.match(/模组\s*(\d+)\s*级/);
    if (genericStage) {
      result.moduleStage = Number(genericStage[1]);
      rest = rest.replace(genericStage[0], ' ');
    }
  }
  const level = rest.match(/(\d+)\s*级/);
  if (level) {
    result.level = Number(level[1]);
    rest = rest.replace(level[0], ' ');
  }
  const potential = rest.match(/潜能\s*(\d+)/);
  if (potential) {
    result.potentialMin = Number(potential[1]);
    rest = rest.replace(potential[0], ' ');
  }
  const special = rest.replace(/[，,;；/|()（）—–-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (special) result.special = special;
  return result;
}

function parseModuleTalent(raw) {
  const full = cleanIntrinsic(raw);
  const update = full.match(/^天赋【([^】]+)】更新\s*/);
  const added = update ? null : full.match(/^新增天赋【([^】]+)】\s*/);
  const prefix = update ?? added;
  const text = prefix ? full.slice(prefix[0].length).trim() : full;
  const classified = classifyText(text);
  return {
    targetTalent: prefix ? prefix[1].trim() : null,
    change: update ? 'update' : added ? 'add' : 'unspecified',
    text: classified.text,
    tags: classified.tags,
    signals: classified.signals,
  };
}

function triple(raw) {
  const values = String(raw ?? '').split(';').slice(0, 3).map((value) => {
    const number = Number(String(value).trim());
    return Number.isFinite(number) ? number : 0;
  });
  while (values.length < 3) values.push(0);
  return values;
}

function resolvePage(cache, pageName) {
  let title = pageName;
  for (let i = 0; i < 3; i += 1) {
    const next = cache.normalized?.[title] ?? cache.redirects?.[title];
    if (!next || next === title) break;
    title = next;
  }
  return cache.pages?.[title] ?? cache.pages?.[pageName] ?? null;
}

function emptyAnomalies() {
  return {
    missingBaseTrait: [],
    missingTalentLabel: [],
    missingTalentVariants: [],
    missingEnhancedVariants: [],
    missingModuleCard: [],
    moduleFlagMismatches: [],
    moduleStatMismatches: [],
    moduleTalentTargetUnspecified: [],
    moduleTalentStageMissing: [],
  };
}

function extractPotential(operator, talents) {
  return operator.potential.map((step, index) => {
    const rawType = step.type ?? '';
    const base = { step: index + 2, label: step.label, rawType };
    if (!rawType) {
      let talentIndex = null;
      let talentIndexInferred = false;
      if (/^第一天赋/.test(step.label)) talentIndex = 1;
      else if (/^第二天赋/.test(step.label)) talentIndex = 2;
      else if (talents.length === 1) {
        talentIndex = 1;
        talentIndexInferred = true;
      }
      return { ...base, kind: 'talentEnhancement', talentIndex, ...(talentIndexInferred ? { talentIndexInferred: true } : {}) };
    }
    const map = {
      atk: ['attack', 'flat'],
      hp: ['maxHp', 'flat'],
      def: ['defense', 'flat'],
      res: ['resistance', 'flat'],
      interval: ['attackSpeed', 'flat'],
      cost: ['deployCost', 'flat'],
      re_deploy: ['redeployTime', 'seconds'],
    };
    const [stat, unit] = map[rawType] ?? [rawType, 'raw'];
    return { ...base, kind: 'stat', stat, unit, value: step.value };
  });
}

function extractTalents(parsed, operator, anomalies) {
  const blocks = parsed.filter((template) => template.name.startsWith('天赋列表'));
  return blocks.map((block, index) => {
    const params = block.params;
    const order = index + 1;
    const explicitLabel = cleanIntrinsic(params['天赋']);
    const label = explicitLabel || (index === 0 ? '第一天赋' : index === 1 ? '第二天赋' : `天赋${order}`);
    if (!explicitLabel) {
      anomalies.missingTalentLabel.push({ operatorId: operator.id, operator: operator.name, order, inferredLabel: label });
    }
    const variantNumbers = new Set();
    for (const key of Object.keys(params)) {
      const match = key.match(/^(?:第[一二三四五六七八九十]天赋|天赋)(\d+)(?:条件|效果)?$/);
      if (match) variantNumbers.add(Number(match[1]));
    }
    const sortedNumbers = [...variantNumbers].sort((a, b) => a - b);
    if (!sortedNumbers.length) anomalies.missingTalentVariants.push({ operatorId: operator.id, order, label });
    const potentialEnhanceAt = parseSmallInt(params['潜能增强']);
    const note = params['备注'] ? cleanIntrinsic(params['备注']) : null;
    const variants = sortedNumbers.map((variantNumber) => {
      const find = (suffix) => Object.keys(params).find((key) => new RegExp(`^(?:第[一二三四五六七八九十]天赋|天赋)${variantNumber}${suffix}$`).test(key));
      const name = cleanIntrinsic(params[find('')] ?? '') || label;
      const conditionRaw = params[find('条件')] ?? '';
      const descRaw = params[find('效果')] ?? '';
      if (!String(descRaw).trim()) anomalies.missingTalentVariants.push({ operatorId: operator.id, order, variant: variantNumber });
      const classified = classifyText(descRaw);
      const base = {
        index: variantNumber,
        name,
        requirements: parseCondition(conditionRaw),
        text: classified.text,
        tags: classified.tags,
        signals: classified.signals,
        enhanced: null,
      };
      const enhancedRaw = params[`潜能增强_天赋${variantNumber}效果`];
      if (enhancedRaw && String(enhancedRaw).trim()) {
        const enhancedName = cleanIntrinsic(params[`潜能增强_天赋${variantNumber}`]) || name;
        const enhancedConditionRaw = params[`潜能增强_天赋${variantNumber}条件`] ?? conditionRaw;
        const requirements = parseCondition(enhancedConditionRaw);
        const at = potentialEnhanceAt;
        if (at != null) requirements.potentialMin = Math.max(requirements.potentialMin ?? 0, at);
        const enhancedClassified = classifyText(enhancedRaw);
        base.enhanced = {
          name: enhancedName,
          requirements,
          text: enhancedClassified.text,
          tags: enhancedClassified.tags,
          signals: enhancedClassified.signals,
        };
      } else if (potentialEnhanceAt != null) {
        anomalies.missingEnhancedVariants.push({
          operatorId: operator.id, operator: operator.name, talentOrder: order, label,
          variant: variantNumber, condition: cleanIntrinsic(conditionRaw),
        });
        base.enhancementMissing = true;
      }
      return base;
    });
    return {
      id: `${operator.id}:talent:${order}`,
      order,
      label,
      potentialEnhanceAt,
      note,
      variants,
    };
  });
}

function buildPageModuleMap(parsed) {
  const map = new Map();
  for (const template of parsed) {
    if (template.name !== '模组' || template.params['基础证章'] === 'yes') continue;
    const name = cleanIntrinsic(template.params['名称']);
    const type = cleanIntrinsic(template.params['类型'] ?? '');
    map.set(`${name}|${type}`, template.params);
  }
  return map;
}

function extractModules(operator, parsed, cargoModules, anomalies) {
  const pageModules = buildPageModuleMap(parsed);
  const cargoByKey = new Map();
  for (const row of cargoModules) {
    if (row.page !== operator.page) continue;
    cargoByKey.set(`${cleanIntrinsic(row.name)}|${cleanIntrinsic(row.type ?? '')}`, row);
  }
  return operator.modules.map((module) => {
    const key = `${module.name}|${module.type}`;
    let pageParams = pageModules.get(key);
    if (!pageParams) {
      const candidates = [...pageModules].filter(([nameKey]) => nameKey.split('|')[0] === module.name);
      if (candidates.length === 1) pageParams = candidates[0][1];
    }
    const cargo = cargoByKey.get(key);
    if (!pageParams || !cargo) {
      anomalies.missingModuleCard.push({
        operatorId: operator.id, moduleId: module.id, name: module.name, type: module.type,
        missingPageCard: !pageParams, missingCargo: !cargo,
      });
    }
    const hp = triple(cargo?.hp);
    const atk = triple(cargo?.atk);
    const def = triple(cargo?.def);
    const res = triple(cargo?.res);
    const aspd = triple(cargo?.atkspd);
    const redeploy = triple(cargo?.time);
    const cost = triple(cargo?.cost);
    const block = triple(cargo?.block);
    const stages = [0, 1, 2].map((i) => ({
      stage: i + 1,
      hp: hp[i], atk: atk[i], def: def[i], res: res[i], aspd: aspd[i],
      redeployTime: redeploy[i], deployCost: cost[i], block: block[i],
    }));
    for (let i = 0; i < 3; i += 1) {
      const current = module.stages[i];
      const built = stages[i];
      if (!current || current.hp !== built.hp || current.atk !== built.atk || current.def !== built.def ||
          current.res !== built.res || current.aspd !== built.aspd) {
        anomalies.moduleStatMismatches.push({ operatorId: operator.id, module: module.name, stage: i + 1 });
      }
    }
    const pageAddition = pageParams ? pageParams['特性追加'] === 'yes' : null;
    const cargoAddition = String(cargo?.traitadd ?? '') === 'yes';
    if (pageParams && pageAddition !== cargoAddition) {
      anomalies.moduleFlagMismatches.push({ operatorId: operator.id, module: module.name, pageAddition, cargoAddition });
    }
    const traitClassified = classifyText(pageParams?.['特性'] ?? '');
    const trait = {
      mode: cargoAddition ? 'append' : 'update',
      text: traitClassified.text,
      tags: traitClassified.tags,
      signals: traitClassified.signals,
    };
    const talents = [];
    for (const stage of [2, 3]) {
      const baseRaw = pageParams?.[`天赋${stage}`];
      if (!baseRaw) {
        anomalies.moduleTalentStageMissing.push({ operatorId: operator.id, module: module.name, stage });
        continue;
      }
      const base = parseModuleTalent(baseRaw);
      if (!base.targetTalent && base.change === 'unspecified') {
        anomalies.moduleTalentTargetUnspecified.push({ operatorId: operator.id, operator: operator.name, module: module.name, stage, field: `天赋${stage}` });
      }
      const potentialRaw = pageParams[`潜能天赋${stage}`];
      let potential = null;
      if (potentialRaw) {
        potential = parseModuleTalent(potentialRaw);
        if (!potential.targetTalent && potential.change === 'unspecified') {
          anomalies.moduleTalentTargetUnspecified.push({ operatorId: operator.id, operator: operator.name, module: module.name, stage, field: `潜能天赋${stage}` });
        }
      }
      talents.push({
        stage,
        targetTalent: base.targetTalent,
        change: base.change,
        text: base.text,
        tags: base.tags,
        signals: base.signals,
        potential,
      });
    }
    return {
      id: `${operator.id}:module:${module.id}`,
      moduleId: module.id,
      name: module.name,
      type: module.type,
      unlockLevel: cargo?.lv == null ? null : parseSmallInt(cargo.lv),
      unlockCondition: cargo?.cond ? cleanIntrinsic(cargo.cond) : null,
      stages,
      trait,
      talents,
    };
  });
}

function extractSkills(operator) {
  return operator.skills.filter((skill) => skill.id !== 'normal').map((skill) => {
    const tagSet = new Set();
    let hints = [];
    let signals = [];
    let primaryOnly = false;
    const levels = skill.levels.map((level, index) => {
      const extracted = extractSkillFields(operator, skill, level);
      const classified = classifyText(level.desc);
      for (const tag of classified.tags) tagSet.add(tag);
      if (index === skill.levels.length - 1) {
        hints = extracted.hints ?? [];
        signals = classified.signals;
      }
      if (extracted.primaryOnly) primaryOnly = true;
      return {
        level: level.level,
        fields: Object.fromEntries(Object.entries(extracted.fields).filter(([key, value]) => value !== EMPTY_SKILL_FIELDS[key])),
      };
    });
    return {
      id: skill.id,
      name: skill.name,
      spType: skill.spType,
      trigger: skill.trigger,
      unlock: skill.unlock,
      tags: orderTags(tagSet),
      signals,
      hints,
      primaryOnly,
      levels,
    };
  });
}

/** Build structured intrinsic data from the PRTS dataset and page cache. */
export function buildIntrinsics(operators, cargoModules, pageCache, evidence = null) {
  const anomalies = emptyAnomalies();
  const result = operators.map((operator) => {
    const page = resolvePage(pageCache, operator.page);
    const parsed = page?.wikitext ? parsePageTemplates(page.wikitext).map((item) => item.parsed) : [];
    const info = parsed.find((template) => template.name === 'CharinfoV2' || template.name === '干员信息');
    const baseTraitRaw = info?.params['特性'] ?? '';
    if (!String(baseTraitRaw).trim()) {
      anomalies.missingBaseTrait.push({ operatorId: operator.id, operator: operator.name });
    }
    const baseTrait = classifyText(baseTraitRaw);
    const talents = extractTalents(parsed, operator, anomalies);
    const modules = extractModules(operator, parsed, cargoModules, anomalies);
    const skills = extractSkills(operator);
    return {
      id: operator.id,
      page: operator.page,
      name: operator.name,
      profession: operator.profession,
      subProfession: operator.subProfession,
      source: operator.source,
      trait: {
        text: baseTrait.text,
        tags: baseTrait.tags,
        signals: baseTrait.signals,
      },
      potential: extractPotential(operator, talents),
      talents,
      modules,
      skills,
    };
  });
  if (evidence) applyIntrinsicEvidence(result, anomalies, evidence);
  const stats = computeIntrinsicStats(result);
  return { operators: result, stats, anomalies };
}

const CORRECTION_BASIS = '项目校正假设';
const correctionId = (...parts) => parts.join('|');

function requireProjectCorrection(item, expectedId, context) {
  if (item?.basis !== CORRECTION_BASIS) {
    throw new Error(`校正项缺少项目校正假设标记：${context}`);
  }
  if (item?.correctionId !== expectedId) {
    throw new Error(`校正项与目标身份不一致：${context}`);
  }
  return { correctionId: item.correctionId, basis: item.basis };
}

/**
 * 结构化提取缺少数个字段时，应用项目维护的校正假设。
 * 只补空值或与现有值一致；冲突直接失败，不能静默覆盖。
 */
export function applyIntrinsicEvidence(operators, anomalies, evidence) {
  if (evidence?.schema !== 'sh-ark-damage.intrinsic-evidence/v1') {
    throw new Error('固有能力校正项 schema 无效');
  }
  const byId = new Map(operators.map((operator) => [operator.id, operator]));
  const requireOperator = (id) => {
    const operator = byId.get(id);
    if (!operator) throw new Error(`校正项引用了不存在的干员：${id}`);
    return operator;
  };

  for (const patch of evidence.moduleTalentTargets ?? []) {
    const operator = requireOperator(patch.operatorId);
    const module = operator.modules.find((item) => item.type === patch.moduleType);
    if (!module) throw new Error(`校正项引用了不存在的模组：${patch.operatorId} ${patch.moduleType}`);
    const row = module.talents.find((item) => item.stage === patch.stage);
    if (!row) throw new Error(`校正项引用了不存在的模组阶段：${operator.name} ${patch.moduleType} Lv.${patch.stage}`);
    const names = new Set(operator.talents.flatMap((talent) => talent.variants.map((variant) => variant.name)));
    if (!names.has(patch.targetTalent)) {
      throw new Error(`校正项目标天赋不存在：${operator.name} ${patch.targetTalent}`);
    }
    const correction = requireProjectCorrection(
      patch,
      correctionId('module-talent-target', patch.operatorId, patch.moduleType, patch.stage, patch.targetTalent),
      `${operator.name} ${patch.moduleType} Lv.${patch.stage}`,
    );
    if (row.targetTalent && row.targetTalent !== patch.targetTalent) {
      throw new Error(`校正项目标天赋与现有数据冲突：${operator.name} ${patch.moduleType} Lv.${patch.stage}`);
    }
    if (!['unspecified', 'update'].includes(row.change)) {
      throw new Error(`校正项不能改写新增天赋：${operator.name} ${patch.moduleType} Lv.${patch.stage}`);
    }
    row.targetTalent = patch.targetTalent;
    row.change = 'update';
    delete row.targetTalentEvidence;
    row.targetTalentCorrection = correction;
    if (Array.isArray(anomalies?.moduleTalentTargetUnspecified)) {
      anomalies.moduleTalentTargetUnspecified = anomalies.moduleTalentTargetUnspecified.filter((item) =>
        !(item.operatorId === operator.id && item.module === module.name && item.stage === patch.stage));
    }
  }

  for (const patch of evidence.enhancedTalentVariants ?? []) {
    const operator = requireOperator(patch.operatorId);
    const talent = operator.talents.find((item) => item.order === patch.talentOrder);
    if (!talent) throw new Error(`校正项引用了不存在的天赋块：${operator.name} #${patch.talentOrder}`);
    const variant = talent.variants.find((item) => item.index === patch.variant);
    if (!variant) throw new Error(`校正项引用了不存在的天赋版本：${operator.name} ${talent.id} #${patch.variant}`);
    const correction = requireProjectCorrection(
      patch,
      correctionId('enhanced-talent-variant', patch.operatorId, patch.talentOrder, patch.variant, patch.moduleType, patch.stage, patch.name),
      `${operator.name} ${talent.id} #${patch.variant}`,
    );
    if (talent.potentialEnhanceAt !== patch.potentialMin) {
      throw new Error(`校正项潜能门槛与天赋块不一致：${operator.name} ${talent.id}`);
    }
    const classified = classifyText(patch.text);
    if (variant.enhanced && variant.enhanced.text !== classified.text) {
      throw new Error(`校正项强化文本与现有数据冲突：${operator.name} ${talent.id} #${patch.variant}`);
    }
    const enhanced = {
      name: patch.name ?? variant.name,
      requirements: { ...variant.requirements, potentialMin: patch.potentialMin },
      text: classified.text,
      tags: classified.tags,
      signals: classified.signals,
      evidence: { ...correction, values: patch.values },
    };
    variant.enhanced = enhanced;
    delete variant.enhancementMissing;
    if (Array.isArray(anomalies?.missingEnhancedVariants)) {
      anomalies.missingEnhancedVariants = anomalies.missingEnhancedVariants.filter((item) =>
        !(item.operatorId === operator.id && item.talentOrder === patch.talentOrder && item.variant === patch.variant));
    }

    const module = operator.modules.find((item) => item.type === patch.moduleType);
    const moduleRow = module?.talents.find((item) => item.stage === patch.stage);
    if (!moduleRow) throw new Error(`校正项引用了不存在的模组阶段：${operator.name} ${patch.moduleType} Lv.${patch.stage}`);
    if (moduleRow.targetTalent && patch.name && moduleRow.targetTalent !== patch.name) {
      throw new Error(`校正项目标天赋与模组目标不一致：${operator.name} ${patch.moduleType} Lv.${patch.stage}`);
    }
    if (moduleRow.potential && moduleRow.potential.text !== classified.text) {
      throw new Error(`校正项模组潜能文本与现有数据冲突：${operator.name} ${patch.moduleType} Lv.${patch.stage}`);
    }
    moduleRow.potential = {
      targetTalent: moduleRow.targetTalent ?? patch.name ?? variant.name,
      change: moduleRow.change === 'unspecified' ? 'update' : moduleRow.change,
      text: classified.text,
      tags: classified.tags,
      signals: classified.signals,
      evidence: { ...correction, values: patch.values },
    };
  }

  for (const patch of evidence.labelInferences ?? []) {
    const operator = requireOperator(patch.operatorId);
    const talent = operator.talents.find((item) => item.order === patch.talentOrder);
    if (!talent) throw new Error(`标签校正项引用了不存在的天赋块：${operator.name} #${patch.talentOrder}`);
    const correction = requireProjectCorrection(
      patch,
      correctionId('label-inference', patch.operatorId, patch.talentOrder, patch.label),
      `${operator.name} #${patch.talentOrder}`,
    );
    if (talent.label !== patch.label) throw new Error(`标签校正项与目标标签不一致：${operator.name} #${patch.talentOrder}`);
    delete talent.labelSource;
    delete talent.labelEvidence;
    talent.labelCorrection = { ...correction, reason: patch.reason };
  }
  return operators;
}

/** Counts and candidate-mechanic distribution over all extracted descriptions. */
export function computeIntrinsicStats(intrinsics) {
  const stats = {
    operators: intrinsics.length,
    baseTraits: 0,
    potentialSteps: 0,
    potentialTalentEnhancements: 0,
    unresolvedTalentEnhancements: 0,
    potentialOnlyOperators: 0,
    operatorsWithoutPotential: 0,
    talentGroups: 0,
    talentVariants: 0,
    enhancedVariants: 0,
    missingEnhancedVariants: 0,
    modules: 0,
    moduleStages: 0,
    moduleTraitAppend: 0,
    moduleTraitUpdate: 0,
    moduleTalentBase: 0,
    moduleTalentPotential: 0,
    skills: 0,
    skillLevels: 0,
    skillPrimaryOnly: 0,
    skillWithHints: 0,
    units: 0,
    untaggedUnits: 0,
    unitsWithSignals: 0,
    tags: {},
    signals: {},
    untaggedExamples: [],
    groupCounts: {},
  };
  const tagUnits = new Map();
  const tagOperators = new Map();
  const addUnit = (operator, kind, tags, signals, label) => {
    stats.units += 1;
    if (!tags.length) {
      stats.untaggedUnits += 1;
      if (stats.untaggedExamples.length < 40) stats.untaggedExamples.push(`${operator.name} · ${label}`);
    }
    if (signals?.length) stats.unitsWithSignals += 1;
    for (const tag of tags) {
      tagUnits.set(tag, (tagUnits.get(tag) ?? 0) + 1);
      if (!tagOperators.has(tag)) tagOperators.set(tag, new Set());
      tagOperators.get(tag).add(operator.id);
    }
    for (const signal of signals ?? []) {
      const key = signal.kind === 'statModifier' ? `statModifier.${signal.stat}` : signal.kind;
      stats.signals[key] = (stats.signals[key] ?? 0) + 1;
    }
  };
  for (const operator of intrinsics) {
    stats.baseTraits += 1;
    addUnit(operator, '特性', operator.trait.tags, operator.trait.signals, '特性');
    stats.potentialSteps += operator.potential.length;
    if (!operator.potential.length) stats.operatorsWithoutPotential += 1;
    if (operator.potential.length && operator.potential.every((step) => step.kind === 'talentEnhancement')) stats.potentialOnlyOperators += 1;
    for (const step of operator.potential) {
      if (step.kind === 'talentEnhancement') {
        stats.potentialTalentEnhancements += 1;
        if (step.talentIndex == null) stats.unresolvedTalentEnhancements += 1;
      }
    }
    for (const talent of operator.talents) {
      stats.talentGroups += 1;
      for (const variant of talent.variants) {
        stats.talentVariants += 1;
        addUnit(operator, '天赋', variant.tags, variant.signals, `${talent.label} · ${variant.name}`);
        if (variant.enhanced) {
          stats.enhancedVariants += 1;
          addUnit(operator, '潜能强化天赋', variant.enhanced.tags, variant.enhanced.signals, `${talent.label} · 潜能强化 · ${variant.name}`);
        }
        if (variant.enhancementMissing) stats.missingEnhancedVariants += 1;
      }
    }
    for (const module of operator.modules) {
      stats.modules += 1;
      stats.moduleStages += module.stages.length;
      if (module.trait.mode === 'append') stats.moduleTraitAppend += 1;
      else stats.moduleTraitUpdate += 1;
      addUnit(operator, '模组特性', module.trait.tags, module.trait.signals, `模组 ${module.name} · 特性`);
      for (const talent of module.talents) {
        stats.moduleTalentBase += 1;
        addUnit(operator, '模组天赋', talent.tags, talent.signals, `模组 ${module.name} · Lv.${talent.stage} · 天赋`);
        if (talent.potential) {
          stats.moduleTalentPotential += 1;
          addUnit(operator, '模组潜能天赋', talent.potential.tags, talent.potential.signals, `模组 ${module.name} · Lv.${talent.stage} · 潜能天赋`);
        }
      }
    }
    for (const skill of operator.skills) {
      stats.skills += 1;
      stats.skillLevels += skill.levels.length;
      if (skill.primaryOnly) stats.skillPrimaryOnly += 1;
      if (skill.hints?.length) stats.skillWithHints += 1;
      addUnit(operator, '技能', skill.tags, skill.signals, `技能 ${skill.name}`);
    }
  }
  for (const tag of MECHANIC_TAGS) {
    stats.tags[tag.id] = { units: tagUnits.get(tag.id) ?? 0, operators: tagOperators.get(tag.id)?.size ?? 0 };
  }
  for (const tag of MECHANIC_TAGS) {
    stats.groupCounts[tag.group] = (stats.groupCounts[tag.group] ?? 0) + (tagUnits.get(tag.id) ?? 0);
  }
  return stats;
}
