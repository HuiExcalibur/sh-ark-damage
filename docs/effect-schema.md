# 效果 JSON 字段参考（自动生成）

> 本文件由 `npm run docs` 从 `src/runtime/engine/effect-schema.js` 自动生成，请勿手改。

一条效果（Effect）的通用字段：

```json
{
  "type": "attack",
  "mode": "directPct",
  "value": 0.5,
  "source": "华法琳 · 不稳定血浆",
  "id": "可选，供 UI 追踪"
}
```

- `type`：效果类型（增益类型）。
- `mode`：结算方式（增益方式）。
- `value`：数值（增益数值）。**百分比/比例用小数，倍率用因子，攻速用点，间隔用秒**；除非该 mode 的说明另有注明。
- `source`：人类可读的来源标签，展示在对应阶段。内部附伤的局部穿防必须注明来源，外部输入不得注入。
- `fragile` 额外需要 `effectKey`（效果名，同名取最高）与 `scope`（`all` / `physical` / `arts` / `true` / `elemental`）。
- `damageIncrease` 可带 `groupKey`；缺省为 `common`，`independent` 表示每条各自成组。

## type × mode 总表

| type | mode | 说明 | 单位 / 示例 |
| --- | --- | --- | --- |
| `attack` | `directAdd` | 攻击力 · 直接加算：加到基础攻击力上 | 点 |
| `attack` | `directPct` | 攻击力 · 直接乘算：与同类相加，例如 0.5 = 攻击力 +50% | 比例（0.5 = +50%） |
| `attack` | `finalAdd` | 攻击力 · 最终加算：直接乘算后加上的固定攻击（鼓舞） | 点 |
| `attack` | `finalMult` | 攻击力 · 最终乘算：因子相乘；负因子按 +1 修正 | 倍率因子（1.2 = ×1.2） |
| `attackScale` | `mult` | 攻击力倍率 · 倍率提升（乘算）：多个来源逐次相乘，合并后下限 0 | 倍率因子（1.2 = ×1.2） |
| `attackAddition` | `add` | 原生附加攻击 · 加算：攻击倍率为 0 时不生效，例如 +100 点 | 点 |
| `flatDamage` | `add` | 工具固定基数 · 固定基数：直接加入基本伤害，不经过原生攻击倍率门控 | 点 |
| `damageScale` | `mult` | 伤害倍率 · 倍率提升（乘算）：多个来源相乘 | 倍率因子（1.2 = ×1.2） |
| `damageIncrease` | `add` | 同组增伤（工具分组） · 组内加算：同 groupKey 相加后 ×(1 + 组内和)；0.2 = +20%，不同组相乘 | 比例（0.5 = +50%） |
| `aspd` | `add` | 攻击速度 · 加算：例如 15 = 攻击速度 +15 | 攻速点 |
| `interval` | `add` | 攻击间隔变化 · 加算：例如 -0.11 = 间隔缩短 0.11 秒 | 秒 |
| `interval` | `directPct` | 攻击间隔变化 · 直接乘算：同类相加，例如 -0.6 = 间隔缩短 60% | 比例（0.5 = +50%） |
| `interval` | `finalMult` | 攻击间隔变化 · 最终乘算：独立相乘，例如 0.6 = 间隔变为 60% | 倍率因子（1.2 = ×1.2） |
| `defPen` | `flat` | 防御穿透 · 固定穿透：先减固定穿透，再乘 (1 − 百分比穿透) | 点 |
| `defPen` | `pct` | 防御穿透 · 百分比穿透：0.3 = 30% 穿透 | 比例（0.5 = +50%） |
| `resPen` | `flat` | 法抗穿透 · 固定穿透：先减固定穿透，再乘 (1 − 百分比穿透) | 点 |
| `resPen` | `pct` | 法抗穿透 · 百分比穿透：0.3 = 30% 穿透 | 比例（0.5 = +50%） |
| `defense` | `base` | 目标防御力 · 基础值：目标面板防御力；多个模块会相加 | 点 |
| `defense` | `flatReduce` | 目标防御力 · 固定削减：先减固定削减 | 点 |
| `defense` | `pctReduce` | 目标防御力 · 百分比削减：再乘 (1 − 削减比例) | 比例（0.5 = +50%） |
| `resistance` | `base` | 目标法术抗性 · 基础值：0–100 的目标面板法抗 | 点 |
| `resistance` | `flatReduce` | 目标法术抗性 · 固定削减：先减固定削减 | 点 |
| `resistance` | `pctReduce` | 目标法术抗性 · 百分比削减：再乘 (1 − 削减比例) | 比例（0.5 = +50%） |
| `elementResistance` | `base` | 目标元素伤害抗性（EpDamageResistance） · 基础值：对应原生 EpDamageResistance | 点 |
| `elementResistance` | `flatReduce` | 目标元素伤害抗性（EpDamageResistance） · 固定削减：固定削减 | 点 |
| `elementResistance` | `pctReduce` | 目标元素伤害抗性（EpDamageResistance） · 百分比削减：百分比削减 | 比例（0.5 = +50%） |
| `elementDirectResistance` | `base` | 目标元素抗性（EpResistance） · 基础值：对应原生 EpResistance，不参与当前元素伤害主路径 | 点 |
| `elementDirectResistance` | `flatReduce` | 目标元素抗性（EpResistance） · 固定削减：固定削减 | 点 |
| `elementDirectResistance` | `pctReduce` | 目标元素抗性（EpResistance） · 百分比削减：百分比削减 | 比例（0.5 = +50%） |
| `fragile` | `namedMax` | 脆弱 / 受伤提升 · 同名取最高，异名相乘（工具约定）：0.4 = 受到伤害 +40%；需提供 effectKey 与 scope；不是已确认的原生通用规则 | 比例（0.5 = +50%） |
| `damageReduction` | `final` | 目标最终减伤 · 逐来源最终乘区：0.2 = 该来源使伤害 −20%；多来源连乘 | 比例（0.5 = +50%） |

## 使用说明

- 同名加法的规则按效果分别定义：`damageIncrease` 仅在同一 `groupKey` 内相加、不同组相乘；`damageReduction` 每个效果是独立来源，逐项相乘。
- `attackScale` 逐次相乘并在每步合并后下限 0；`damageScale` 是独立倍率乘积。不要把属性最终乘算的 `f + 1` 负因子规则套到这些伤害节点上。
- 具体聚合规则见 `src/runtime/engine/calculator.js` 与 `docs/architecture.md`。
- 需要支持新效果时：先在 `effect-schema.js` 添加 type/mode 与说明，再在 `calculator.js` 的对应阶段消费它，并补一条单元测试。

### 增伤来源组预设（工具约定）

- `common` · 通用增伤组：同组相加；与天赋、技能、模组等来源组相乘。
- `talent` · 天赋/特性组：同组相加，用于天赋、分支特性等天赋来源。
- `skill` · 技能增伤组：同组相加，用于技能自身提供的增伤。
- `module` · 模组/装备组：同组相加，用于模组、装备或藏品提供的增伤。
- `mode` · 模式增伤组：同组相加，用于玩法模式提供的增伤。
- `independent` · 独立（每行相乘）：每一条效果各自成为一个增伤组，逐行相乘。
