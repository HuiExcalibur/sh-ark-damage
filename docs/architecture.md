# 架构与扩展指南

本文说明鲨戈尔演算台（sh-ark-damage）的分层、数据如何变成可计算的规则、浏览器如何完成求值与展示，以及扩展新玩法或接入其他程序的接口。

应用、引擎、分享协议与数据版本见 `src/runtime/data/versions.js`，默认数据包以 `data/versions/index.json` 的 `defaultVersion` 为准。

当前范围以[本版目标与范围规范](version-scope.md)为准：只计算所选干员本体对默认单个目标的伤害；召唤物、独立实体与其他目标不计。独立实体技能按 `nonBody` 零直接伤害处理并移除独立面板输入；独立面板（`subject` 输入）与借用持有者攻击力是固定参考口径，条件基数（`basis` 输入）用于以非攻击属性为基数的单目标计算，边界详见[伤害来源的面板依据](subject-sources.md)。

## 设计概览

- **快速与高级共用一份状态**：快速卡提供干员、技能、专精、模组、模组等级、潜能与模式；高级配置提供技能字段、天赋输入、增益、敌方参数、模式专属字段与帧率。两者只展示同一份 `state` 的不同部分。
- **四个模块加一个适配器**：`operator`、`skill`、`offense`、`enemy` 分别提供事实与效果；模式适配器以 `adapter:<id>` 提供额外效果和可选最终伤害钩子。
- **统一效果协议**：模块输出 `facts`、`effects` 与可选的 `damageComponents`。纯函数引擎只消费这些数据，不依赖 UI、数据集或文字解析。
- **数据与规则版本化**：浏览器运行时加载 `data/versions/<datasetVersion>/` 的静态 JSON 包；技能模板、审核表、公式与数据更新的结果在离线阶段编译并固化。
- **结果可追溯**：共享属性、单段结算与合计分别由 `shared`、`executions`、`summary` 提供。明细跟随所属阶段，不再返回另一套顶层指标、步骤和时间轴。

## 代码组织与依赖边界

```text
src/tools/ ───────────────► src/runtime/ ──────► src/public/
     │                                              ▲
     └──────────────────────────────────────────────┘
```

| 目录 | 职责 | 依赖约束 |
| --- | --- | --- |
| `src/runtime/ui/` | 页面渲染、快速卡与高级配置、结果和图表、分享图 | 读取下层，不承载计算与分享协议 |
| `src/runtime/application/` | 模块收集、覆盖调度、`calculate`、技能输出指标注册/工厂、分享编码与抗性曲线 | 调用 mechanics、engine、state、adapters；不写业务声明或专属参数 |
| `src/runtime/state/` | 默认值、`normalizeState`、选择动作与编辑器行定义 | 可依赖 mechanics、data 与 engine 的公开约定 |
| `src/runtime/mechanics/` | 常量、技能分类/输出/弹药声明、模板与贡献策略工厂、四域模板注册表、覆盖判定、分享能力位、固定/波次准入与执行前绑定 | 调用 engine、data；规则文件只依赖 consts/public，不依赖 application |
| `src/runtime/engine/` | 常量、执行绑定注册表与求值器工厂、效果协议、纯函数求值、附伤、浮游单元、进程推进、格式化与离线模块替换解析 | 只导入 `runtime/engine/*`；不写业务声明或干员 ID |
| `src/runtime/data/` | 版本加载、数据包校验、活动数据、索引与面板合成、公式和盟约数据 | 只导入自身与 `src/public/` |
| `src/runtime/adapters/` | `standard` 与 `weishu` 适配器 | 输出统一 effects 与可选 hooks |
| `src/public/` | 浏览器与工具共用的纯常量、字段默认值与模板标识 | 叶子层 |
| `src/tools/` | 抓取、解析、规则编译、报告生成、校验与构建 | Node.js 离线执行，可导入 runtime 与 public |

`src/tools/` 不进入发布包。`src/tools/source/prts-intrinsics.js` 与 `src/tools/source/skill-inventory.json` 是离线源快照；`src/runtime/data/` 保留五份中间表 `prts-operators.js`、`passives.generated.js`、`mechanics.generated.js`、`skill-fields.generated.js`、`skill-rules.generated.js`，只在构建和测试阶段使用，运行时从版本包读取对应数据。

## 数据管线

公开 PRTS 转换只提取事实（面板、字段、描述文本与结构化信号），独立于审核、编译与模板选择，不自动判断机制。机制判定、简化假设与项目维护的校正项由离线审核或显式规则给出；无法确定的内容保留待核实标记，不在转换阶段自动补全。

### 来源与生成中间表

`src/tools/sync-prts-data.mjs` 从 PRTS Wiki 获取基础数据：

| 数据 | 来源 | 主要字段 |
| --- | --- | --- |
| 干员、面板与潜能 | Cargo API `chara`、`chara_data` | `charId`、`_pageName`、稀有度、职业与分支、满级攻防血抗、基础攻击间隔、信赖、潜能类型与数值 |
| 模组 | Cargo API `char_mod` 与干员页 `{{模组}}` | 名称、类型、三级属性、特性文本、二三级天赋与潜能强化文本 |
| 技能 | 干员页 wikitext 的 `{{技能}}` / `{{技能2}}` / `{{技能3}}` | 技能名、类型、逐级描述、初始/消耗/持续、开放条件 |
| 潜能文字与天赋 | 干员页 `{{潜能提升}}`、`{{天赋列表*}}`、`{{CharinfoV2}}` | 潜能标签、特性、各阶段天赋原文、模组强化版本 |

抓取结果缓存在 `.cache/prts/`，抓取日期与数量另存 `snapshot.json`。清洗器 `src/tools/parsers/wikitext.mjs` 处理模板、链接、HTML 标记与文本修正；解析器 `skill-extract.mjs`、`intrinsic-extract.mjs` 与 `skill-signals.mjs` 把原文整理成字段、提示和结构化信号。

`npm run data` 由 `src/tools/run-data-pipeline.mjs` 串起抓取与离线生成步骤；`npm run data:refresh` 强制重新抓取，`npm run data:rebuild` 跳过基础同步，基于现有已审源表与 `.cache/prts/pages-cache.json` 重编后续生成表，缓存缺失时先运行 `npm run data:fetch` 或 `npm run data`。直接执行 `sync-prts-data.mjs` 仍可单独完成抓取、固有能力提取和基础规则重建。`npm run data:diff` 默认对照当前数据包的 `operators.json`，也可用 `npm run data:diff -- <外部operators.json路径>` 手动指定外部文件。

刷新时若仅 `source` 修订信息变化，管线会自动重绑技能审核摘要；任何技能文本、干员集合或审核范围变化都会停止自动重绑，留待人工复核。

离线抓取、事实对比与校核入口：

- `npm run data:fetch`（`sync-prts-data.mjs --cache-only`）：只维护 `.cache/prts` 的三份原始缓存与 `snapshot.json`，不写正式源表；首次运行或缓存缺失时联网补抓，缓存齐全时校验后复用。`-- --incremental` 刷新 Cargo 并按页面修订号只下载新增或变更页面；`-- --refresh` 忽略缓存全量重抓，两者不能同时使用。
- `npm run data:convert`（`prts-convert.mjs`）：默认只读 `.cache/prts` 输出事实摘要；`-- --out <文件>` 导出事实快照，`-- --baseline <文件>` 输出可读差异，`-- --json` 与 `--baseline` 联用输出机器可读差异，`--cache-dir <目录>` 可指定其它缓存目录。转换只整理事实，不自动识别技能、不改计算规则、不生成普攻占位，也不代表机制准入。
- `npm run data:audit`：校验已有原文缓存与发布数据一致并执行相关数据检查；需使用与当前发布数据匹配的快照，不负责补抓；核对已有匹配缓存且上游校验全部通过时，可补齐缺失的 `reports/intrinsic-data-report.md`，已有报告仍严格比对，不会覆盖。

后续脚本继续在离线阶段生成运行数据与报告：

- `build-skill-fields.mjs`：生成逐技能、逐等级的初始字段和覆盖线索。
- `build-skill-effects.mjs`、`build-skill-templates.mjs`、`build-skill-rules.mjs`：综合模板、审核数据与逐技能例外，编译技能规则与零直接伤害规则。
- `build-passives.mjs`、`talent-specials.mjs`、`build-talent-coverage.mjs`：编译天赋规则、条件输入、手动常驻开关、模板绑定与天赋目录；常驻攻击属性提取清单由 `npm run reports` 生成到 `reports/passives.md`。
- `build-mechanics.mjs`：编译通过审核的模组特性规则，统计专属补充规则覆盖，并为全部模组类型绑定模板。
- `build-data-version.mjs`：把生成结果固化为版本包并写入 manifest。
- `build-damage-gaps.mjs`：从覆盖清单中排除纯治疗、护盾、控制、部署与回费项，生成待补报告。

源快照与报告约定：

- 技能原文全等级源快照位于 `src/tools/source/skill-inventory.json`；六星发布矩阵基线位于 `tests/fixtures/sixstar-release-matrix.json`。
- 其余报告使用 `npm run reports` 从离线快照生成至 `reports/`；`npm run reports:full` 额外包含两份六星报告（六星技能输出口径与六星发布核查）；固有能力报告随 PRTS 同步（`sync-prts-data.mjs`）生成。
- 报告与生成物不手改；构建、测试与报告脚本读取源快照和版本包。

### 版本包与运行时加载

`data/versions/index.json` 的 `defaultVersion` 指定默认版本，`versions` 列出可用版本；当前仅保留默认数据包，位于 `data/versions/<datasetVersion>/`。每个版本目录包含：

```text
manifest.json
operators.json       干员、技能、模组与原始字段
skill-fields.json    冻结的逐级字段、提示、持续时间和覆盖信号
skill-rules.json     技能运行规则与零伤害规则
passives.json        天赋规则、模板与原文目录
mechanics.json       模组特性规则与模板
```

manifest 记录 `dataSchemaVersion`、`runtimeContractVersion`、`engineVersion`、`engineCompatibility`、实际启用的能力列表、源快照信息，以及每个文件的字节数与 SHA-256。普通构建保持版本不可变。干员数据版本取 PRTS 干员与模组的游戏更新日，参考 PRTS [干员上线时间一览](https://prts.wiki/w/干员上线时间一览)与[活动一览](https://prts.wiki/w/活动一览)，并与游戏更新公告核对。数据版本统一维护在 `src/runtime/data/versions.js` 的 `GAME_DATA_UPDATE_DATE` 和 `DATASET_REVISION`，修订号 `0` 无后缀，后续修订依次加 `.1`、`.2`。游戏数据更新日变更时重置修订号，同一批次有修正才增加修订号，并重新生成版本目录。抓取时间单独保留在 manifest 的 `source.snapshot.fetchedAt`，不参与版本命名。

本地核对使用 `npm run data:local` 离线重建，限制为未发布且 Git 索引和提交历史都未收录的当前默认开发包。工具先写好新包和 manifest，再替换旧目录。确定正式版本后执行普通构建与完整校验。

浏览器入口 `src/runtime/ui/app.js` 从分享链接、`?data=<version>` 或本地状态确定请求版本，再由 `src/runtime/data/version-loader.js` 加载 manifest 与数据表。校验包含 schema、能力、引擎兼容范围、文件字节数与 SHA-256。部署包中的表使用 `encoding: "gzip"` 标记，浏览器请求对应的 `.gz` 文件并解压校验。

加载成功后数据一次性安装到 `src/runtime/data/active-data.js`；并发加载只有最新请求可以提交。数据加载回退到默认包不代表配置可用，配置必须与当前引擎和活动数据版本匹配。

### 构建与部署

`src/tools/build-site.mjs` 按白名单组装 `dist/`：`index.html`、`.nojekyll`、`LICENSE`、`NOTICE.md`、`src/runtime/`、`src/public/` 与当前默认数据版本。发布时五张数据表压缩为 `.json.gz`，manifest 中的对象哈希与字节数仍对应解压后的规范 JSON。传入 `--all-data`（`node src/tools/build-site.mjs --all-data`）时按索引收录全部版本，当前仅含默认数据包。白名单由 `SITE_ENTRIES`、`SITE_EXCLUDED_PREFIXES`（排除 `src/tools/`）与 `SITE_EXCLUDES`（排除构建中间表）定义；浏览器入口 `src/runtime/ui/app.js` 的静态 import 闭包只能落在 `src/runtime/` 与 `src/public/`，由 `tests/runtime-boundary.test.mjs` 与 `tests/site-build.test.mjs` 校验发布清单、入口依赖、排除项与压缩数据表。

## 运行机制

### 模板注册表

四个域注册表由 `src/runtime/mechanics/registries/{operator,skill,talent,module}.js` 显式创建：各文件调用 `mechanics/factories/template-registry.js` 的 `createTemplateRegistry(domain, install)`，分别导出 `operatorTemplates`、`skillTemplates`、`talentTemplates`、`moduleTemplates`。安装函数必须同步执行，创建时校验域、模板 ID 域前缀与非空定义，拒绝重复注册、篡改 `id`、扩展未注册模板、数组/非法 patch 和异步安装器；安装结束（包括失败）后锁定只读，模板及嵌套配置为只读快照，注册表不暴露底层 Map，泄漏的 builder 也不能再写。`mechanics/template-registry.js` 仅作兼容门面并转出同一实例，查询得到同一注册表；装配结束后 `register` 与 `decorate` 均被拒绝，运行时须显式导入注册表完成初始化，模板文件不以裸副作用导入。

- **技能**：注册表先安装 `registerSkills(builder)`，再用 `decorateSkillCoverage(builder)` 装饰覆盖判定钩子，顺序固定。`src/public/skill-templates.js` 保存运行时模板 ID 及 `kind` 对照。`SKILL_RULES` 条目带 `handler` 与可选的来源 `template`；`ZERO_RULES` 绑定 `skill.zero`。`src/runtime/mechanics/templates/skills.js` 注册字段叠加、攻击叠层、模块钩子与分享能力位；`skills.js` 选择并执行模板，`application/modules.js` 与 `mechanics/coverage.js` 调用模板钩子。
- **天赋**：`TALENT_RULES` 与 `TALENT_TEMPLATES` 由 `build-passives.mjs` 和 `talent-specials.mjs` 生成。`templates/talents.js` 定义自身属性、生命阈值、概率攻击、穿透、条件效果、物理与法术加成、浮游单元等模板；`passives.js` 按阶段合并效果并生成天赋说明；`SPECIAL_TALENT_RULES` 保存交互特例。
- **模组**：`MODULE_RULES` 保存已审核的模组特性规则，`MODULE_TEMPLATES` 为每个类型绑定模板。`resolveTrait` 校验成员与等级后调用对应模板；`SPECIAL_MODULE_RULES` 与 `SPECIAL_INTRINSIC_NOTES` 保存专属效果和提示。
- **干员**：`operatorTemplates` 只有一个 `operator.numeric-panel` 模板，负责合成 PRTS 面板、潜能/模组属性、通用事实，以及独立面板与条件基数的事实入口。天赋、模组与技能效果由各自模板追加。

`src/tools/skill-templates.mjs` 定义来源模板，按描述句式生成倍率、段数、伤害类型、间隔因子和固定窗口；`build-skill-rules.mjs` 将模板候选与逐级审核结果比对后选取规则，剩余技能由逐技能例外表生成。特例和覆盖信息集中在 `src/runtime/mechanics/special-cases.js`。

### 干员面板

`computeOperatorPanel(operator, selection)`（`src/runtime/data/prts-dataset.js`）按以下方式合成：

```text
基础攻击力 = 最高阶段满级攻击 + 信赖 100% 攻击
           + 前 (潜能 − 1) 个属性潜能步的攻击
           + 所选模组与等级的攻击

基础防御力 = 最高阶段满级防御 + 信赖 100% 防御
           + 前 (潜能 − 1) 个属性潜能步的防御
           + 所选模组与等级的防御

攻击速度修正 = 属性潜能步中的攻速值 + 所选模组与等级的攻速
基础攻击间隔 = PRTS 的 atkSpeed
```

生命、防御、法抗、费用、再部署等潜能步骤保留在面板说明中；`baseDefense` 供条件基数使用，不含技能自身加防。模组对天赋的强化由天赋模板按所选版本处理；`resolveIntrinsics` 合并常驻属性、天赋和模组特性，给出效果、漏项与分享能力位。

### 覆盖判定与规则数据

- `skill-fields.json` 保存各等级初始字段、提示、持续时间标记与覆盖信号。运行时由 `runtime/mechanics/skill-fields.js` 读取，再交给技能规则模板处理。
- 技能规则覆盖固定属性强化、独立主击、连击、周期单跳、概率攻击、有限弹药、连射、分段、推进、浮游单元、独立面板、条件基数与零直接伤害等类型。规则保存最终字段或引擎效果，并带稳定 ID、文本指纹和等级范围。
- 技能规则可带 `subject`（独立面板输入）或 `basis`（防御、移动距离、治疗量等条件基数）：前者只接受单次计算，只用所填攻击力与所选伤害段；后者按所选基数、原文倍率和伤害类型结算，具体边界见[伤害来源的面板依据](subject-sources.md)。独立实体技能以 `nonBody` 零直接伤害处理，不生成独立面板输入。
- `skill-coverage.json` 记录每个技能的规则类型、各等级状态、口径原因、未计入项与复核线索，由 `resolveCoverage` 在求值时应用。状态包括部分口径、零直接伤害、待填条件、自动估算等；`coverage` 随结果返回，界面和导出使用同一份数据。
- `talent-coverage.json` 保存每个天赋块的状态、模板、输入与原因；`passives.json` 的目录保存全部版本原文，供天赋面板逐条展示。
- `behavior-reviews.json`、`skill-approvals.json`、`plain-skill-reviews.json`、`talent-reviews.json` 等审核表约束规则生成。

## 状态、分享与结果

### 状态结构

应用状态为 `SHARE_VERSION` 对应的对象（`SHARE_VERSION` 从 `src/runtime/data/versions.js` 导入）：

```js
const state = {
  version: SHARE_VERSION,
  "mode": "standard",
  "operator": { "id": "char_103_angel", "potential": 1, "moduleId": "none", "moduleStage": 3 },
  "skill": {
    "id": "sk3", "level": 10, "damageType": "physical",
    "selfAtkPct": 0, "selfAspd": 0, "intervalAdd": -0.22, "attackScale": 1.1,
    "flatDamage": 0, "hitsPerAttack": 5, "selfDamageScale": 1,
    "windowDuration": 15, "measure": "window", "firstHit": "after"
  },
  "offense": { "enabled": true, "effects": [] },
  "enemy": { "enabled": true, "defense": 0, "resistance": 0, "fragile": [] },
  "modeState": { "standard": {}, "weishu": { "covenant": "none", "count": 0, "layers": 0 } },
  "settings": { "fps": 30 },
  "moduleOverrides": { "offense": null, "enemy": null }
}
```

技能状态按规则可能带 `subjectAttack`（独立面板攻击力，初始 `0`）或 `basisValue`（条件基数，`null` 表示默认或待填）；切换技能重新初始化对应字段，切换等级保留已填值。

`src/runtime/state/defaults.js` 提供 `createInitialState()`、`normalizeState(raw)`、`createSkillState(...)` 及选择动作：`setOperatorSelection`、`setSkillSelection`、`setSkillLevelSelection`、`setPotentialSelection`、`setModuleSelection`、`setModuleStageSelection`、`setModeSelection`。选择动作会重算相关默认字段；UI 在变更前保存快照，由底部「撤销」恢复。

`normalizeState` 校验引用、范围与能力，拒绝未知必填能力并清理无效衍生字段；`calculate` 对已归一化状态进行严格计算，`calculateFromRawState` 先归一化再计算。

### 分享与本地保存

- 分享链接和本地状态共用 `SHARE_VERSION` 对应的输入格式。`#cfg=` 后为 UTF-8 Base64URL 编码的版本、所需能力、所选配置和可选模块替换，不保存计算快照或原始外部 URL。
- 只读取当前 `SHARE_VERSION` 格式，校验版本、选择、数据与引擎版本和必要能力，不匹配时拒绝还原。
- 技能输入按规则携带 `subject-v1` 或 `basis-v1` 能力位；独立面板数值须为 `0 < 攻击力 ≤ 10000000`，切换技能不沿用旧值。
- 当前格式中已移除的通用暴击扩展字段（`critRate` / `critDamage`）忽略并提示，其余字段照常读取。
- `localStorage` 使用 `src/runtime/data/versions.js` 的 `STATE_STORAGE_KEY` 保存状态，并保存界面偏好；`operator-recents.js` 保存最近使用的 5 名干员。
- 结果导出为 `sh-ark-damage.result/v5`，包含版本信息、配置与结果。完整字段由 `results.js` 的 `buildJsonPayload()` 生成。

## 应用层与计算管线

### 数据流

```text
不可信输入（链接 / localStorage / 外部调用）
   └─ normalizeState()
        └─ calculate() / calculateFromRawState()
             ├─ collectModules(state, { adapter })
             │    ├─ operator：面板、潜能、模组与基础事实（独立面板/条件基数走对应事实分支）
             │    ├─ skill：技能字段与自身效果
             │    ├─ offense：本地增益行或 moduleOverrides.offense（独立面板技能不继承外部增益）
             │    ├─ enemy：目标抗性、减伤等或 moduleOverrides.enemy
             │    └─ adapter:<id>：模式 effects 与 hooks
             ├─ resolveCoverage(state, { manual })
             ├─ prepareExecution(plan, state)
             ├─ evaluatePlan(plan, { settings })
             ├─ 可选派生：resistanceCurve
             └─ result: shared / executions / summary / modules / effects / warnings / notes / coverage / skillOutput
```

`src/runtime/application/modules.js` 负责收集模块和合并 facts；`calculate.js` 负责覆盖判定、求值、技能输出装配调用与抗性曲线。

### 引擎阶段

`evaluatePlan` 只在本次求值中复用阶段结果。相同基础值和适用效果才能复用；切换模组、阶段或曲线目标不能沿用另一份目标属性。

1. `shared`：攻击力、攻速与间隔、减防削抗后的目标。数值取自只读 `outputs`，详细模式另有 `inputs`、`sources` 和 `steps`。
2. `executeDamage`：主击、技能段及附伤各自处理基数、穿透、抗性与保底、乘区和模式修正。附伤基数仅接受 `{ ref: 'finalAtk', scale }`、`{ ref: 'defAfterReduce', scale }` 或 `{ value }`。内部物理附伤可独享固定穿防，不向外部配置开放局部效果。
3. `executions[]`：每段的 `stages` 记录计算过程。概率替换先分支结算再取期望；概率追加的 `expectedCount` 已含概率，`total = singleDamage × expectedCount`。多阶段单值不一致时改看各阶段合计。
4. `summary`：`primary` 提供主数值和单位，其他字段记录每轮、整次、窗口、DPS 及适用的窗口采样。零直接伤害或待填输入等不可计算覆盖状态时 `summary` 为空，以 `coverage` 区分原因；合法结算为零不在空值之列。`trace: false` 省略展示步骤和来源，不改变计算结果。

`engine/inheritance.js` 统一子伤害、附伤和浮游单元的效果继承范围；`direct-damage.js`、`drones.js`、`progression.js` 分别处理附加伤害、浮游单元与逐轮推进；`engine/timing.js` 提供窗口时长归一化与按帧计轮边界，`direct-damage.js`、`fixed-parts.js`、`overload.js` 复用它；`format.js` 负责数值与公式展示格式。

### 五路派发与扩展

`evaluatePlan` 在单段求值前由 `engine/dispatch.js` 将 `facts` 归一为唯一内部类型，再查询由 `engine/registries/execution.js` 提供的冻结绑定注册表：

| 内部类型 | 现有判据 | 执行实现 |
| --- | --- | --- |
| `independent` | `independentOnly`（无主击独立伤害） | `settleIndependentDamage` |
| `fixed` | `composition.type === 'fixed'` | `settleFixedParts` |
| `overload` | `composition.type === 'overload'`（连续/波次） | `settleOverload` |
| `progression` | `facts.progression`（逐轮推进） | `settleProgression` |
| `direct` | 无特殊标记，含普通弹药 | 主击求值后 `withDirectDamage` |

无特殊标记默认 `direct`；显式 `executionType` 必须与旧标记一致，内置特殊类型不得在缺少旧标记时强制，测试自定义类型须已注册。类型归一与查表均发生在调用实现和单段结算前，失败抛出 `TypeError`：未知 `composition.type` 提前报「组合类型无效：composition.type=<值>」；已有 `independentOnly` 与已知组合同时出现仍优先独立，未知组合优先拒绝；非法组合接口、固定/过载与推进互斥、无主击与推进互斥、显式类型缺标记或冲突、非字符串/原型名及未注册类型均给出具体原因，不回退为普攻、过载或零伤。零直接伤害、待填与不支持的覆盖状态由外层直接返回，不进入派发。

生产注册位置是 `src/runtime/engine/registries/execution.js` 中冻结的 `EXECUTION_BINDINGS`，每项为只读的 `[类型, 处理函数]`，处理函数形如 `(plan, settle, context) => ...`；类型枚举在 `engine/consts/execution.js`。`src/runtime/engine/factories/plan-evaluator.js` 的 `makePlanEvaluatorFactory` 负责装配 `dispatch.js` 的 `createDispatcher(entries)` 并校验可选解析器类型；`calculator.js` 用它生成 `createPlanEvaluator`，再以 `EXECUTION_BINDINGS` 绑定默认 `evaluatePlan`。`dispatch.js` 在初始化时校验类型、可调用性、重复注册与原型名，完成后只读查表；隔离测试用 `createPlanEvaluator(entries)` 构造独立实例，不改变生产绑定；`EXECUTION_BINDINGS` 及条目冻结，外部模块、分享载荷和 `moduleOverrides` 均不能注入或改写实现。

### 固定分段与波次业务准入及执行装配

`src/runtime/mechanics/fixed-approval.js` 以深冻结声明统一记录四条固定分段审核：仇白 S2、赤刃明霄陈 S2、塔露拉 S2、斩业星熊 S3。规则生成（`build-skill-rules.mjs`）、运行准入（`resolveFixedReference`）与发布检查（`check-release.mjs`）读取同一份声明；生成端校验十档、字段与结构，运行端按所选干员与技能校验配置、类型、命中、顺序、时点、时长和参考段，发布端只放行声明内技能。仇白、赤刃明霄陈、塔露拉三条含开场段，允许空 DPS；斩业星熊 S3 仅在提前关闭且窗口覆盖关闭时点时启用关闭前窗口与 11 秒后段，发布按提前关闭数值口径校验，自然结束保持普通窗口。声明外技能不能通过固定分段的生成、运行和发布校验，伪造批准标记在运行准入无效。

固定分段必须经 `calculate()` 或低层 `createPlanEvaluator(undefined, { resolveFixedReference })` 可信装配后求值；裸 `evaluatePlan` 未装配解析器，对 `fixed` 以「固定分段技能未获批准」拒绝。波次组合（`composition.timing === 'waves'`）仅当同波追加非零时必须装配 `resolveWaveLimits`，追加全为 0 时仍可裸 `evaluatePlan` 求值；未装配或上限无效在结算前抛出 `TypeError`。

应用入口 `calculate()` 在收集模块与覆盖判定后调用 `prepareExecution(plan, input)`，并以 `createPlanEvaluator(undefined, { resolveFixedReference, resolveWaveLimits })` 求值：`resolveFixedReference` 来自固定分段审批，`resolveWaveLimits` 由 `src/runtime/mechanics/execution-bindings.js` 按业务绑定提供。`execution-bindings.js` 承接关闭选路、锏 S3 末段、斥罪反伤过滤与塔露拉足迹，也通过构建期绑定同时承接技能附伤与普攻贡献（瑕光 S3、迷迭香、猎手等）；引擎只消费统一协议与解析器返回值，不导入业务模块或写干员/技能分支。提丰 S2 永续稳定 DPS 的参考输入不是从结算行取得：`src/runtime/application/skill-sustained.js` 基于状态输入派生参考态（关闭第二天赋 `alwaysActive`），再以不装配 `skillOutput` 的调用重算，避免递归；指标阶段才读取结算行中的伤害数据（如 `typhon2-extra-arrow`）。

低层调用契约：

- 窗口独立技能段由模板在 `facts` 显式给出 `windowSkillSegments: true` 及主次名称（`primaryName` 与段 `name`），引擎不再推断业务命名；`aftershocks` 仅作展示，不参与求值或触发。
- 普攻使用 `facts.isNormalAttack`，旧计划缺少该字段时保留按 `skillId === 'normal'` 的兼容判定；脆弱等业务规则显式给出 `effectKey`（及 `scope`），旧效果输入继续按既有键回退规则读取。
- `engine/timing.js` 统一窗口与计轮边界，`direct-damage.js`、`fixed-parts.js`、`overload.js` 复用同一实现。

### 技能输出、声明与装配

- 常量与声明：`mechanics/consts/skill-category.js` 固定四类技能输出枚举（`single`/`permanent`/`duration`/`ammo`，取值与旧分类一致）；`mechanics/consts/contribution.js` 保存运行时永续 DPS 贡献相关纯常量。`mechanics/rules/{skill-category,skill-output,skill-ammo}.js` 只放既有特殊声明与静态清单，只依赖 consts 与 public，不依赖 application、计算逻辑或动态加载。
- 策略与装配：`mechanics/factories/skill-classifier.js` 承载分类策略，`mechanics/factories/contribution.js` 承载运行时永续 DPS 贡献策略（逐轮/每秒声明执行器与参考态解析），均不含具体干员 ID；`application/registries/skill-output.js` 注册四类指标提供者，`application/factories/skill-output.js` 统一装配 `result.skillOutput`（字段、标签与空值归一）。`application/skill-cycle.js` 与 `application/skill-sustained.js` 保留原公式，`application/skill-category.js` 保留旧导出；分类先校验活动数据包版本，再按六星、非 `normal`、覆盖状态准入。
- 兼容与单位：保留原描述兜底与旧字段兼容。单次普攻参考重算继承手动模式，永续参考态重算按默认模式；参考重算不再次进入技能输出装配，不递归且不修改状态。提丰 S2 额外箭矢是每轮伤害（并入每轮伤害后除以实际攻击间隔），棘刺 S3 神经腐蚀是每秒一跳（直接计入 DPS），单位不同不得混用；公式仍留在 `skill-sustained.js`。

### 结算顺序

```text
① 最终攻击力 = ((基础 + Σ直接加算) × max(0, 1 + Σ直接乘算) + Σ最终加算) × Π最终乘算
   （最终乘算的负因子按 f + 1 处理，结果下限 0）
② 基本伤害 = max(0, 最终攻击力 × Π攻击倍率 + (攻击倍率 > 0 ? Σ原生附加攻击 : 0) + Σ工具固定基数)
③ 有效防御 = max(0, (1 − 穿透%) × (削减后防御 − 固定穿透))
   有效法抗 = clamp((1 − 穿透%) × (削减后法抗 − 固定穿透), 0, 100)
④ 物理 = max(5% × 基本伤害, 基本伤害 − 有效防御)
   法术 = max(5% × 基本伤害, 1% × 基本伤害 × (100 − 有效法抗))
   元素 = max(5% × 基本伤害, 1% × 基本伤害 × (100 − 有效元素伤害抗性))
   真实 = 基本伤害
⑤ 最终单段 = ④ × Π伤害倍率 × Π增伤组 × Π脆弱 × Π逐来源减伤
⑥ 适配器最终伤害钩子
⑦ 总伤 = 各轮命中与附伤合计；DPS = 总伤 ÷ 窗口时长
```

- 增伤 `damageIncrease.add` 按 `groupKey` 分组：同组求和后乘 `max(0, 1 + Σ)`，不同组相乘；`independent` 使每条效果自成一组，缺省组为 `common`。
- 减伤 `damageReduction.final` 每条先夹到 0–1，再逐条相乘；展示用的综合减伤是 `1 − 乘积`。
- 脆弱用 `(effectKey, scope)` 识别同名同作用类型，同组取最高，不同组相乘。
- 元素伤害主路径读取 `elementResistance`（EpDamageResistance）；`elementDirectResistance`（EpResistance）单独保存并展示独立有效值。
- 攻速有效范围为 20–600；帧间隔为 `max(1, round(实际间隔 × fps))`；窗口按左闭右开统计，默认首击延后一个帧间隔。
- 攻击倍率 `attackScale` 逐次相乘并夹到非负；伤害倍率 `damageScale` 为独立因子乘积；二者不套用属性最终乘算的负因子规则。
- 条件基数技能以输入或自动基数代替最终攻击力进入基本伤害，按原文倍率和伤害类型结算；独立面板技能以所填攻击力作为基础攻击，只结算所选伤害段，不继承干员面板、天赋、外部加攻或附加伤害。

完整的公式、边界和出处见[公式手册](formulas.md)，效果字段见[效果字段参考](effect-schema.md)。

## 扩展指南

### 模式适配器

在 `src/runtime/adapters/` 中实现适配器并注册到 `src/runtime/adapters/index.js` 的 `ADAPTERS`：

```ts
type ModeAdapter = {
  id: string;
  name: string;
  description: string;
  defaultFps: number;
  defaultState: Record<string, unknown>;
  getFields(state: object): Array<
    | { key: string; label: string; type: 'select'; options: { value: string; label: string }[]; hint?: string }
    | { key: string; label: string; type: 'number'; min?: number; max?: number; step?: number; unit?: string; hint?: string }
    | { key: string; label: string; type: 'checkbox'; hint?: string }
  >;
  afterFieldChange?(state: object, key: string, value: unknown): object;
  evaluate(ctx: { input: object; modeState: object; settings: object }): {
    effects: Effect[];
    warnings?: string[];
    notes?: string[];
    hooks?: {
      afterFinalDamage?: Array<{
        id: string; label: string;
        run(value: number, ctx: unknown): number;
        explain?(before: number): string;
      }>;
    };
  };
};
```

`getFields` 声明模式参数，`evaluate` 把参数转换成统一 `effects`；需要最终伤害后处理时返回 `hooks.afterFinalDamage`。注册后，模式选择、字段渲染、默认帧率、提示与结构化输出会读取该适配器。完整示例见[模块 JSON 协议 §5](module-json.md#5-模式适配器adapter)；卫戍协议逐条盟约规则与乘区见[卫戍协议 · 盟约规则与乘区整理](weishu-act3-formulas.md)。

### 程序接口

```js
import { createInitialState, setPotentialSelection } from './src/runtime/state/defaults.js';
import { calculate, calculateFromRawState } from './src/runtime/application/calculate.js';
import { weishuAdapter } from './src/runtime/adapters/weishu.js';

let state = createInitialState();
state = setPotentialSelection(state, 4);
const result = calculate(state, { adapter: weishuAdapter });
console.log(result.summary?.primary, result.shared, result.executions);
```

- `src/runtime/application/index.js` 导出 `calculate`、`calculateFromRawState`、`collectModules` 等应用入口。
- `src/runtime/engine/index.js` 导出 `evaluatePlan(plan, { settings })`、效果规范化函数以及 `parseModuleReplacement`、`overrideToModule`、`normalizeStoredOverride`、`REPLACEABLE_MODULES`、`isReplaceableModule`、`ModuleOverrideError` 等离线模块替换接口。
- `parseModuleReplacement` 只解析 `offense` / `enemy` 模块数据，结果可赋给 `state.moduleOverrides`。协议、限制与编程示例见[模块 JSON 协议](module-json.md)。
- `src/runtime/application/resistance-curve.js` 导出 `DEFAULT_CURVE_LIMITS`、`CURVE_LIMIT_BOUNDS` 与 `buildResistanceCurve`。

### 新增规则

- **技能规则**：在审批表中登记稳定 ID、文本指纹与范围；能在现有模板与提取器中表达的写进模板，具有专属文本或数值的加入技能特例或规则数据。重建规则后运行对应数据检查、报告生成与测试。
- **天赋**：在 `talent-specials.mjs` 登记条件、效果与数值校验，或扩展 `templates/talents.js` 中的通用模板；重建常驻数据与天赋覆盖清单。
- **模组特性**：在 `mechanic-rules.json` 与模板审核数据中登记，再由 `build-mechanics.mjs` 离线校验原文、成员和面板身份。
- **效果类型**：在 `src/runtime/engine/effect-schema.js` 添加 `type` / `mode`、单位与说明，在 `calculator.js` 对应阶段消费，并补充单元测试与[效果字段参考](effect-schema.md)。

### 常量、规则与装配

- **常量**：冻结枚举、同义常量和通用数值放 `src/runtime/engine/consts/`（`timing.js`、`damage.js`、`limits.js`、`execution.js`）；技能领域纯常量放 `src/runtime/mechanics/consts/`（`skill-category.js`、`contribution.js`）；应用层共用指标输入常量放 `src/runtime/application/consts/metrics.js`。同义量保持同命名、同口径；语义不同的上限或参数必须分开命名，不共用常量。
- **规则与策略**：领域专属参数（次数、上限、时点、文案）和既有特殊声明归 `src/runtime/mechanics/rules/` 或 `mechanics/` 业务规则，不下沉到 `engine/consts/`；技能分类、输出与弹药声明放 `mechanics/rules/`，分类与运行时永续 DPS 贡献策略放 `mechanics/factories/`。声明文件只依赖 `consts/` 与 `src/public/`，不反向依赖 application 或计算逻辑。
- **装配**：模板注册表在 `mechanics/registries/` 显式安装并锁定；执行路径在 `engine/registries/execution.js` 注册、由 `engine/factories/plan-evaluator.js` 装配；四类技能输出在 `application/registries/skill-output.js` 与 `application/factories/skill-output.js` 装配。启动时完成校验，初始化后只读，重复注册与非法定义直接报错。纯无状态函数由调用方直接引用即可，不必硬加工厂；只有需要隔离实例、延迟装配或统一校验时才建工厂。

## 架构规范与扩展决策

本节用于代码评审，分层职责、数据管线与既有机制以上文为准。

### 职责、复用与输入隔离

- 各层只做分层表职责：`ui/` 展示，`application/` 编排装配，`state/` 归一化，`mechanics/` 承载常量、特殊声明、业务规则、专属参数与审批，`engine/` 只消费统一协议与通用公式，`data/` 校验合成；不得倒置依赖，`rules/` 只依赖 consts 与 public，`engine/` 不导入业务模块或写干员/技能分支，application 工厂不含具体干员 ID。
- 优先复用规则、模板、受信业务参数、固定分段审批与注册绑定（`EXECUTION_BINDINGS`、`fixed-approval.js`、`execution-bindings.js`）；扩展先走模板/声明/注册，少改公共求值路径（开闭原则）。领域专属参数（次数、上限、时点、文案）归 `mechanics/rules/` 或 `mechanics/` 业务规则，通用公式与安全上限放 `engine/`；同义上限保持同命名与同口径，异义参数不得混用字段或名称。纯无状态函数不必硬加工厂；注册表与工厂只在启动时同步安装并校验（域、重复、非法定义），初始化后只读，不接受外部注入或二次写入。
- 技能四类输出的分类、声明与指标装配保持版本与六星准入优先、原描述兜底及旧导出；单次普攻参考重算继承手动模式，永续参考态重算按默认模式，参考重算不递归且不修改状态，每轮与每秒单位不得混用，不预建后续能力。
- 外部输入一律隔离：分享、`localStorage`、`moduleOverrides` 与外部调用经 `normalizeState`、`parseModuleReplacement` 等校验；不得注入执行实现、绕过审批或改写冻结绑定。

### 声明、策略与展示边界

- 扩展按「静态声明 + 按机制注册策略 + 共享展示模型」组织。具体身份与业务参数只放在领域声明、必要专属策略、离线修正规则和独立核查基准中，UI、state、application、通用模板与工具流程不得新增身份判断，也不得通过标识符片段或展示文案推断业务行为。

| 场景 | 入口 | 职责 |
| --- | --- | --- |
| 技能提示与输入依赖 | `mechanics/rules/skill-editor.js`（`skillFieldHints`、`skillInputSyncFields`） | `skillFieldHints` 由 `mechanics/skills.js` 的 `resolveSkillFields` 装配为 `ui.fieldHints`。`skillInputSyncFields` 由 `state/defaults.js` 的 `setTalentInput` 在条件输入变化时查询，输入变更仅刷新声明依赖字段，保留其他手调值。 |
| 逐轮与分享能力 | `mechanics/rules/skill-progression.js` 的 `progressionRule` | `application/share.js` 经 `mechanics/share-features.js` 的 `progressionShareFeature` 读取规则声明的分享能力位。 |
| 模板与覆盖 | `mechanics/skill-overrides.js`（`skillOverride`、`resolveProgression`）、`mechanics/coverage-overrides.js` | 模板 `mechanics/templates/skills.js` 调用专属策略，覆盖判定 `mechanics/coverage.js` 复用模板结果并读取覆盖修正规则，均不写具体干员 ID。 |
| 展示模型 | `application/result-view.js` 的 `buildResultViewModel` | 供结果面板、手机底栏和分享图共用。`rowUnit`、`stepUnit` 按声明区分按秒与独立触发单位，`rowUnit` 识别同波追加行。展示模型不写入状态、JSON 或分享载荷。 |
| 离线核对 | `src/tools/build-skill-rules.mjs` 的 `compileSteady` | 经 `src/tools/steady-rules.mjs` 的 `applySteadyDuration`、`applySteadyStrategy` 查询 `STEADY_RULES`；未声明技能按 `observation` 默认观察窗与逐技能审核参数生成。 |

### 缺口处理与计算契约

- 简化口径无法表达时，先说明缺口、最小字段与流程影响，再决定是否增加最小能力；不自行新增原语、调度器或时间轴，也不预建后续接口。
- 计算必须声明单位（单击/单次释放/窗口/整匣）与段边界；每击、每跳、每波逐段独立结算抗性、保底与乘区，汇总仅用于次数/期望；内部不提前舍入，仅展示层格式化。结算得到的合法零（如显式次数为 0、显式零次释放或公式结果恰为 0）保留数值 `0`，不当作缺失；待填、缺条件、不适用等未定义项用 `null`/空值并以 `coverage` 指明原因，不编造为 0；覆盖状态为零直接伤害或待填时 `summary` 为空，以 `coverage` 的原因区分，不与合法零混淆。
- 依据（来源、文本指纹、假设）与生成物由离线管线产出并校验，不手改生成数据或固化数据包。稳定标识（规则/技能 `id`、效果 `effectKey`、`scope`）与显示文案（`label`/`name`）分离，改文案不得改变分组或分享语义；新脆弱规则必须显式写 `effectKey`，旧效果输入经 `normalizeEffect` 时按 `effectKey`→`name`→`source`→`'脆弱'` 回退（`name` 优先于 `source`），未经规范化的裸计划按 `effectKey`→`source`→`'脆弱'` 回退（`resolveFragileEffectKey`），`scope` 均回退 `all` 以兼容旧结果。
- 脆弱按 `(effectKey, scope)` 分组，同组取最高、异组相乘；字段名为“同名”即同键，异名或异 scope 不得合并。评审例：霍尔海雅 CCR-Y 与“手牵手”同为 `effectKey: '法术脆弱'`、`scope: 'arts'`，取最高；`AFT-Y · 法术脆弱` 或 `scope: 'all'` 属异组，相乘。
- 塔露拉 S3 口径例：普通/过载各 18 秒，80/60 帧一波，固定 30 帧/秒且不受攻速/fps 影响；首波一周期后、严格早于段尾、半程重新起算，默认 6+8 波（立即首击 7+9）；同波追加上限为普通波数×4、过载波数×12，默认 0，两阶段上限与命名不得混用。
- 独立面板与条件基数按各自边界处理：`subject` 只接受单次计算，按所填攻击力结算该独立面板自身伤害，作为独立参考；`basis` 按所选基数、原文倍率和伤害类型结算单目标伤害；独立实体技能按 `nonBody` 零直接伤害，不补算独立实体输出，也不扩成通用独立单位层。

### 当前边界

- 过载仅号角 S3、维什戴尔 S2、塔露拉 S3 按半程拆分普通/过载，不是通用过载机制或时间轴。
- 浮游单元只列首轮参考，不推算重锁、全程自爆次数或独立实体伤害。
- 展示边界：仅永续以稳定 DPS 替代主指标且不显示观察窗/总伤；单次、单段、单跳、独立次数与旧固定窗口只作明细，不冒充完整释放；`skillOutput` 仅当前数据包六星非 `normal`，`summary`/`executions` 保留；本体停攻或仅剩独立参考的技能不计计算缺口。
- 不预建后续能力；细则见[本版目标与范围规范](version-scope.md)与[伤害来源的面板依据](subject-sources.md)。

## 修改入口索引

| 改动主题 | 修改位置 | 测试选组 |
| --- | --- | --- |
| 快速配置与技能卡 | 快速卡与干员/天赋卡：`src/runtime/ui/controls.js`（`renderQuickCard`）；技能卡与条件假设区：`src/runtime/ui/skill-card.js`；快速/高级切换、事件与撤销：`src/runtime/ui/app.js`；共用字段与干员搜索：`src/runtime/ui/control-fields.js`、`src/runtime/ui/operator-combobox.js`；板块折叠：`src/runtime/ui/panel-folds.js`。字段解析与默认状态见 `src/runtime/mechanics/skills.js`、`src/runtime/state/defaults.js`。 | `npm run test:ui`；技能字段或规则变化按下方假设条目追加选组。 |
| 面板与手机底栏共用主数值 | `src/runtime/application/display-metric.js` 的 `displayMetric` 是桌面结果（`src/runtime/ui/results.js`）、手机底栏（`src/runtime/ui/result-dock.js`）、固定对比（`src/runtime/ui/workbench.js`）与分享图（`src/runtime/ui/share-image.js`）的共同主指标来源；底栏显隐在 `src/runtime/ui/app.js` 的 `syncDock`。 | `npm run test:ui`；涉及分享图时加 `npm run test:share`。 |
| 弹窗与焦点 | 详情弹窗开关、焦点/滚动快照恢复、曲线固定与还原：`src/runtime/ui/result-detail.js`；弹窗结构与动作：`src/runtime/ui/results.js`、`src/runtime/ui/app.js`；分享图弹窗：`src/runtime/ui/share-image.js`。 | `npm run test:ui`；分享图弹窗加 `npm run test:share`。 |
| 独立面板与条件基数 | 覆盖与取值：`src/runtime/mechanics/coverage.js`、`skills.js`、`skill-inputs.js`、`templates/operator.js`；面板：`src/runtime/data/prts-dataset.js`；状态与分享：`src/runtime/state/defaults.js`、`src/runtime/mechanics/share-features.js`、`src/runtime/application/share.js`；依据见[伤害来源的面板依据](subject-sources.md)。 | `npm run test:mechanics`；涉及界面/分享加 `npm run test:ui`、`npm run test:share`。 |
| 分享与本地保存 | 编解码、能力位与回读校验：`src/runtime/application/share.js`、`src/runtime/mechanics/share-features.js`、`src/runtime/mechanics/skill-assumptions.js`（`SKILL_ASSUMPTION_FEATURE`）；分享图与链接复制：`src/runtime/ui/share-image.js`、`src/runtime/ui/app.js`。 | `npm run test:share`；涉及界面时加 `npm run test:ui`。 |
| 特殊天赋 | 审核表与生成：`src/tools/talent-specials.mjs`、`src/tools/build-passives.mjs`；运行时交互特例：`src/runtime/mechanics/special-cases.js`（`SPECIAL_TALENT_RULES`）、`talent-periodic.js`、`talent-triggers.js`；条件与输入默认值：`src/runtime/mechanics/talent-inputs.js`、`condition-inputs.js`；天赋说明与界面由 `src/runtime/mechanics/passives.js`、`src/runtime/ui/controls.js` 读取。 | `npm run test:passives`；改生成数据再跑 `npm run data:check`；涉及界面或分享加 `npm run test:ui`、`npm run test:share`。 |
| 技能次数与叠层假设 | 汇总入口：`src/runtime/mechanics/skill-assumptions.js`；次数/触发：`explicit-count-inputs.js`、`extra-hit-assumptions.js`、`effective-tick-assumptions.js`；窗口/持续：`window-assumptions.js`、`oxi-wave-assumptions.js`；弹药/层数：`magazine-counter-inputs.js`；取值与辅助：`condition-inputs.js`、`assumption-helpers.js`；技能卡显示：`src/runtime/ui/skill-card.js`。 | 按口径选 `npm run test:hit`、`npm run test:duration`、`npm run test:ammo`，并跑 `npm run test:mechanics`；涉及界面/分享加对应组；改生成规则再跑 `npm run data:check`。 |
| 报告与源快照 | `npm run reports` 从离线快照生成到 `reports/`；`npm run reports:full` 额外包含两份六星报告；固有能力报告随 PRTS 同步生成。源快照：`src/tools/source/skill-inventory.json`、`src/tools/source/prts-intrinsics.js`；基线：`tests/fixtures/sixstar-release-matrix.json`；五份中间表保留在 `src/runtime/data/`。 | `npm run test:data`；发布核查变化时复算对应报告。 |
| 发布文件 | 白名单在 `src/tools/build-site.mjs`（`SITE_ENTRIES`、`SITE_EXCLUDED_PREFIXES`、`SITE_EXCLUDES`），浏览器入口 `src/runtime/ui/app.js` 的静态 import 闭包决定运行时依赖；`tests/runtime-boundary.test.mjs` 与 `tests/site-build.test.mjs` 校验完整清单、排除项与 gzip 数据表。 | `npm run test:release`（或 `npm run test:group -- release data`）；发布前按仓库约定运行 `npm run verify`。 |

## 测试与维护

```powershell
npm test                         # 全部 Node 测试
npm run docs                     # 重新生成公式与效果字段文档
npm run data:check               # 核对数据、模板与生成文档
npm run reports                  # 从离线快照生成报告到 reports/
npm run reports:full             # 额外包含两份六星报告
npm run verify                   # check、发布检查与站点构建；不含 reports:full
```

测试入口为 `tests/*.test.mjs`，覆盖计算引擎、附伤与浮游单元、技能规则与模板、天赋与模组、数据包与分享、版本回退、分享图、页面工作台、构建边界与审计。`tests/runtime-boundary.test.mjs` 静态检查公开层与运行时各层的导入方向、生成计数、发布清单和版本号一致性。

修改数据或规则后，依次检查解析结果、规则与覆盖报告、公式文档、测试和发布构建。新增或改写机制时，同时补充对应数值、边界、trace 与回退测试。
