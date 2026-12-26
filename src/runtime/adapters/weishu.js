import { fmt, num } from '../engine/format.js';
import { covenants as WEISHU_COVENANTS, report } from '../data/covenants.js';
export { WEISHU_COVENANTS };

const conditional = {
  sargon: { key: 'activeCasts', label: '尚未过期的开技次数', type: 'number', min: 0, max: 25, step: 1, initial: 1 },
  aegir: { key: 'absorbedAtk', label: '吞噬获得的基础攻击力总和', type: 'number', min: 0, step: 1, initial: 0 },
  kazimierz: { key: 'deployments', label: '激活后部署次数', type: 'number', min: 0, step: 1, initial: 1 },
  raid: { key: 'raiding', label: '当前干员处于突袭再部署期间', type: 'checkbox', initial: false },
  defender: { key: 'isElite', label: '当前协防干员为精锐', type: 'checkbox', initial: false },
};
const KJERAG_TARGET = {
  key: 'targetCold',
  label: '目标处于寒冷或冻结状态',
  type: 'checkbox',
  hint: '勾选后按谢拉格 (135 + 层数)% 伤害倍率；普通目标按 125% 计算；寒冷或冻结状态由本勾选输入。',
};
const usesLayers = id => !['solo', 'elite', 'defender', 'aegir'].includes(id);

function n(value, fallback = 0) {
  const v = num(value, fallback);
  return Number.isFinite(v) ? v : fallback;
}

const single = {
  id: 'weishu',
  name: '卫戍协议 · 盟约',
  tagline: 'STRONGHOLD PROTOCOL',
  description: '计入盟约提供的攻击力、攻速、穿透与最终伤害。',
  source: report,
  defaultFps: 20,
  defaultState: {
    covenant: 'none',
    count: 0,
    layers: 0,
    normalEquip: 0,
    advancedEquip: 0,
  },

  fieldDefaults(state) {
    const field = conditional[state?.covenant];
    return field ? { [field.key]: field.initial } : {};
  },

  getFields(state) {
    const s = { ...single.defaultState, ...(state || {}) };
    const covenant = Object.hasOwn(WEISHU_COVENANTS, s.covenant) ? s.covenant : 'none';
    const fields = [
      {
        key: 'covenant',
        label: '盟约 · 规程（year#1）',
        type: 'select',
        options: [
          { value: 'none', label: '无（仅按干员本体计算）' },
          ...Object.entries(WEISHU_COVENANTS).map(([value, meta]) => ({
            value,
            label: `${meta.label}（${meta.activate} 人${meta.calc ? '' : ' · 仅供查阅'}）`,
          })),
        ],
        hint: '假定当前干员能享受所选盟约效果，且站位与触发条件已满足；干员所属盟约由填写者确认。',
      },
    ];
    if (covenant !== 'none') {
      const c = WEISHU_COVENANTS[covenant];
      fields[0].hint = `${c.group} · ${c.formula}。${c.detail} ${c.calc || '仅供查阅。'}`;
    }
    if (WEISHU_COVENANTS[covenant]?.calc) {
      const meta = WEISHU_COVENANTS[covenant];
      fields.push({
        key: 'count',
        label: covenant === 'solo' ? '在场独行干员种数（按名称）' : covenant === 'elite' ? '在场精锐人数（含同名）' : '在场盟约干员人数（不同名）',
        type: 'number',
        min: 0,
        max: 12,
        step: 1,
        unit: '人',
        hint: `激活门槛：${meta.activate} 人。假定当前干员符合受益条件。`,
      });
      if (conditional[covenant]) fields.push(conditional[covenant]);
      if (usesLayers(covenant)) {
        fields.push({
          key: 'layers',
          label: '盟约层数',
          type: 'number',
          min: 0,
          max: 999,
          step: 1,
          unit: '层',
          hint: '填写永久层与临时层的总和。',
        });
      }
      if (covenant === 'kjerag') {
        fields.push({ ...KJERAG_TARGET, value: s.targetCold === true });
      }
      if (covenant === 'victoria') {
        fields.push(
          {
            key: 'normalEquip',
            label: '普通装备数',
            type: 'number',
            min: 0,
            max: 8,
            step: 1,
            unit: '件',
            hint: '3 人基础效果仅对携带装备的干员生效；6 人进阶每件普通装备攻击力 +40%。',
          },
          {
            key: 'advancedEquip',
            label: '进阶装备数',
            type: 'number',
            min: 0,
            max: 8,
            step: 1,
            unit: '件',
            hint: '6 人进阶每件进阶装备按攻击力 +80% 计。',
          },
        );
      }
    }
    return fields;
  },

  /** 选中盟约时填入一组合适的演示初值，用户仍可修改。 */
  afterFieldChange(state, key, value) {
    if (key !== 'covenant') return state;
    const base = { ...single.defaultState };
    if (value === 'none' || !Object.hasOwn(WEISHU_COVENANTS, value)) {
      return base;
    }
    const meta = WEISHU_COVENANTS[value];
    return {
      ...base,
      ...single.fieldDefaults({ covenant: value }),
      covenant: value,
      count: meta.activate,
      layers: meta.calc && usesLayers(value) ? 100 : 0,
      normalEquip: value === 'victoria' ? 1 : 0,
      advancedEquip: 0,
    };
  },

  evaluate(ctx) {
    const s = { ...single.defaultState, ...(ctx.modeState || {}) };
    const effects = [];
    const damageComponents = [];
    const warnings = [];
    const notes = [];
    const covenant = Object.hasOwn(WEISHU_COVENANTS, s.covenant) ? s.covenant : 'none';
    const count = Math.max(0, Math.floor(n(s.count)));
    const layers = Math.max(0, n(s.layers));

    const needCount = (target, label) => {
      if (count >= target) return true;
      warnings.push(`【${label}】需要至少 ${target} 名在场干员才激活；当前填 ${count}，加成按 0 计。`);
      return false;
    };

    const rule = WEISHU_COVENANTS[covenant];
    if (rule && !rule.calc) warnings.push(`【${rule.label}】仅供查阅。`);
    const add = (type, mode, value, detail) => effects.push({ type, mode, value, source: `卫戍 · ${rule.label}（${detail}）` });
    switch (covenant) {
      case 'arcane': {
        if (!needCount(2, rule.label)) break;
        damageComponents.push({ id: 'weishu-arcane', name: '奥术', kind: 'additional', damageType: 'arts',
          base: { ref: 'finalAtk', scale: (20 + 0.4 * layers) / 100 }, trigger: { type: 'onDamage' }, hits: 1 });
        if (count >= 3) warnings.push('奥术按直接附伤计入总伤；按当前有效法抗结算。');
        break;
      }
      case 'sargon':
      case 'kjerag':
      case 'aegir':
      case 'siracusa':
      case 'kazimierz':
      case 'raid':
      case 'defender':
      case 'elite': {
        if (!needCount(rule.activate, rule.label)) break;
        notes.push(`【${rule.label}】${rule.calc}`);
        if (covenant === 'sargon') {
          const casts = Math.min(25, Math.max(0, Math.floor(n(s.activeCasts))));
          add('aspd', 'add', 12 * casts, `${casts} 次有效开技`);
          warnings.push(`萨尔贡按攻速加成持续有效估算，每次持续 ${fmt(5 + 0.22 * layers)} 秒。`);
        } else if (covenant === 'kjerag') {
          const cold = s.targetCold === true;
          add('damageScale', 'mult', cold ? (135 + layers) / 100 : 1.25, cold ? '寒冷/冻结目标' : '普通目标');
          notes.push(cold
            ? `【谢拉格】当前按寒冷/冻结目标结算：伤害倍率 (135 + ${fmt(layers)})% = ${fmt(135 + layers)}%。`
            : '【谢拉格】当前按普通目标结算为 125%；目标处于寒冷或冻结时请勾选对应状态。');
        } else if (covenant === 'aegir') {
          add('attack', 'finalAdd', Math.max(0, n(s.absorbedAtk)), '吞噬');
        } else if (covenant === 'siracusa') {
          add('aspd', 'add', 25 + 0.8 * layers, `${layers} 层`);
          warnings.push(`叙拉古按部署后 ${fmt(32 + 0.4 * layers)} 秒内的攻速估算，并假定整个窗口内维持。`);
        } else if (covenant === 'kazimierz') {
          const deployments = Math.max(0, Math.floor(n(s.deployments)));
          add('attack', 'directPct', Math.min(20 * deployments, 50 + layers) / 100, `${deployments} 次部署`);
          if (count >= 6) {
            damageComponents.push({ id: 'weishu-kazimierz', name: '卡西米尔', kind: 'additional', damageType: 'true',
              base: { ref: 'finalAtk', scale: 0.65 }, trigger: { type: 'onHit' }, hits: 1, duration: 30 });
            notes.push('卡西米尔 65% 真伤仅在开技或部署后前 30 秒计入，单段模式假定处于生效期；按独立附伤通用乘区结算，是否受该倍率影响尚待确认。');
          }
        } else if (covenant === 'raid') {
          if (s.raiding) add('attack', 'directPct', (25 + layers) / 100, '突袭期间');
          if (layers >= 50) add('aspd', 'add', 50, '全员加速');
        } else if (covenant === 'defender') {
          add('damageScale', 'mult', s.isElite ? 1.4 : 1.2, s.isElite ? '精锐' : '普通');
        } else add('attack', 'directPct', 0.3, '精锐');
        break;
      }
      case 'yan': {
        if (needCount(3, '炎')) {
          effects.push({
            type: 'attack',
            mode: 'directPct',
            value: (23 + 0.9 * layers) / 100,
            source: `卫戍 · 炎（${layers} 层）`,
          });
          if (count >= 6) {
            damageComponents.push({
              id: 'weishu-yan',
              name: '炎 · 6 人随机元素附伤',
              kind: 'additional',
              damageType: 'elemental',
              base: { ref: 'finalAtk', scale: 0.06 },
              trigger: { type: 'onAttack' },
              hits: 1,
            });
            notes.push('【炎】6 人进阶每次攻击额外结算一段 6% 攻击力随机元素附伤。');
          } else {
            notes.push('【炎】当前按 3 人基础效果计入攻击力；6 人进阶的 6% 随机元素附伤在 6 人时生效。');
          }
        }
        break;
      }
      case 'victoria': {
        if (needCount(3, '维多利亚')) {
          const normalEquip = Math.max(0, Math.floor(n(s.normalEquip)));
          const advancedEquip = Math.max(0, Math.floor(n(s.advancedEquip)));
          const totalEquip = normalEquip + advancedEquip;
          if (totalEquip > 0) {
            effects.push({
              type: 'damageScale',
              mode: 'mult',
              value: (125 + 0.8 * layers) / 100,
              source: `卫戍 · 维多利亚（${layers} 层，携带 ${totalEquip} 件装备）`,
            });
          } else {
            warnings.push('【维多利亚】3 人基础效果只对携带装备的干员生效；当前装备数为 0，伤害倍率按 1 计。');
          }
          if (count >= 6) {
            const attackPct = (normalEquip * 40 + advancedEquip * 80) / 100;
            if (attackPct > 0) {
              effects.push({
                type: 'attack',
                mode: 'directPct',
                value: attackPct,
                source: `卫戍 · 维多利亚 6 人进阶（普通 ${normalEquip} 件 / 进阶 ${advancedEquip} 件）`,
              });
            }
            notes.push('【维多利亚】6 人进阶已按「普通装备 +40% / 进阶装备 +80% 攻击力」计入。');
          }
        }
        break;
      }
      case 'ursus': {
        if (needCount(3, '乌萨斯')) {
          effects.push({
            type: 'attack',
            mode: 'directPct',
            value: (35 + 0.75 * layers) / 100,
            source: `卫戍 · 乌萨斯（${layers} 层）`,
          });
          notes.push('【乌萨斯】已按 3 人基础效果计入攻击力。');
        }
        break;
      }
      case 'leithania': {
        if (needCount(3, '莱塔尼亚')) {
          effects.push({
            type: 'attack',
            mode: 'directPct',
            value: (30 + layers) / 100,
            source: `卫戍 · 莱塔尼亚（${layers} 层）`,
          });
          notes.push('【莱塔尼亚】已按 3 人基础效果计入攻击力。');
        }
        break;
      }
      case 'precision': {
        if (needCount(2, '精准')) {
          effects.push({
            type: 'attack',
            mode: 'directPct',
            value: (10 + 1.2 * layers) / 100,
            source: `卫戍 · 精准（${layers} 层）`,
          });
          if (count >= 3) {
            effects.push(
              { type: 'defPen', mode: 'pct', value: 0.3, source: '卫戍 · 精准 3 人进阶（无视 30% 防御）' },
              { type: 'resPen', mode: 'pct', value: 0.3, source: '卫戍 · 精准 3 人进阶（无视 30% 法抗）' },
            );
            notes.push('【精准】3 人进阶已计入 30% 无视防御 / 法抗（假定当前干员为精准干员或远程位/全部位干员）。');
          }
        }
        break;
      }
      case 'agile': {
        if (needCount(2, '灵巧')) {
          effects.push({
            type: 'aspd',
            mode: 'add',
            value: 10 + layers,
            source: `卫戍 · 灵巧（${layers} 层）`,
          });
          notes.push('【灵巧】已计入攻击速度 +(10 + 层数)；假定当前干员为灵巧干员或位于其周围 4 格内（≥40 层为 8 格）。');
        }
        break;
      }
      case 'solo': {
        if (count === 1) {
          effects.push({
            type: 'attack',
            mode: 'directPct',
            value: 0.6,
            source: '卫戍 · 独行（场上恰好 1 名）',
          });
          notes.push('【独行】已按场上恰好 1 种【独行】干员计入攻击力 +60%。');
        } else {
          warnings.push('【独行】在场上恰好 1 种【独行】干员时生效；当前填 ' + count + ' 人，攻击力加成按 0 计。');
        }
        break;
      }
      default:
        break;
    }

    return { effects, damageComponents, warnings, notes };
  },
};

// Keep legacy single selections readable. The first edit in the new form promotes them to rows.
function rowsOf(state) {
  if (Array.isArray(state.rows)) return state.rows;
  if (!Object.hasOwn(WEISHU_COVENANTS, state.covenant)) return [];
  const row = { ...state };
  return [{ ...row, enabled: true, temporary: 0 }];
}

function rowFields(row) {
  const fields = single.getFields(row).slice(1);
  const index = fields.findIndex(f => f.key === 'layers');
  if (index >= 0) {
    fields[index] = { ...fields[index], label: '永久层数', hint: '' };
    fields.splice(index + 1, 0, { ...fields[index], key: 'temporary', label: '临时层数' });
  }
  return fields;
}

function cleanRows(rows) {
  const result = [];
  const seen = new Set();
  for (const row of rows.slice(0, Object.keys(WEISHU_COVENANTS).length)) {
    const id = row?.covenant;
    if (typeof id !== 'string' || !Object.hasOwn(WEISHU_COVENANTS, id) || seen.has(id)) continue;
    seen.add(id);
    const clean = single.afterFieldChange(single.defaultState, 'covenant', id);
    clean.enabled = row.enabled !== false;
    clean.temporary = 0;
    for (const f of rowFields(clean)) {
      const value = row[f.key] ?? clean[f.key];
      if (f.key === 'targetCold') {
        if (value === true) clean[f.key] = true;
        else delete clean[f.key];
        continue;
      }
      clean[f.key] = f.type === 'checkbox' ? value === true : Math.min(f.max ?? 10000000, Math.max(0, Math.floor(n(value))));
    }
    result.push(clean);
  }
  return result;
}

export const weishuAdapter = {
  ...single,
  edition: '规程 · V3_1 / year#1',
  fieldHint: '可叠加多个盟约。请只启用当前干员能享受的效果。',
  normalizeExtras(state) {
    if (Array.isArray(state.rows)) return { rows: cleanRows(state.rows) };
    return state.covenant === 'kjerag' && state.targetCold === true ? { targetCold: true } : {};
  },
  validState(state) {
    if (state.rows !== undefined) return state.covenant === 'none' && Array.isArray(state.rows);
    return state.covenant === 'none' || Object.hasOwn(WEISHU_COVENANTS, state.covenant);
  },
  requiredFeatures(state = {}) {
    const rows = rowsOf(state);
    const flags = state.rows?.length ? ['weishu-combo'] : [];
    if (rows.some(r => r.covenant === 'kjerag' && r.targetCold === true)) flags.push('weishu-kjerag-target-v1');
    if (rows.some(r => r.covenant === 'arcane' || (r.covenant === 'kazimierz' && r.count >= 6))) flags.push('direct-damage');
    return flags;
  },
  features: ['weishu-combo', 'weishu-kjerag-target-v1'],
  summary(state) {
    return rowsOf(state).filter(row => row.enabled).map(row => {
      const meta = WEISHU_COVENANTS[row.covenant];
      if (!meta.calc) return `${meta.label}（仅供查阅）`;
      const layers = usesLayers(row.covenant) ? ` ${n(row.layers) + n(row.temporary)}层` : '';
      const target = row.covenant === 'kjerag' && row.targetCold === true ? ' · 寒冷/冻结目标' : '';
      return `${meta.label} ${row.count}人${layers}${target}`;
    }).join('、');
  },
  getFields(state = {}) {
    const rows = rowsOf(state);
    const [picker] = single.getFields({});
    picker.key = 'add';
    picker.label = `添加盟约 · 已选 ${rows.length}`;
    picker.value = 'none';
    picker.options = picker.options.filter(o => !rows.some(row => row.covenant === o.value));
    picker.options[0].label = '选择要添加的盟约…';
    picker.hint = '各盟约分别填写人数和层数；参与伤害计算的条目计入对应效果，标注“仅供查阅”的条目仅展示规则。';
    const fields = [picker];
    for (const row of rows) {
      const id = row.covenant;
      const rule = WEISHU_COVENANTS[id];
      fields.push({ type: 'group', key: id, label: rule.label, hint: `${rule.formula}。${rule.detail} ${rule.calc || '仅供查阅。'}`,
        fields: [
          ...(rule.calc ? [{ key: `${id}:enabled`, type: 'checkbox', label: '启用', value: row.enabled }] : []),
          { key: `${id}:remove`, type: 'button', label: '移除' },
          ...(row.enabled ? rowFields(row).map(f => ({ ...f, key: `${id}:${f.key}`,
            value: f.type === 'checkbox' ? row[f.key] === true : row[f.key] })) : []),
        ] });
    }
    return fields;
  },
  afterFieldChange(state, key, value) {
    if (key === 'covenant') return single.afterFieldChange(state, key, value);
    if (key === 'bossCap') return state; // 旧界面事件：限伤已移除，保留无操作兼容。
    let rows = rowsOf(state);
    if (key === 'add') {
      if (!Object.hasOwn(WEISHU_COVENANTS, value) || rows.some(row => row.covenant === value)) return state;
      rows = [...rows, { covenant: value }];
    } else {
      const [id, field] = key.split(':');
      rows = field === 'remove' ? rows.filter(row => row.covenant !== id)
        : rows.map(row => row.covenant === id ? { ...row, [field]: value } : row);
    }
    const base = { ...single.defaultState };
    return rows.length ? { ...base, rows: cleanRows(rows) } : base;
  },
  evaluate(ctx) {
    const state = ctx.modeState ?? {};
    if (!Array.isArray(state.rows)) return single.evaluate(ctx);
    // Global rules run once, even if several covenants are active.
    const output = single.evaluate({ modeState: {} });
    for (const row of cleanRows(state.rows)) {
      if (!row.enabled) continue;
      const evaluated = single.evaluate({ modeState: { ...row, layers: row.layers + row.temporary } });
      for (const key of ['effects', 'damageComponents', 'warnings', 'notes']) output[key].push(...evaluated[key]);
    }
    return output;
  },
};
