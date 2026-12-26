# 参与贡献

鲨戈尔演算台（sh-ark-damage）欢迎问题反馈、数据核对和代码贡献。提交前请阅读 [README](README.md)，计算规则与数据管线见[架构与扩展指南](docs/architecture.md)和[公式手册](docs/formulas.md)。

## 提交 Issue

- 使用仓库的 Issue 模板。界面问题写明复现步骤、期望结果、实际结果与使用环境；伤害计算或数据问题写明干员、技能、等级、专精、潜能、模组、模式、参数与目标条件，以及当前结果、期望结果和依据。
- 一个 Issue 聚焦一个主题，提交前先搜索已有 Issue。
- 计算结果请区分实际验证与公式推导或资料核对，引用公开资料时附 PRTS 页面及修订号。
- 可附 `#cfg=` 分享链接、导出 JSON 或截图，提交前移除不愿公开的信息；截图附在 Issue 或 PR 描述中，不放入仓库文件。

## 本地开发与测试

需要 Node.js 20 或更高版本，无需安装依赖。修改数据或规则后重新运行对应生成脚本，不手改生成产物。

按影响面选组测试，测试时机与分组见 [README 本地开发](README.md#本地开发)；跨组可用 `npm run test:group -- <组名...>`。分组命令启动时会检查 `src/tools/test-groups.mjs`，新增 `tests/*.test.mjs` 须登记到 `TEST_GROUPS`。

`npm run reports:full` 会生成常规报告，并额外产出两份六星报告：六星技能输出口径（`sixstar-skill-output.md`）与六星发布核查（`sixstar-release-matrix.md` 和 `.json`）。`tests/fixtures/` 下的发布矩阵 JSON 与技能输出 SHA256 作为独立基线留存，用于核对报告数值；其中技能输出摘要按 UTF-8 编码、LF 换行的报告文本计算，计算时排除以 `APP` 开头、含更新命令的独立版本说明行，其余正文与空行保持不变。报告数值与基线出现差异时先人工检查，确认是预期的数据或规则变化后再更新基线，不要直接覆盖。

| 改动主题 | 建议选组 |
| --- | --- |
| 快速配置与技能卡 | `npm run test:ui` |
| 面板与手机底栏共用主数值、弹窗与焦点 | `npm run test:ui`，涉及分享图加 `npm run test:share` |
| 分享与本地保存 | `npm run test:share`，涉及界面加 `npm run test:ui` |
| 特殊天赋 | `npm run test:passives`，改生成数据再跑 `npm run data:check` |
| 技能次数与叠层假设 | 按口径 `npm run test:hit`、`npm run test:duration` 或 `npm run test:ammo`，并跑 `npm run test:mechanics` |
| 发布文件与构建 | `npm run test:release` |

## 核心架构约束

- 改动范围最小，符合 `docs/version-scope.md`，不擅自扩展计算范围或引擎能力。
- `src/runtime/` 是浏览器实际加载的代码，不导入 `src/tools/`；`src/public/` 只放运行时与工具共用的纯常量、字段默认值和模板标识。
- `src/tools/` 是离线抓取、生成、校验与构建工具，生成数据不要手改。
- 公开 PRTS 转换只提取面板、字段、描述文本与结构化信号等事实，不自动判断机制；机制判定、简化假设与校正项由离线审核或显式规则给出，无法确定的内容保留待核实标记，不编造来源。
- 分类与输出声明放 `mechanics/rules/` 且只依赖 consts 与公开契约；通用公式与安全上限放 `engine/`，装配放 `application/registries/` 与 `application/factories/`；UI、state、application、通用模板与工具流程不新增身份判断。
- 展示模型只读消费计算结果，不写入状态、JSON 或分享载荷；输入变更仅刷新声明依赖字段，保留其他手调值。
- 注册表与工厂启动时完成校验并同步安装，初始化后只读且拒绝重复注册；共享接口与旧字段回退保持兼容。
- 五份编译中间表位于 `src/runtime/data/`，分别是 `prts-operators.js`、`skill-fields.generated.js`、`skill-rules.generated.js`、`passives.generated.js`、`mechanics.generated.js`。
- 修改数据版本时在 `src/runtime/data/versions.js` 更新 `GAME_DATA_UPDATE_DATE` 并重置 `DATASET_REVISION`（同日修订增加修订号），`DATASET_VERSION` 自动派生；生成新的版本目录与索引，不修改已固化的历史版本目录。
- `src/tools/source/skill-inventory.json` 保存全等级技能原文索引，`src/tools/source/prts-intrinsics.js` 保存构建侧原文快照。

## 代码风格与评审

- 源码使用原生 ESM，两空格缩进，保留分号，字符串优先单引号，能用 `const` 时不用 `let`。
- 标识符用 `camelCase`，类与错误用 `PascalCase`，模块级常量、冻结注册表与枚举键用 `UPPER_SNAKE_CASE`，文件、目录与模板 ID 域内段用 `kebab-case`；数据字段、既有导出与稳定标识沿用原名，不为统一风格改名。
- 命名体现用途与单位，时间、倍率、百分比写入名称或字段说明，布尔值用 `is`、`has`、`can` 等肯定式前缀。
- 一个文件聚焦单一职责，导出面保持最小；优先提前返回，减少嵌套。
- 注释解释原因、依据与假设，不重复代码字面；错误信息给出可定位的对象、字段、取值或条件。
- 禁止顺手格式化全库或改动无关文件，需要统一格式时另立专门改动。
- 公共接口、字段含义、状态与分享结构保持兼容；确需变更时补兼容或迁移处理。
- 数据、公式与引用遵守 [NOTICE.md](NOTICE.md)。PRTS Wiki 可授权的整理内容按 CC BY-NC-SA 4.0 提供，新增来源应可公开核对，并保留原有署名与许可说明。

## 提交与评审

1. 从 `main` 新建分支，一个 PR 聚焦一个主题，关联 Issue 并说明改动内容与影响范围。
2. 使用仓库的 PR 模板；计算、数据或规则变更可使用 `.github/PULL_REQUEST_TEMPLATE/calculation.md`。
3. 新增或修正技能、天赋、模组、公式或战斗规则时同步补充回归测试，并更新受影响的规则数据、覆盖报告和文档。
4. 涉及数据或规则的 PR 至少通过 `npm run data:check` 与相关测试。
5. 界面改动在桌面与窄屏宽度下检查，写明实际验证的浏览器、设备与关键操作；分享、导出或存档改动覆盖往返与兼容场景。
6. 不要提交 `.cache/`、`dist/`、`.tmp/`、`reports/`、日志、私有路径或未授权素材。
7. 提交信息建议使用 `feat:`、`fix:`、`docs:`、`chore:` 等前缀；计算讨论附带配置、实际结果、期望结果与依据。
8. 评审意见处理完成并确认检查通过后由维护者合并，合并前保持改动集中、描述与验证结果最新。
