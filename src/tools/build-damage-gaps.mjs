import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { ok } from 'node:assert/strict';
import { PRTS_INTRINSICS } from './source/prts-intrinsics.js';
import { writeReport } from './write-report.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = async path => JSON.parse(await readFile(new URL(path, ROOT), 'utf8'));
const excludedTalents = new Set((await read('src/tools/sixstar-scope.json')).rows
  .filter(row => ['outOfScope', 'notDamage'].includes(row.scope)).map(row => row.id));

const OFFENSIVE = /攻击力|攻击速度|攻击间隔|伤害(?:提升|提高|增加|倍率|结算|数值)|造成(?:的)?伤害|无视[^。；，]{0,18}(?:防御力|法术抗性|法抗)|暴击|连击|连续攻击|追加一次攻击|多段|攻击次数|攻击变为|额外(?:造成|攻击)|攻击目标数|同时攻击|伤害至少|最低(?:造成)?[^。；]{0,10}攻击力/;
const ENEMY_DAMAGE = /造成[^。；]{0,50}伤害|额外造成|受到[^。；]{0,30}伤害[^。；]{0,10}(?:提升|提高|增加|上升)|脆弱|防御力[^。；]{0,10}(?:下降|降低|减少)|法术抗性[^。；]{0,10}(?:下降|降低|减少)|法抗[^。；]{0,10}(?:下降|降低|减少)|无视[^。；]{0,18}(?:防御力|法术抗性|法抗)|灼燃损伤爆发开始|元素爆发|持续[^。；]{0,20}伤害|每秒[^。；]{0,20}伤害/;
const SUPPORT_DAMAGE = /攻击力[+＋]|攻击速度[+＋]|造成的?[^。；]{0,12}伤害(?:提升|提高|增加)|伤害(?:提升|提高|增加)|无视[^。；]{0,18}(?:防御力|法术抗性|法抗)|造成[^。；]{0,40}伤害/;
const DIRECT_DAMAGE = /造成[^。；]{0,40}伤害|额外造成[^。；]{0,40}伤害/;
const INCOMING_REDUCTION = /造成(?:的)?伤害(?:降低|减少)|受到的[^。；]{0,16}伤害(?:降低|减少)|伤害(?:降低|减少)[^。；]{0,8}$/;
const MODULE_DAMAGE = /伤害|攻击力|攻击速度|攻速|攻击间隔|暴击|穿透|无视|脆弱|元素|灼燃|凋亡|神经|侵蚀|法抗|防御力|攻击目标|连击|多段/;
const MODULE_SP_ONLY = /^.*(?:技力|费用|再部署|治疗|护盾|闪避|阻挡数|移动速度|眩晕|停顿|束缚)/;

const KIND_LABELS = {
  stat: '属性', scale: '倍率', penetration: '穿透', debuff: '减益', extra: '附加/独立效果',
  behavior: '攻击行为', resource: '战斗资源', other: '其他',
};

/** Operators with at least one damage-producing trait or non-zero combat skill. */
export function damageCapableIds(intrinsics, skillCoverage) {
  const damagingSkills = new Set(skillCoverage.rows
    .filter(row => row.status !== 'zero')
    .map(row => row.id.split(':')[0]));
  return new Set(intrinsics.filter(operator =>
    operator.trait.tags.some(tag => tag.startsWith('damage.'))
    || /造成[^。；]{0,30}伤害|攻击造成/.test(operator.trait.text)
    || damagingSkills.has(operator.id)).map(operator => operator.id));
}

function effectRelevant(effect, canDealDamage) {
  const text = effect.summary;
  if (/^(?:随机)?(?:治疗|恢复)/.test(text)
    && !DIRECT_DAMAGE.test(text.replace(/相当于造成伤害/g, ''))) return false;
  const direct = DIRECT_DAMAGE.test(text);
  const usable = canDealDamage || direct;
  if (effect.target === 'self') {
    return usable && OFFENSIVE.test(text) && !INCOMING_REDUCTION.test(text);
  }
  if (effect.target === 'enemy') return usable && ENEMY_DAMAGE.test(text);
  if (effect.target === 'ally' || effect.target === 'summon') return usable && SUPPORT_DAMAGE.test(text);
  return direct;
}

/** Classify an unmodeled talent as own/direct damage, support damage, or irrelevant. */
export function classifyTalentGap(row, operators) {
  if (excludedTalents.has(row.id)) return null;
  const canDealDamage = operators.has(row.id.split(':')[0]);
  const relevant = row.effects.filter(effect => effectRelevant(effect, canDealDamage));
  if (!relevant.length) return null;
  return relevant.some(effect => effect.target === 'self' || effect.target === 'enemy') ? 'own' : 'support';
}

export function buildDamageGaps({ talentCoverage, talentInventory, skillCoverage, mechanicCoverage, moduleReviews }) {
  const operators = damageCapableIds(PRTS_INTRINSICS, skillCoverage);
  const inventory = new Map(talentInventory.rows.map(row => [row.id, row]));
  const unmodeledTalents = talentCoverage.rows.filter(row => row.status === 'unmodeled');
  const talents = { own: [], support: [], excluded: 0 };
  for (const gap of unmodeledTalents) {
    const row = inventory.get(gap.id);
    ok(row, `天赋缺口缺少语义盘点：${gap.id}`);
    const scope = classifyTalentGap(row, operators);
    if (!scope) {
      talents.excluded += 1;
      continue;
    }
    const effect = row.effects.find(item => effectRelevant(item, operators.has(row.id.split(':')[0])));
    talents[scope].push({
      id: row.id, operator: row.operator, name: row.name, kind: effect.kind,
      category: KIND_LABELS[effect.kind] ?? effect.kind, text: row.original,
    });
  }
  const skills = {
    total: skillCoverage.rows.length,
    excludedZero: skillCoverage.rows.filter(row => row.status === 'zero').length,
    damageRelevant: skillCoverage.rows.filter(row => row.status !== 'zero').length,
    withGaps: skillCoverage.rows.filter(row => row.status !== 'zero' && row.missing?.length).length,
    input: skillCoverage.rows.filter(row => row.status === 'input').map(row => ({
      id: row.id, operator: row.operator, name: row.name, reason: row.reason,
    })),
  };
  const modules = { relevant: [], excluded: 0 };
  for (const row of mechanicCoverage.filter(row => row.status === 'unmodeled')) {
    const review = moduleReviews.moduleTypes[row.key];
    const why = review?.summary ?? '';
    if (review && ['conditional_calculation', 'special_review', 'direct_calculation'].includes(review.classification)
      && MODULE_DAMAGE.test(why) && !MODULE_SP_ONLY.test(why)) {
      modules.relevant.push({ key: row.key, count: row.count, classification: review.classification, summary: why });
    } else {
      modules.excluded += row.count;
    }
  }
  return {
    schemaVersion: 1,
    policy: '六星天赋优先排除范围表已确认的非伤害与范围外项；其余为文本筛选候选，不代表本体缺口数。',
    talents: {
      total: talentCoverage.total.blocks,
      modeled: talentCoverage.total.modeled + talentCoverage.total.input,
      remaining: unmodeledTalents.length,
      relevant: talents.own.length + talents.support.length,
      excluded: talents.excluded,
      own: talents.own,
      support: talents.support,
    },
    skills,
    modules: {
      total: mechanicCoverage.reduce((sum, row) => sum + row.count, 0),
      covered: mechanicCoverage.filter(row => row.status !== 'unmodeled').reduce((sum, row) => sum + row.count, 0),
      remaining: mechanicCoverage.filter(row => row.status === 'unmodeled').reduce((sum, row) => sum + row.count, 0),
      relevant: modules.relevant.reduce((sum, row) => sum + row.count, 0),
      excluded: modules.excluded,
      types: modules.relevant,
    },
  };
}

export function renderDamageGaps(data) {
  const lines = [
    '# 伤害计算待补清单', '',
    '由 `npm run data:gaps` 生成。只统计可能改变对敌伤害的项目；纯治疗、护盾、控制、部署、费用、再部署，以及只改善技能周转的条目先排除。', '',
    `口径：${data.policy}`, '',
    '相关不等于已确认可算：仍需核对作用对象、乘区、触发时机与条件；该表只用于排伤害计算优先级，不构成发布或实机依据。', '',
    '## 总览', '',
    `- **天赋**：${data.talents.total} 块，已接入 ${data.talents.modeled}，未接入 ${data.talents.remaining}。其中候选 ${data.talents.relevant}，排除 ${data.talents.excluded}。`,
    `- **技能**：${data.skills.total} 个，已排除零直接伤害 ${data.skills.excludedZero} 个；剩余 ${data.skills.damageRelevant} 个有伤害入口，其中 ${data.skills.withGaps} 个仍带有明确的未计入或待填说明。`,
    `- **模组**：${data.modules.total} 个实例中已覆盖 ${data.modules.covered} 个；未覆盖但可能影响伤害 ${data.modules.relevant} 个（${data.modules.types.length} 类），其余 ${data.modules.excluded} 个不对应伤害。`, '',
    '## 天赋：自身或直接伤害', '',
    `未接入且可能影响自身输出或直接对敌伤害，共 ${data.talents.own.length} 块。`, '',
  ];
  for (const row of data.talents.own) lines.push(`- [${row.operator} · ${row.name}](https://prts.wiki/w/${encodeURIComponent(row.operator)})（${row.category}）：${row.text}`);
  lines.push('', '## 天赋：召唤物或友方伤害增益', '',
    `共 ${data.talents.support.length} 块待核对受益者；只计实际作用于本体的增益。`, '');
  for (const row of data.talents.support) lines.push(`- [${row.operator} · ${row.name}](https://prts.wiki/w/${encodeURIComponent(row.operator)})（${row.category}）：${row.text}`);
  lines.push('', '## 仍需补的模组特性', '',
    `悬而未决且可能影响伤害的模组类型 ${data.modules.types.length} 类 / ${data.modules.relevant} 个实例：`, '');
  for (const row of data.modules.types) lines.push(`- \`${row.key}\`（${row.count} 个实例）：${row.summary}`);
  lines.push('', '## 仍待输入的技能', '', `共 ${data.skills.input.length} 个，完整逐档说明见[技能计算覆盖](skill-coverage.md)。`, '');
  for (const row of data.skills.input) lines.push(`- ${row.operator} · ${row.name}：${row.reason}`);
  return `${lines.join('\n').trimEnd()}\n`;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const data = buildDamageGaps({
    talentCoverage: await read('reports/talent-coverage.json'),
    talentInventory: await read('reports/talent-inventory.json'),
    skillCoverage: await read('reports/skill-coverage.json'),
    mechanicCoverage: await read('reports/mechanic-coverage.json'),
    moduleReviews: await read('src/tools/template-reviews.json'),
  });
  const outputs = {
    'reports/damage-gaps.json': `${JSON.stringify(data, null, 2)}\n`,
    'reports/damage-gaps.md': renderDamageGaps(data),
  };
  for (const [path, text] of Object.entries(outputs)) {
    if (process.argv.includes('--check')) {
      ok((await readFile(new URL(path, ROOT), 'utf8')).replaceAll('\r\n', '\n') === text, `${path} 已过期，请运行 npm run data:gaps`);
    } else {
      await writeReport(new URL(path, ROOT), text, 'utf8');
    }
  }
  console.log(`伤害相关待补：天赋 ${data.talents.relevant}（另有非伤害 ${data.talents.excluded} 排除）；技能 ${data.skills.withGaps} 带明确缺项（零伤 ${data.skills.excludedZero} 排除）；模组 ${data.modules.relevant} 实例（${data.modules.types.length} 类）`);
}
