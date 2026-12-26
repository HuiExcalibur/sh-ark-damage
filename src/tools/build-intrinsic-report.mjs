import { MECHANIC_TAGS } from './parsers/intrinsic-extract.mjs';

const SIGNAL_LABELS = {
  'statModifier.attack': '攻击力数值 / 百分比变化',
  'statModifier.defense': '防御力数值 / 百分比变化',
  'statModifier.resistance': '法术抗性数值 / 百分比变化',
  'statModifier.maxHp': '生命上限数值 / 百分比变化',
  'statModifier.hp': '生命值数值 / 百分比变化',
  'statModifier.attackSpeed': '攻击速度变化',
  'statModifier.interval': '攻击间隔变化',
  'statModifier.deployCost': '部署费用变化',
  'statModifier.redeployTime': '再部署时间变化',
  attackScale: '攻击力提升 / 降低至',
  damageScale: '伤害提升 / 降低至',
  attackBasedDamage: '相当于攻击力 X% / X% 攻击力',
  penetration: '无视 N 点 / N% 防御力或法抗',
};

function formatExamples(list, limit = 15) {
  if (!list.length) return '- 无';
  return list.slice(0, limit).map((item) => `- ${item}`).join('\n');
}

/** Render the generated Markdown report for human review. */
export function renderIntrinsicReport({ snapshot, stats, anomalies, operators }) {
  const counts = stats;
  const anomalyCounts = Object.fromEntries(Object.entries(anomalies).map(([key, rows]) => [key, rows.length]));
  const lines = [];
  lines.push('# PRTS 固有能力结构化提取报告');
  lines.push('');
  lines.push('> 本文件由 `node src/tools/sync-prts-data.mjs` 自动生成，请勿手改。');
  lines.push(`> PRTS 快照：${snapshot.fetchedAt} · 结构版本：\`${snapshot.schema}\` · 来源：${snapshot.source}`);
  lines.push('> 本报告汇总 PRTS 固有能力的结构化提取结果；独立审核通过的规则用于计算。见[常驻清单](passives.md)、[模组特性覆盖](mechanic-coverage.md)与[天赋语义盘点](talent-inventory.md)。');
  lines.push('');
  lines.push('## 覆盖统计');
  lines.push('');
  lines.push('| 项目 | 数量 | 说明 |');
  lines.push('| --- | ---: | --- |');
  lines.push(`| 干员 | ${counts.operators} | 与 \`prts-operators.js\` 的干员 ID 对齐 |`);
  lines.push(`| 基础特性 | ${counts.baseTraits} | 来自干员页 \`CharinfoV2.特性\` |`);
  lines.push(`| 潜能步骤 | ${counts.potentialSteps} | 属性步骤与天赋强化步骤合计 |`);
  lines.push(`| 潜能天赋强化步骤 | ${counts.potentialTalentEnhancements} | 其中 ${counts.unresolvedTalentEnhancements} 条原文未指明具体天赋 |`);
  lines.push(`| 仅天赋强化潜能干员 | ${counts.potentialOnlyOperators} | Cargo 无数值步骤，保留页面标签 |`);
  lines.push(`| 无额外潜能条目干员 | ${counts.operatorsWithoutPotential} | 断罪者、九色鹿、罗小黑 |`);
  lines.push(`| 天赋块 | ${counts.talentGroups} | 每块对应一组不同等级的同一天赋或训练天赋 |`);
  lines.push(`| 天赋基础版本 | ${counts.talentVariants} | 来自 \`天赋列表*\` 的 \`天赋N效果\` |`);
  lines.push(`| 天赋潜能强化版本 | ${counts.enhancedVariants} | 来自 \`潜能增强_天赋N效果\` |`);
  lines.push(`| 缺失的强化版本 | ${counts.missingEnhancedVariants} | 原文缺失，未生成推测值 |`);
  lines.push(`| 模组 | ${counts.modules} | 与 \`prts-operators.js\` 模组逐项对齐 |`);
  lines.push(`| 模组等级属性 | ${counts.moduleStages} | 3 级 × ${counts.modules} 模组，含生命/攻防/法抗/攻速/再部署/费用/阻挡 |`);
  lines.push(`| 模组特性（追加） | ${counts.moduleTraitAppend} | 页面 \`特性追加=yes\` 且 Cargo \`traitadd=yes\` |`);
  lines.push(`| 模组特性（更新） | ${counts.moduleTraitUpdate} | 其余模组；按替换 / 更新原特性记录 |`);
  lines.push(`| 模组天赋基础版本 | ${counts.moduleTalentBase} | 2 级、3 级各一条 |`);
  lines.push(`| 模组天赋潜能强化版本 | ${counts.moduleTalentPotential} | 来自 \`潜能天赋2/3\` |`);
  lines.push(`| 技能 | ${counts.skills} | 不含 17 个普通攻击占位 |`);
  lines.push(`| 技能等级 | ${counts.skillLevels} | 每级保存相对默认值有变化的提取字段 |`);
  lines.push(`| 技能含字段提取提示 | ${counts.skillWithHints} | 含多候选 / 口径假设等提示 |`);
  lines.push(`| 仅分离主击的技能 | ${counts.skillPrimaryOnly} | 只按明确匹配的描述分离单次主击 |`);
  lines.push(`| 描述单元 | ${counts.units} | 用于统计候选机制的文本单元总数 |`);
  lines.push(`| 含数值信号单元 | ${counts.unitsWithSignals} | 抽到至少一条候选数值信号 |`);
  lines.push(`| 未命中任何标签单元 | ${counts.untaggedUnits} | 可能是非伤害效果、特殊用词或规则待补 |`);
  lines.push('');
  lines.push('## 候选机制分布');
  lines.push('');
  lines.push('计数口径：基础特性、天赋基础 / 强化版本、模组特性、模组天赋基础 / 潜能版本各算一个描述单元；技能按全部等级出现过的标签并集计一次。同一单元可命中多个标签，因此各项不能相加。');
  lines.push('');
  lines.push('| 分组 | 标签 | 描述单元 | 涉及干员 |');
  lines.push('| --- | --- | ---: | ---: |');
  const statsTags = counts.tags ?? {};
  for (const tag of MECHANIC_TAGS) {
    const row = statsTags[tag.id] ?? { units: 0, operators: 0 };
    lines.push(`| ${tag.group} | ${tag.label}（\`${tag.id}\`） | ${row.units} | ${row.operators} |`);
  }
  lines.push('');
  lines.push('## 候选数值信号');
  lines.push('');
  lines.push('信号表示从文本中抽到的数值与单位（例如 `攻击速度 +12`、`攻击力提升至 110%`），供机制分类与规则审核参考。潜能强化文本里的蓝色增量注记（如 `（+2%）`）单独保留，不计入信号数值。');
  lines.push('');
  lines.push('| 信号 | 次数 |');
  lines.push('| --- | ---: |');
  for (const [key, value] of Object.entries(counts.signals ?? {}).sort((a, b) => b[1] - a[1])) {
    lines.push(`| ${SIGNAL_LABELS[key] ?? key} | ${value} |`);
  }
  lines.push('');
  lines.push('## 提取异常');
  lines.push('');
  lines.push('以下条目保留在生成数据或审计结果中，供核对原始页面：');
  lines.push('');
  lines.push(`- 基础特性缺失：${anomalyCounts.missingBaseTrait ?? 0}`);
  lines.push(`- 天赋缺少 \`天赋=\` 标签（按块顺序推断为第一 / 第二天赋）：${anomalyCounts.missingTalentLabel ?? 0}`);
  lines.push(`- 天赋块无可用版本：${anomalyCounts.missingTalentVariants ?? 0}`);
  lines.push(`- 有潜能强化标记但缺少对应版本：${anomalyCounts.missingEnhancedVariants ?? 0}`);
  lines.push(`- 找不到对应模组页卡片或 Cargo：${anomalyCounts.missingModuleCard ?? 0}`);
  lines.push(`- 模组 \`特性追加\` 与 Cargo \`traitadd\` 不一致：${anomalyCounts.moduleFlagMismatches ?? 0}`);
  lines.push(`- 模组等级属性与当前数据集不一致：${anomalyCounts.moduleStatMismatches ?? 0}`);
  lines.push(`- 模组天赋文本未标注目标天赋名：${anomalyCounts.moduleTalentTargetUnspecified ?? 0}`);
  lines.push(`- 模组缺少 2 / 3 级天赋文本：${anomalyCounts.moduleTalentStageMissing ?? 0}`);
  if ((anomalies.missingTalentLabel ?? []).length) {
    lines.push('');
    lines.push('缺失天赋标签的干员：' + anomalies.missingTalentLabel.map((row) => row.operator).join('、') + '。');
  }
  if ((anomalies.missingEnhancedVariants ?? []).length) {
    lines.push('');
    lines.push('缺失强化版本的条目：');
    for (const row of anomalies.missingEnhancedVariants) {
      lines.push(`- ${row.operator} · ${row.label} · 第 ${row.variant} 个版本（${row.condition}）`);
    }
  }
  if ((anomalies.moduleTalentTargetUnspecified ?? []).length) {
    lines.push('');
    lines.push('未标注目标天赋名的模组文本（已保留原文，目标待人工确认）：');
    for (const row of anomalies.moduleTalentTargetUnspecified) {
      lines.push(`- ${row.operator} · 模组「${row.module}」· ${row.field}`);
    }
  }
  lines.push('');
  lines.push('## 样例：能天使');
  lines.push('');
  const angel = operators.find((operator) => operator.id === 'char_103_angel');
  if (angel) {
    lines.push(`- 基础特性：${angel.trait.text}`);
    for (const talent of angel.talents) {
      const base = talent.variants[0];
      const enhanced = base.enhanced;
      lines.push(`- ${talent.label}「${base.name}」：${base.requirements.text ?? '—'} → ${base.text}${talent.potentialEnhanceAt != null ? `；潜能 ${talent.potentialEnhanceAt} 起强化版本：${enhanced ? enhanced.text : '缺失'}` : ''}`);
    }
    for (const module of angel.modules) {
      const stage3 = module.stages.find((stage) => stage.stage === 3);
      const moduleTalent = module.talents.find((talent) => talent.stage === 3);
      lines.push(`- 模组「${module.name}」(${module.type})：Lv.3 属性 攻 ${stage3.atk} / 防 ${stage3.def} / 生命 ${stage3.hp} / 攻速 ${stage3.aspd}；特性${module.trait.mode === 'append' ? '追加' : '更新'}：「${module.trait.text}」；3 级天赋${moduleTalent?.targetTalent ? `「${moduleTalent.targetTalent}」` : ''}：${moduleTalent?.text ?? '—'}${moduleTalent?.potential ? `；含潜能强化版本：${moduleTalent.potential.text}` : ''}`);
    }
  }
  lines.push('');
  lines.push('## 未命中标签的描述示例');
  lines.push('');
  lines.push('以下列出前 15 条未命中标签的描述；完整列表可由提取器重算。');
  lines.push('');
  lines.push(formatExamples(counts.untaggedExamples ?? [], 15));
  lines.push('');
  lines.push('## 数据字段约定');
  lines.push('');
  lines.push('- 顶层：`INTRINSICS_SNAPSHOT`（版本、计数、异常数量）与 `PRTS_INTRINSICS`（按干员 ID 索引的数组）。');
  lines.push('- 每条干员：`trait`、`potential[]`、`talents[]`、`modules[]`、`skills[]`、`source`（PRTS 修订号与时间）。');
  lines.push('- 天赋：`variants[]` 每项含名称、条件 `requirements`、清洗文本 `text`、候选 `tags`、`signals`；`enhanced` 为潜能强化后的独立版本。');
  lines.push('- 模组：`stages[]` 保存三级属性；`trait.mode` 为 `append`（特性追加）或 `update`（特性更新）；`talents[]` 保存 2 / 3 级更新文本及可选 `potential` 强化文本。');
  lines.push('- 技能：`levels[]` 只保存等级与相对 `EMPTY_SKILL_FIELDS` 有变化的提取字段；`tags` 为各等级机制标签并集；原始描述、持续时间、初始 / 消耗等仍以 `prts-operators.js` 为准。');
  lines.push('- 所有文本保留 PRTS 原文数值（强化版本中的蓝色增量注记可能仍在 `text` 中），分类用的信号会剔除这些增量注记；生效规则由逐项审核生成。');
  lines.push('');
  return lines.join('\n');
}
