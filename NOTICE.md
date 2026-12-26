# NOTICE · 鲨戈尔演算台来源与许可说明

## 本项目

- 鲨戈尔演算台（sh-ark-damage）的原创源代码与原创文档采用 **MIT License**，见 [LICENSE](./LICENSE)。
- 第三方游戏文本、角色名称、机制与规则文本及其整理内容，连同同人装饰，均归各自权利人，不属于 MIT 授权范围，也无授权承诺。
- 本项目是非官方、非商业的玩家工具，与上海鹰角网络科技有限公司及其关联公司无隶属或授权关系。
- 界面图标使用内联 SVG 绘制。
- `specter-peek.webp` / `specter-notes.webp` / `specter-background.webp` 是本项目以《明日方舟》幽灵鲨、归溟幽灵鲨「生而为一」立绘为参考、使用 GPT 生成的非官方同人装饰，角色权利归原权利人，无官方授权声称。

## 游戏数据

- 干员、技能、模组、潜能与天赋等基础数据来自 **PRTS Wiki**（2026-12-23 快照）及其编者，并经过字段化、清洗与规则化整理。PRTS Wiki 的署名与来源说明见 [PRTS:关于](https://prts.wiki/w/PRTS:关于)。其中可授权的整理内容按 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 提供，游戏文本及同人装饰不适用该许可。
- 仓库内 PRTS 离线原文快照（`src/tools/source/skill-inventory.json`）、数据表（`src/runtime/data/`）与测试基线（`tests/fixtures/sixstar-release-matrix.json`）中的第三方游戏原文及整理内容，权利归属与许可范围同上述 PRTS 数据：可授权的整理内容按 CC BY-NC-SA 4.0 提供，游戏原文不适用该许可，也不在 MIT 授权范围内。
- **卫戍协议**的部分规则与数值按游戏当前版本资料及公开社区资料整理。
- 仓库保存伤害计算所需的字段与规则快照。权利方如认为引用不妥，欢迎通过 issue 联系修改或移除。

## 公式与机制来源

- 通用公式与机制依据 **PRTS Wiki** 的公开页面、**NGA 玩家社区**的数值推导与实测帖，以及 **stronghold-dps**（MIT）的建模说明整理；引用来源见站点内「公式手册」页面与仓库内文档 `docs/formulas.md`。
- 卫戍协议适配器的计算依据整理在仓库内文档 `docs/weishu-act3-formulas.md`。
- 第三方社区计算器 **ArkDPS**（作者：极夜星辰（社区），<https://ark-dps.com/zh/>）仅用于 DPH 等数字对账，属社区口径参照，不是游戏实测依据。

## 运行环境

- 前端使用原生 ES Modules、CSS 与内联 SVG，没有第三方运行依赖。
- Node.js 仅用于本地预览、测试与数据整理，使用内置模块。
