# 模块 JSON 协议与模块替换

计算器把一次求值需要的输入整理成效果与事实。模块汇总为 `facts`、`effects` 与可选的 `damageComponents`：前两者描述面板、条件与增益，后者产生独立的附伤。

## 1. 效果（Effect）

```json
{
  "type": "attack",
  "mode": "directPct",
  "value": 0.5,
  "source": "华法琳 · 不稳定血浆"
}
```

| 字段 | 说明 |
| --- | --- |
| `type` | 效果类型，例如 `attack`、`aspd`、`fragile`、`damageIncrease` |
| `mode` | 结算方式，例如 `directPct`、`add`、`mult`、`namedMax` |
| `value` | 数值。比例用小数（`0.5` 表示 +50%），倍率用因子（`1.2` 表示 ×1.2），攻速用点数，间隔用秒 |
| `source` | 可选的人类可读来源，用于 trace 与结果分组 |
| `id` | 可选的编辑器行标识 |
| `effectKey`、`scope` | `fragile` 使用：`effectKey` 为效果名，`scope` 为 `all` / `physical` / `arts` / `true` / `elemental` |
| `groupKey` | `damageIncrease` 使用：同组相加、不同组相乘；缺省 `common`，`independent` 表示每条自成一组 |
| `primaryOnly` | 可选的继承范围标记，只作用于主击伤害，不向子段或附伤传递 |

完整的 `type × mode`、单位与说明见[效果字段参考](effect-schema.md)（由源码自动生成）。

常用效果：

| 目的 | `type` | `mode` | `value` 示例 |
| --- | --- | --- | --- |
| 攻击力 +50%（直接乘算） | `attack` | `directPct` | `0.5` |
| 攻击力 +100（直接加算） | `attack` | `directAdd` | `100` |
| 鼓舞：最终加算 +200 | `attack` | `finalAdd` | `200` |
| 攻击力提升至 120% | `attackScale` | `mult` | `1.2` |
| 同组增伤 +20% | `damageIncrease` | `add` | `0.2` |
| 攻击速度 +30 | `aspd` | `add` | `30` |
| 攻击间隔 −0.11 秒 | `interval` | `add` | `-0.11` |
| 无视 30% 防御 | `defPen` | `pct` | `0.3` |
| 目标防御 800 | `defense` | `base` | `800` |
| 脆弱 +40%（同名同作用类型取最高） | `fragile` | `namedMax` | `0.4` |
| 最终伤害降低 20%（逐来源相乘） | `damageReduction` | `final` | `0.2` |

`damageIncrease.add` 的预设来源组为 `common`（通用增伤）、`talent`（天赋/特性）、`skill`（技能）、`module`（模组/装备）、`mode`（模式）与 `independent`（每条单独成组），也可以填写自定义组名。分组是建模约定，具体 Buff 的归类按对应技能、天赋或模式规则确定。

## 2. 直接附伤（damageComponents）

直接附伤可以出现在 `offense` 模块、适配器的返回值中，或作为 `offense` 离线替换数据的一部分。直接调用 `evaluatePlan` 时同时提供主伤 `facts`。

```json
{
  "effects": [],
  "damageComponents": [
    {
      "id": "arts-extra",
      "name": "随击法伤",
      "kind": "additional",
      "damageType": "arts",
      "base": { "type": "finalAttack", "scale": 0.6 },
      "trigger": { "type": "onDamage" },
      "hits": 1
    },
    {
      "id": "true-extra",
      "name": "每轮真伤",
      "kind": "additional",
      "damageType": "true",
      "base": { "type": "fixed", "value": 500 },
      "trigger": { "type": "onAttack" },
      "hits": 1
    }
  ]
}
```

- `id` 唯一，`primary` 保留给主伤；`damageType` 为 `physical` / `arts` / `true` / `elemental`。
- `base` 使用 `{ "type": "finalAttack", "scale": 因子 }` 或 `{ "type": "fixed", "value": 抗性前数值 }`；`scale` 与 `value` 均为正数。
- `hits` 默认 1，范围 1–100；一次求值最多 64 项，外部增益与 `offense` 替换最多 30 项。
- `trigger.type`：`onHit` 按每段主命中触发；`onDamage` 只在最终主伤大于 0 的命中触发；`onAttack` 每轮触发一次。附伤只观察主攻击。
- `duration` 可选，为从窗口起点起算的有效秒数，左闭右开；单次命中模式按整个窗口有效处理。
- 附伤共享最终攻击力、通用伤害倍率、同组增伤、穿透、目标抗性、适用脆弱和减伤，独立结算后经过适配器的最终伤害钩子。它继承的效果清单由 `src/runtime/engine/inheritance.js` 统一维护。
- 有附伤时，`metrics.finalDamage` 仍是主伤单段，`hitDamage` 为首个有效主命中含随击附伤，`roundDamage` 为首轮含按轮附伤，`components` 列出每项的单次值、次数和合计；窗口总贡献读取 `totalDamage`、`dps` 与 `timeline.totals`。

## 3. 模块输出

四个内置模块的 id 为 `operator`、`skill`、`offense`、`enemy`。`operator` 与 `skill` 由本地 PRTS 选择合成，`offense` 与 `enemy` 可由离线替换数据提供。模式适配器作为额外的 `adapter:<id>` 模块参与求值。

```json
{
  "id": "skill",
  "name": "技能",
  "enabled": true,
  "facts": {
    "skillName": "过载模式",
    "damageType": "physical",
    "hitsPerAttack": 5,
    "measure": "window",
    "windowDuration": 15,
    "firstHit": "after"
  },
  "effects": [
    { "type": "attackScale", "mode": "mult", "value": 1.1, "source": "技能 · 过载模式" }
  ],
  "warnings": [],
  "notes": []
}
```

- `enabled: false` 的可选模块保留在结构化输出中，不参与结算。
- 引擎合并所有启用模块的 `facts`。干员模块提供 `operatorName`、`operatorId`、`baseAttack`、`baseInterval`、`panelNote` 等面板事实；技能模块提供 `skillName`、`skillId`、`damageType`、`hitsPerAttack`、`measure`、`windowDuration`、`firstHit`、`skillLevel`、`spCost`、`initialSp`、`spType`、`durationInfinite`、`skillDesc` 及模式所需的其他事实。
- 敌方基础值以效果表达：`defense.base`、`resistance.base`、`elementResistance.base`（EpDamageResistance）与 `elementDirectResistance.base`（EpResistance）。

界面字段与模块输出的对应关系：

| 界面输入 | 模块输出 |
| --- | --- |
| 干员、潜力、模组 | `operator.facts` 面板事实；潜力/模组攻速 → `aspd.add` |
| 技能选择、等级、技能字段 | `skill.facts` 与技能自身 `effects` |
| 技能「攻击力 +X%」 | `attack.directPct = X / 100` |
| 技能「攻击力倍率」 | `attackScale.mult` |
| 技能「每轮段数」 | `skill.facts.hitsPerAttack` |
| 技能「攻击间隔变化」 | `interval.add`（秒） |
| 技能「攻击速度 +」 | `aspd.add`（点） |
| 敌方「目标防御力」 | `defense.base` |
| 敌方「防御固定/百分比削减」 | `defense.flatReduce` / `defense.pctReduce` |
| 敌方「无视防御（固定 / %）」 | `defPen.flat` / `defPen.pct` |
| 敌方「最终减伤」 | `damageReduction.final`，每个来源独立一项并逐项相乘 |
| 敌方「元素伤害抗性」 | `elementResistance.base`（EpDamageResistance），参与当前元素伤害结算 |
| 敌方「元素抗性（EpResistance）」 | `elementDirectResistance.base`，单独计算有效值指标 |
| 敌方脆弱 | `fragile.namedMax`，带 `effectKey` 与 `scope` |
| 攻击力收益增益行 | 对应 `attack`、`attackScale`、`damageScale` 等效果，定义见 `src/runtime/state/buff-types.js` |

结果区的「结构化输出 · JSON」展示所有模块原始输出、汇总后的生效 effects、metrics 与逐条 trace。

## 4. 可选模块的离线 JSON 替换

`offense` / `enemy` 可以由程序调用 `parseModuleReplacement()` 生成替换对象，再写入 `state.moduleOverrides[id]`。替换数据覆盖对应模块的输出；`operator` / `skill` 由 PRTS 选择生成。

### 替换 JSON 的形状

```json
{
  "name": "可选：模块名",
  "description": "可选：说明",
  "effects": [
    { "type": "attack", "mode": "directPct", "value": 0.25, "source": "外部 · 攻击力 +25%" }
  ],
  "warnings": [],
  "notes": []
}
```

| 模块 id | 数据要求 | 可选内容 |
| --- | --- | --- |
| `offense` | `effects` 数组（或 JSON 直接为效果数组） | `damageComponents`（最多 30 项）；`name`、`description`、`warnings`、`notes` |
| `enemy` | `effects` 数组（或 JSON 直接为效果数组） | `name`、`description`、`warnings`、`notes` |

### 替换 `offense` 模块示例

```json
{
  "name": "外部替换示例 · 攻击力收益与倍率",
  "description": "直接替换「攻击力收益 & 倍率乘区」模块的 effects。",
  "effects": [
    {
      "type": "attack",
      "mode": "directPct",
      "value": 0.3,
      "source": "外部示例 · 攻击力 +30%"
    },
    {
      "type": "aspd",
      "mode": "add",
      "value": 20,
      "source": "外部示例 · 攻击速度 +20"
    },
    {
      "type": "damageIncrease",
      "mode": "add",
      "value": 0.1,
      "source": "外部示例 · 造成伤害 +10%"
    }
  ],
  "notes": [
    "用于演示替换攻击力收益模块。"
  ]
}
```

### 替换 `enemy` 模块示例

```json
{
  "name": "外部替换示例 · 敌方模块",
  "description": "用 effects 描述目标并替换「敌方抗性 & 增减伤」模块。",
  "effects": [
    {
      "type": "defense",
      "mode": "base",
      "value": 1000,
      "source": "外部示例 · 目标防御力 1000"
    },
    {
      "type": "resistance",
      "mode": "base",
      "value": 30,
      "source": "外部示例 · 目标法术抗性 30"
    },
    {
      "type": "fragile",
      "mode": "namedMax",
      "value": 0.25,
      "effectKey": "示例脆弱",
      "scope": "all",
      "source": "外部示例 · 脆弱 +25%"
    },
    {
      "type": "damageReduction",
      "mode": "final",
      "value": 0.1,
      "source": "外部示例 · 最终减伤 10%"
    }
  ],
  "notes": [
    "用于演示替换敌方模块。"
  ]
}
```

协议细节：

- 顶层读取 `name`、`description`、`effects`、`damageComponents`（仅 `offense`）、`warnings`、`notes`；名称与说明有长度上限。
- 每次为每个模块保留一个替换对象。`effects` 最多 200 条，无法识别的 `type`/`mode` 会跳过并记入 `warnings`。替换存在时优先于本地模块的 `enabled` 开关。
- 模块 JSON 只作为数据解析。需要函数式最终伤害处理的玩法由模式适配器实现。

编程用法：

```js
import {
  parseModuleReplacement, REPLACEABLE_MODULES, isReplaceableModule,
} from './src/runtime/engine/index.js';

const override = parseModuleReplacement('enemy', [
  { type: 'defense', mode: 'base', value: 1000 },
  { type: 'resistance', mode: 'base', value: 30 },
]);
state.moduleOverrides.enemy = override;

isReplaceableModule('operator'); // false
REPLACEABLE_MODULES.map((item) => item.id); // ['offense', 'enemy']
```

## 5. 模式适配器（adapter）

适配器负责把玩法参数转换成额外效果，并可按需提供最终伤害钩子。内置适配器位于 `src/runtime/adapters/weishu.js`：

1. `getFields(state)` 声明模式专属表单字段，例如盟约、人数、层数、装备数与条件开关。
2. `evaluate({ input, modeState, settings })` 把模式参数换算成统一 `effects`，并返回 `warnings`、`notes` 及可选 `hooks`。
3. 当前卫戍适配器返回数值效果；其他模式可以通过 `hooks.afterFinalDamage` 执行限伤、额外缩放等最终伤害后处理。

```js
export const myMode = {
  id: 'my-mode',
  name: '示例模式',
  description: '用于演示的适配器。',
  defaultFps: 30,
  defaultState: { score: 100 },
  getFields(state) {
    return [{
      key: 'score', label: '分数', type: 'number', unit: '分',
      min: 0, max: 999, hint: '按当前分数增加攻击力。',
    }];
  },
  evaluate({ modeState }) {
    return {
      effects: [{
        type: 'attack', mode: 'directPct', value: (modeState.score ?? 0) / 1000,
        source: '示例模式 · 分数加攻',
      }],
      warnings: [],
      notes: [],
      hooks: {
        afterFinalDamage: [{
          id: 'my-cap',
          label: '示例模式 · 单段限伤',
          run: (value) => (value > 500000 ? 0 : value),
          explain: (before) => `单段 ${before} ${before > 500000 ? '>' : '≤'} 500,000`,
        }],
      },
    };
  },
};
```

在 `src/runtime/adapters/index.js` 的 `ADAPTERS` 中注册后，页面模式选择、模式字段、默认帧率、提示与结构化输出会自动读取该适配器。

字段类型：

```ts
type Field =
  | { key: string; label: string; type: 'select'; options: { value: string; label: string }[]; hint?: string }
  | { key: string; label: string; type: 'number'; min?: number; max?: number; step?: number; unit?: string; hint?: string }
  | { key: string; label: string; type: 'checkbox'; hint?: string };
```

- `defaultFps` 在切换到该模式时写入 `settings.fps`。
- `getFields(state)` 根据当前模式参数动态返回字段。
- `afterFieldChange(state, key, value)` 可选，用于在切换选项时填入初始值。
- `hooks.afterFinalDamage` 中的每个钩子带 `id`、`label`、`run(value, ctx)` 与可选的 `explain(before)`。
- 模块替换与适配器同时生效：替换 `offense` / `enemy` 只替换该模块输出，适配器的效果与钩子照常参与计算，模式参数决定适配器输出。

## 6. 在其他程序中调用

引擎求值层是纯 ESM，不访问 DOM。使用状态工厂构造归一化状态后调用 `calculate()`：

```js
import {
  createInitialState, setPotentialSelection, setModuleSelection,
} from './src/runtime/state/defaults.js';
import { getOperatorById } from './src/runtime/data/prts-dataset.js';
import { calculate, calculateFromRawState } from './src/runtime/application/calculate.js';
import { weishuAdapter } from './src/runtime/adapters/weishu.js';

let state = createInitialState();
state = setPotentialSelection(state, 4);
const operator = getOperatorById(state.operator.id);
state = setModuleSelection(state, operator.modules.find((m) => m.type === 'MAR-X').id);
state.modeState.weishu = {
  ...weishuAdapter.defaultState, covenant: 'yan', count: 3, layers: 100,
};

const result = calculate(state, { adapter: weishuAdapter });
console.log(result.metrics.dps, result.trace, result.modules);
```

- 来自链接、存档或其他不可信来源的原始状态使用 `calculateFromRawState(raw, options)`，先归一化再计算。
- 可直接向 `evaluatePlan(plan, { settings })` 传入 `{ facts, effects, hooks?, warnings?, notes?, modules?, damageComponents?, skillSegments? }`。
- `state.moduleOverrides` 接受 `parseModuleReplacement()` 的返回值；直接构造 `plan.facts` 的调用可以使用任意事实来源。
- `calculate()` 返回 `metrics`、`trace`、`timeline`、`modules`、`effects`、`warnings`、`notes`、`coverage`，以及可选的 `resistanceCurve`、`scenarios`。
- 数值使用 JavaScript 双精度浮点，只在显示时格式化；帧数使用 `Math.round`。

状态结构与分享格式见[架构与扩展指南](architecture.md)，公式与边界见[公式手册](formulas.md)。
