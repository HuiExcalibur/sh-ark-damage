#!/usr/bin/env node
/**
 * 从 src/runtime/data/formulas.js 与 src/runtime/engine/effect-schema.js 生成文档数据文件。
 *   node src/tools/build-docs.mjs           写入 docs/formulas.md 与 docs/effect-schema.md
 *   node src/tools/build-docs.mjs --check   只检查文档是否与源码同步（不写文件）
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORMULAS, FORMULA_CATEGORIES, STATUS_META, formulaStats } from '../runtime/data/formulas.js';
import { EFFECT_SCHEMA, DAMAGE_INCREASE_GROUPS } from '../runtime/engine/effect-schema.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const stamp = '2026-12-22';
const stats = formulaStats();

function buildFormulasMarkdown() {
  const lines = [];
  lines.push('# 明日方舟伤害公式清单');
  lines.push('');
  lines.push('> 本文件由 `npm run docs` 从 `src/runtime/data/formulas.js` 自动生成，请勿手改。');
  lines.push(`> 快照日期：${stamp}。网页「公式手册」页面与这里共用同一份数据。`);
  lines.push('');
  lines.push('## 覆盖概览');
  lines.push('');
  lines.push('| 状态 | 条数 | 说明 |');
  lines.push('| --- | ---: | --- |');
  lines.push(`| 已接入引擎 | ${stats.implemented} | 引擎按所列公式结算，可在计算台逐步复现 |`);
  lines.push(`| ${STATUS_META.documented.label} | ${stats.documented} | 公式与出处已核对，供机制说明与查阅 |`);
  lines.push(`| ${STATUS_META.extension.label} | ${stats.extension} | 工具扩展层的规则约定 |`);
  lines.push(`| **合计** | **${stats.total}** | |`);
  lines.push('');
  lines.push('## 范围与口径');
  lines.push('');
  lines.push('- 本清单统计与**伤害计算**相关的通用公式：属性四则运算、伤害类型、乘区、时间轴、技能循环、元素与损伤、卫戍协议与扩展层。');
  lines.push('- 来源优先级：PRTS《游戏数据基础》《数值范围》（2026-12-17 访问） > NGA 实测/推导帖 > 开源实现（stronghold-dps，MIT）。');
  lines.push('- 卫戍协议的规则与数值按游戏当前版本资料与公开社区资料整理，具体条目见下方来源标注。');
  lines.push('- 「已接入引擎」表示该公式参与引擎结算；每个技能的具体适用范围、假设与边界显示在结果提示、阶段明细与导出数据中。');
  lines.push('- 每段独立扣抗和保底，概率追加贡献 = 单段最终伤害 × 触发次数 × 每次段数 × 概率。概率替换主击则先分别结算再加权。');
  lines.push('- 有效防御 = max(0, (减防后防御 − 共享固定穿防 − 本段固定穿防) × (1 − 有效百分比穿防))。圣约送葬人 REA-X 二、三级额外一击分别无视 150、300 防御，不继承一技能主击的 400 穿防。');
  lines.push('- 数据与游戏内文本的相关权利归鹰角网络 / PRTS 等原权利人；本项目为非官方、非商业的玩家工具。');
  lines.push('');
  lines.push('## 状态约定');
  lines.push('');
  for (const [key, meta] of Object.entries(STATUS_META)) {
    lines.push(`- **${meta.label}**（\`${key}\`）`);
  }
  lines.push('');

  for (const category of FORMULA_CATEGORIES) {
    const items = FORMULAS.filter((item) => item.category === category);
    if (items.length === 0) continue;
    lines.push(`## ${category}（${items.length}）`);
    lines.push('');
    for (const item of items) {
      lines.push(`### \`${item.id}\` · ${item.title}`);
      lines.push('');
      lines.push(`**状态：** ${STATUS_META[item.status]?.label ?? item.status}`);
      lines.push('');
      lines.push('**公式**');
      lines.push('');
      lines.push('```text');
      lines.push(item.formula);
      lines.push('```');
      lines.push('');
      lines.push(`**说明：** ${item.summary}`);
      lines.push('');
      if (item.notes?.length) {
        lines.push('**备注**');
        lines.push('');
        for (const note of item.notes) lines.push(`- ${note}`);
        lines.push('');
      }
      if (item.sources?.length) {
        const sourceText = item.sources
          .map((source) => (source.url ? `[${source.label}](${source.url})` : source.label))
          .join(' · ');
        lines.push(`**来源：** ${sourceText}`);
        lines.push('');
      }
      if (item.engine) {
        lines.push(`**引擎位置：** \`${item.engine}\``);
        lines.push('');
      }
    }
  }
  lines.push('---');
  lines.push('');
  lines.push('同一份数据的在线入口：仓库根目录的 `index.html` →「公式手册」。');
  lines.push('');
  return lines.join('\n');
}

function buildSchemaMarkdown() {
  const lines = [];
  lines.push('# 效果 JSON 字段参考（自动生成）');
  lines.push('');
  lines.push('> 本文件由 `npm run docs` 从 `src/runtime/engine/effect-schema.js` 自动生成，请勿手改。');
  lines.push('');
  lines.push('一条效果（Effect）的通用字段：');
  lines.push('');
  lines.push('```json');
  lines.push('{');
  lines.push('  "type": "attack",');
  lines.push('  "mode": "directPct",');
  lines.push('  "value": 0.5,');
  lines.push('  "source": "华法琳 · 不稳定血浆",');
  lines.push('  "id": "可选，供 UI 追踪"');
  lines.push('}');
  lines.push('```');
  lines.push('');
  lines.push('- `type`：效果类型（增益类型）。');
  lines.push('- `mode`：结算方式（增益方式）。');
  lines.push('- `value`：数值（增益数值）。**百分比/比例用小数，倍率用因子，攻速用点，间隔用秒**；除非该 mode 的说明另有注明。');
  lines.push('- `source`：人类可读的来源标签，展示在对应阶段。内部附伤的局部穿防必须注明来源，外部输入不得注入。');
  lines.push('- `fragile` 额外需要 `effectKey`（效果名，同名取最高）与 `scope`（`all` / `physical` / `arts` / `true` / `elemental`）。');
  lines.push('- `damageIncrease` 可带 `groupKey`；缺省为 `common`，`independent` 表示每条各自成组。');
  lines.push('');
  lines.push('## type × mode 总表');
  lines.push('');
  lines.push('| type | mode | 说明 | 单位 / 示例 |');
  lines.push('| --- | --- | --- | --- |');
  for (const [type, def] of Object.entries(EFFECT_SCHEMA)) {
    for (const [mode, modeDef] of Object.entries(def.modes)) {
      lines.push(`| \`${type}\` | \`${mode}\` | ${def.label} · ${modeDef.label}：${modeDef.note ?? ''} | ${modeDef.unitText ?? modeDef.unit ?? ''} |`);
    }
  }
  lines.push('');
  lines.push('## 使用说明');
  lines.push('');
  lines.push('- 同名加法的规则按效果分别定义：`damageIncrease` 仅在同一 `groupKey` 内相加、不同组相乘；`damageReduction` 每个效果是独立来源，逐项相乘。');
  lines.push('- `attackScale` 逐次相乘并在每步合并后下限 0；`damageScale` 是独立倍率乘积。不要把属性最终乘算的 `f + 1` 负因子规则套到这些伤害节点上。');
  lines.push('- 具体聚合规则见 `src/runtime/engine/calculator.js` 与 `docs/architecture.md`。');
  lines.push('- 需要支持新效果时：先在 `effect-schema.js` 添加 type/mode 与说明，再在 `calculator.js` 的对应阶段消费它，并补一条单元测试。');
  lines.push('');
  lines.push('### 增伤来源组预设（工具约定）');
  lines.push('');
  for (const group of DAMAGE_INCREASE_GROUPS) lines.push(`- \`${group.key}\` · ${group.label}：${group.hint}`);
  lines.push('');
  return lines.join('\n');
}

const targets = [
  { file: 'docs/formulas.md', content: buildFormulasMarkdown() },
  { file: 'docs/effect-schema.md', content: buildSchemaMarkdown() },
];
const check = process.argv.includes('--check');
let stale = 0;
for (const target of targets) {
  const absolute = path.join(ROOT, target.file);
  await mkdir(path.dirname(absolute), { recursive: true });
  if (check) {
    let existing = '';
    try { existing = await readFile(absolute, 'utf8'); } catch { existing = ''; }
    if (existing !== target.content) {
      stale += 1;
      console.error(`STALE ${target.file}`);
    }
  } else {
    await writeFile(absolute, target.content, 'utf8');
    console.log(`wrote ${target.file} (${target.content.length} chars)`);
  }
}
if (check) {
  if (stale) process.exitCode = 1;
  else console.log('docs are in sync');
}
