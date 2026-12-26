/**
 * Reviewed talent special cases. Each entry is compiled against every PRTS
 * talent variant (level, module, potential) by src/tools/build-passives.mjs.
 * Only effects that can be separated from the single-target damage model are
 * registered here; everything else remains explicitly unmodeled in the UI.
 */

const number = (text, pattern, label) => {
  const match = pattern.exec(text);
  if (!match) throw Error(`${label}：无法从原文解析数值（${text.slice(0, 80)}）`);
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value < 0) throw Error(`${label}：数值异常`);
  return value;
};
const optionalNumber = (text, pattern) => {
  const match = pattern.exec(text);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value >= 0 ? value : null;
};
const checkbox = (key, label, hint = '') => ({ type: 'checkbox', key, label, hint });
const layers = (key, label, hint = '', unit = '层') => ({ type: 'number', key, label, hint, unit, min: 0, step: 1, default: 0 });
const select = (key, label, options, hint = '') => ({
  type: 'select', key, label, hint,
  options: options.map(([value, optionLabel]) => ({ value, label: optionLabel })),
  default: options.at(-1)[0],
  conservative: options[0][0],
});

const attackPct = (value, name, perLayer = false) => ({
  type: 'attack', mode: 'directPct', value: value / 100,
  source: `${name} · 攻击力 +${value}%${perLayer ? '/层' : ''}`,
});
const attackFlat = (value, name, perLayer = false) => ({
  type: 'attack', mode: 'directAdd', value,
  source: `${name} · 攻击力 +${value} 点${perLayer ? '/层' : ''}`,
});
const aspdAdd = (value, name, perLayer = false) => ({
  type: 'aspd', mode: 'add', value,
  source: `${name} · 攻击速度 +${value}${perLayer ? '/层' : ''}`,
});
const defPenPct = (value, name, perLayer = false) => ({
  type: 'defPen', mode: 'pct', value: value / 100,
  source: `${name} · 无视防御 ${value}%${perLayer ? '/层' : ''}`,
});
const defPenFlat = (value, name, perLayer = false) => ({
  type: 'defPen', mode: 'flat', value,
  source: `${name} · 无视防御 ${value}${perLayer ? '/层' : ''}`,
});
const defenseReducePct = (value, name) => ({
  type: 'defense', mode: 'pctReduce', value: value / 100,
  source: `${name} · 目标防御力 -${value}%`,
});
const resistanceReducePct = (value, name) => ({
  type: 'resistance', mode: 'pctReduce', value: value / 100,
  source: `${name} · 目标法术抗性 -${value}%`,
});
const fragilePct = (value, scope, name) => ({
  type: 'fragile', mode: 'namedMax', value: value / 100, scope, effectKey: name,
  source: `${name} · ${scope === 'arts' ? '法术' : scope === 'physical' ? '物理' : '全类型'}脆弱 +${value}%`,
});
const damageScalePct = (value, name, damageType, perLayer = false) => ({
  type: 'damageScale', mode: 'mult', value: perLayer ? value / 100 : 1 + value / 100,
  ...(damageType ? { skillDamageType: damageType } : {}),
  source: `${name} · ${damageType === 'physical' ? '物理' : damageType === 'arts' ? '法术' : ''}伤害 +${value}%${perLayer ? '/层' : ''}`,
});
const attackScalePct = (value, name) => ({
  type: 'attackScale', mode: 'mult', value: value / 100,
  source: `${name} · 攻击造成 ${value}% 伤害`,
});
const resPenFlat = (value, name) => ({
  type: 'resPen', mode: 'flat', value,
  source: `${name} · 无视法抗 ${value} 点`,
});
const resPenPct = (value, name, perLayer = false) => ({
  type: 'resPen', mode: 'pct', value: value / 100,
  source: `${name} · 法术抗性穿透 ${value}%${perLayer ? '/层' : ''}`,
});

const conditional = (operator, talent, input, parse, extra = {}) => ({
  operator, talent, input, parse, ...extra,
});
const alwaysActive = (operator, talent, parse, hint = '') => conditional(
  operator, talent,
  checkbox(
    'alwaysActive',
    '天赋是否常驻生效',
    `勾选后按该天赋常驻触发估算，只计入可分离效果；不推算触发概率、持续时间、目标条件或层数。${hint}`,
  ),
  parse,
);
const extraComponent = (id, name, damageType, scale, trigger = 'onHit') => ({
  id, name, kind: 'additional', damageType,
  base: { ref: 'finalAtk', scale }, trigger: { type: trigger }, hits: 1,
});

export const TALENT_SPECS = [
  // ---------------------------------------------------------- 条件自身增益
  conditional('清道夫', '单独行动者', checkbox('isolated', '周围四格内没有其他友方单位', '仅计入攻击力部分；防御力不影响伤害。'),
    text => ({ effects: [attackPct(number(text, /各\+(\d+)%/, '单独行动者'), '单独行动者')] })),
  conditional('暴行', '山谷', checkbox('highGround', '部署时周围四格有两格以上高地地形', '仅计入攻击力部分；防御力不影响伤害。'),
    text => ({ effects: [attackPct(number(text, /攻击力和防御力\+(\d+)%/, '山谷'), '山谷')] })),
  conditional('刻俄柏', '独行长路', checkbox('isolatedAlly', '周围四格内没有其他友方单位'),
    text => ({ effects: [
      attackPct(number(text, /攻击力\+(\d+)%/, '独行长路'), '独行长路'),
      aspdAdd(number(text, /攻击速度\+(\d+)/, '独行长路'), '独行长路'),
    ] })),
  conditional('异客', '孤卒', checkbox('noEnemyNear', '周围4格没有敌人', '仅检测敌人类单位；不含召唤物/装置。'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '孤卒'), '孤卒')] })),
  conditional('水月', '反移情', checkbox('lowHpEnemyInRange', '攻击范围内存在生命值低于一半的敌人'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '反移情'), '反移情')] })),
  conditional('暮落', '回忆之地', checkbox('phantomIsles', '在【傀影与猩红孤钻】主题中'),
    text => ({ effects: [
      attackPct(number(text, /攻击力\+(\d+)%/, '回忆之地'), '回忆之地'),
      aspdAdd(number(text, /攻击速度\+(\d+)/, '回忆之地'), '回忆之地'),
    ] })),
  conditional('铅踝', '目光如炬', checkbox('stealthEnemyInRange', '攻击范围内存在拥有隐匿的敌人'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '目光如炬'), '目光如炬')] })),
  conditional('折光', '预先告知', checkbox('necrosisBurstInRange', '攻击范围内存在处于凋亡损伤爆发期间的敌方单位'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '预先告知'), '预先告知')] })),
  conditional('玛露西尔', '建校以来第一才女', checkbox('hasMana', '当前拥有魔力（技力不小于1）'),
    text => ({ effects: [attackPct(number(text, /有魔力时，攻击力\+(\d+)%/, '建校以来第一才女'), '建校以来第一才女')] })),
  conditional('蕾缪安', '逃犯引渡手续', checkbox('onFieldSeconds', '在场时间已达到条件（基础20秒 / Y3 15秒）'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '逃犯引渡手续'), '逃犯引渡手续')] })),
  conditional('协律', '律脉同构', checkbox('allyInRange', '攻击范围内至少有1名其他友方干员'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '律脉同构'), '律脉同构')] })),
  conditional('佩德洛', '掩护战术', checkbox('twoAlliesInRange', '攻击范围内至少有2名其他干员'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '掩护战术'), '掩护战术')] })),
  conditional('谬因', '链路协议', checkbox('repeaterOnField', '“中继器”在场'),
    text => ({ effects: [attackPct(number(text, /“中继器”在场时，自身攻击力\+(\d+)%/, '链路协议'), '链路协议')] })),
  conditional('卡夫卡', '注意力误导', checkbox('passiveActive', '被动技能触发期间'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '注意力误导'), '注意力误导')] })),
  conditional('截云', '初出荒野', checkbox('firstDeploy', '首次部署时'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '初出荒野'), '初出荒野')] })),
  conditional('寒檀', '生于冰寒', checkbox('afterDelay', '已满足战场停留时间（基础20秒 / Y模组15秒）'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '生于冰寒'), '生于冰寒')] })),
  conditional('远牙', '凝神', checkbox('noDamageRecently', '已满足未受伤时间（随模组3–10秒）'),
    text => ({ effects: [
      attackPct(number(text, /攻击力\+(\d+)%/, '凝神'), '凝神'),
      ...(optionalNumber(text, /攻击速度\+(\d+)/) ? [aspdAdd(optionalNumber(text, /攻击速度\+(\d+)/), '凝神')] : []),
    ] })),
  conditional('杜宾', '实训义务',
    checkbox('threeStarOnField', '场上有三星干员', '默认按满收益计入；关闭仅不计入「实训义务」的自身攻击速度，模组面板攻击速度仍生效。'),
    text => ({ effects: [aspdAdd(number(text, /场上有三星干员时，自身攻击速度\+(\d+)/, '实训义务'), '实训义务')] }),
    { moduleOnly: true }),
  conditional('行铃', '驮兽边界感', checkbox('notBlocking', '未阻挡敌人'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '驮兽边界感'), '驮兽边界感')] })),
  conditional('火哨', '进退自如', checkbox('notBlocking', '未阻挡敌人', '仅计入未阻挡时的攻击力；阻挡时防御力不影响伤害。'),
    text => ({ effects: [attackPct(number(text, /未阻挡敌人时攻击力\+(\d+)%/, '进退自如'), '进退自如')] })),
  conditional('闪灵', '法典', null, text => ({
    effects: [aspdAdd(number(text, /攻击速度\+(\d+)/, '法典'), '法典')],
    omissions: /装备技能2/.test(text) ? ['模组“装备技能2时攻击力提升”未单独计入'] : [],
  })),
  conditional('夜魔', '表里人格', null, text => ({
    effects: [attackPct(number(text, /装备技能2时获得\+(\d+)%攻击力/, '表里人格'), '表里人格')],
  }), { skillIds: ['sk2'] }),
  conditional('菲亚梅塔', '陈述苦难',
    checkbox('highHpStamina', '按生命值高于80%计入', '开启按高于80%生命时的双倍精力充沛计入；关闭按高于50%时的基础档计入。不推算持续失血速度、实际生命比例和集成战略专属效果。'),
    text => {
      const normal = number(text, /生命值高于50%时获得\+(\d+)%攻击力/, '陈述苦难');
      return {
        effects: [attackPct(normal * 2, '陈述苦难')],
        inactiveEffects: [attackPct(normal, '陈述苦难')],
        omissions: ['不推算持续失血速度或实际生命比例；集成战略专属效果未计入。'],
      };
    }, { excludeModuleTypes: ['ISW-α'] }),

  // ---------------------------------------------------------- 层数类自身增益
  conditional('塞雷娅', '莱茵充能护服', layers('layers', '已叠加层数', '每层需在场上停留约18–20秒；按当前选中的版本封顶。'),
    text => ({
      effects: [attackPct(number(text, /攻击力\+(\d+)%/, '莱茵充能护服'), '莱茵充能护服', true)],
      max: number(text, /最多叠加(\d+)层/, '莱茵充能护服'),
    })),
  conditional('星极', '天体仪', layers('layers', '已叠加层数', '每层需在场上停留20秒；按当前版本封顶。'),
    text => ({
      effects: [aspdAdd(number(text, /攻击速度\+(\d+)/, '天体仪'), '天体仪', true)],
      max: number(text, /最多(?:可以)?叠加(\d+)次/, '天体仪'),
    })),
  conditional('柏喙', '摄魂', layers('layers', '已击杀敌人数（层数）', '按当前版本封顶。'),
    text => {
      const speed = /攻击速度\+(\d+)/.exec(text)?.[1] ?? /获得\+(\d+)攻击速度/.exec(text)?.[1];
      if (!speed) throw Error(`摄魂：无法解析攻速（${text.slice(0, 80)}）`);
      return {
        effects: [
          ...(optionalNumber(text, /攻击力\+(\d+)%/) ? [attackPct(optionalNumber(text, /攻击力\+(\d+)%/, '摄魂'), '摄魂', true)] : []),
          aspdAdd(Number(speed), '摄魂', true),
        ],
        max: number(text, /最多叠加(\d+)次/, '摄魂'),
      };
    }),
  conditional('莱恩哈特', '破片杀伤', layers('layers', '攻击范围内敌人数（层数）', '按当前版本封顶；不含范围外敌人。'),
    text => ({
      effects: [attackPct(number(text, /攻击力\+(\d+)%/, '破片杀伤'), '破片杀伤', true)],
      max: number(text, /最多可叠加(\d+)层/, '破片杀伤'),
    })),
  conditional('夕', '化境', layers('layers', '已叠加击杀层数', '按当前版本封顶。'),
    text => ({
      effects: [attackPct(number(text, /获得(\d+)%攻击力/, '化境'), '化境', true)],
      max: number(text, /最多可叠加(\d+)层/, '化境'),
    })),
  conditional('火龙S黑角', '练气', layers('layers', '已叠加练气层数', '非技能期间连续攻击叠层；按当前版本封顶。'),
    text => ({
      effects: [attackPct(number(text, /攻击力\+(\d+)%/, '练气'), '练气', true)],
      max: number(text, /最多(\d+)层/, '练气'),
    })),
  conditional('多萝西', '梦想家', layers('layers', '已触发陷阱层数', '按触发次数叠加；按当前版本封顶。'),
    text => ({
      effects: [attackPct(number(text, /获得\+?(\d+)%的攻击力/, '梦想家'), '梦想家', true)],
      max: number(text, /最多叠加(\d+)层/, '梦想家'),
    })),
  conditional('信仰搅拌机', '扫射迎宾仪礼', layers('layers', '已叠加速度层数', '每次造成伤害叠加1层；按当前版本封顶。'),
    text => ({
      effects: [aspdAdd(number(text, /攻击速度\+(\d+)/, '扫射迎宾仪礼'), '扫射迎宾仪礼', true)],
      max: number(text, /最多可叠加(\d+)层/, '扫射迎宾仪礼'),
      omissions: /层数叠满时/.test(text) ? ['层数叠满后的友方攻速保底未计入'] : [],
    })),
  conditional('伯塔尼', '背弃沉默', layers('layers', '已触发侵蚀爆发层数', '按当前版本封顶。'),
    text => ({
      effects: [aspdAdd(number(text, /攻击速度\+(\d+)/, '背弃沉默'), '背弃沉默', true)],
      max: number(text, /最多可叠加(\d+)层/, '背弃沉默'),
    })),
  conditional('乌尔比安', '血脉的哺养', layers('layers', '已叠加击杀层数', '仅计自身攻击力；队友共享与生命上限不计入伤害。'),
    text => ({
      effects: [attackFlat(number(text, /攻击力提高(\d+)/, '血脉的哺养'), '血脉的哺养', true)],
      max: number(text, /最多叠加(\d+)次/, '血脉的哺养'),
    })),
  conditional('提丰', '锐如兽牙', layers('layers', '已连续攻击层数', '每次攻击提高一层；按当前版本封顶。'),
    text => {
      const step = number(text, /每次攻击提升(\d+)%的无视防御比例/, '锐如兽牙');
      const maxPct = number(text, /最高无视其防御力的(\d+)%/, '锐如兽牙');
      return { effects: [defPenPct(step, '锐如兽牙', true)], max: Math.round(maxPct / step) };
    }),
  conditional('吉星', '好运连击！', layers('layers', '已击倒的不同敌人种类数', '按当前版本封顶。'),
    text => ({
      effects: [damageScalePct(number(text, /造成的伤害\+(\d+)%/, '好运连击！'), '好运连击！', null, true)],
      max: number(text, /最多叠加(\d+)次/, '好运连击！'),
    })),
  conditional('莫菲丝', '碰碰撞圆舞曲',
    checkbox('maxDanceLayers', '按满层【圆舞曲】计入法穿', '开启后按当前版本的最大层数计入自身无视法抗；关闭按 0 层。不推算叠层过程，不含卡尔顿撞击伤害与召唤/重生循环。'),
    text => {
      const perLayer = number(text, /使莫菲丝无视其(\d+(?:\.\d+)?)法术抗性/, '碰碰撞圆舞曲');
      const maxLayers = number(text, /最多叠加(\d+)层/, '碰碰撞圆舞曲');
      const total = Number((perLayer * maxLayers).toFixed(4));
      return {
        effects: [{
          type: 'resPen', mode: 'flat', value: total,
          source: `碰碰撞圆舞曲 · 自身满层【圆舞曲】${maxLayers} 层，无视法抗 ${total} 点`,
        }],
        omissions: [`仅计入满层 ${maxLayers} 层时对自身的无视法抗；不推算叠层过程，不含卡尔顿撞击伤害与召唤/重生循环。`],
      };
    }),
  conditional('猎蜂', '竞技专注', layers('layers', '已连续攻击相同目标的层数', '每次攻击同一目标叠加 1 层，更换目标时清空；按当前版本封顶。'),
    text => ({
      effects: [attackPct(number(text, /每次攻击可提高自身攻击力(\d+)%/, '竞技专注'), '竞技专注', true)],
      max: number(text, /最多可叠加(\d+)层/, '竞技专注'),
    })),
  conditional('莱伊', '入神', layers('layers', '已连续攻击相同目标的层数', '每次攻击同一目标叠加 1 层；按当前版本封顶。'),
    text => ({
      effects: [attackPct(number(text, /每次攻击提高自身攻击力(\d+)%/, '入神'), '入神', true)],
      max: number(text, /最多(\d+)层/, '入神'),
    })),
  conditional('哈蒂娅', '荒野的后裔', layers('layers', '已通过消耗费用叠加的次数', '部署、开启技能或使用装备应变消耗费用各计 1 次；按当前版本封顶。'),
    text => ({
      effects: [attackPct(number(text, /攻击力\+(\d+)%/, '荒野的后裔'), '荒野的后裔', true)],
      max: number(text, /攻击力最多提升(\d+)次/, '荒野的后裔'),
    })),
  conditional('妮芙', '窥心钥', layers('layers', '已触发的凋亡损伤爆发层数', '每次凋亡损伤爆发叠加 1 层；按当前版本封顶。'),
    text => ({
      effects: [attackPct(number(text, /攻击力\+(\d+)%/, '窥心钥'), '窥心钥', true)],
      max: number(text, /最多可叠加(\d+)层/, '窥心钥'),
      omissions: /叠至\d+层后，攻击速度/.test(text) ? ['X 模组叠满后的攻击速度加成未计入'] : [],
    })),

  // ---------------------------------------------------------- 常驻倍率与条件替换档
  conditional('维什戴尔', '好礼', null,
    text => {
      const value = number(text, /对主目标的攻击力提升至(\d+)%/, '好礼');
      return {
        effects: [{
          ...attackScalePct(value, '好礼'), primaryOnly: true,
          source: `好礼 · 主目标攻击力提升至 ${value}%`,
        }],
        omissions: ['残影附着、爆炸与晕眩未计入'],
      };
    }),
  conditional('赫德雷', '及锋而试',
    checkbox('controlledTarget', '目标处于晕眩或束缚', '关闭按常态档计入；开启按控制状态替换后的档位。不推断控制来源或持续时间。'),
    text => {
      const normal = number(text, /攻击敌人时攻击力提升至(\d+)%/, '及锋而试');
      const controlled = number(text, /若目标处于晕眩、束缚则改为提升至(\d+)%/, '及锋而试');
      return {
        effects: [attackScalePct(controlled, '及锋而试')],
        inactiveEffects: [attackScalePct(normal, '及锋而试')],
        ...(/首次造成伤害时/.test(text) ? { omissions: ['首次伤害附加的晕眩未计入；控制状态仅按开关假设'] } : {}),
      };
    }),
  conditional('灰毫', '炮术研习',
    checkbox('terrainMet', '满足地形条件（按当前版本原文）', '无模组为周身四格为地面，X 模组为前后两格为地面；关闭按普通档，开启按替换后的档位。不推断实际地形。'),
    text => {
      const normal = number(text, /攻击力\+(\d+)%/, '炮术研习');
      const terrain = number(text, /改为攻击力\+(\d+)%/, '炮术研习');
      return {
        effects: [attackPct(terrain, '炮术研习')],
        inactiveEffects: [attackPct(normal, '炮术研习')],
      };
    }),

  // ---------------------------------------------------------- 减抗 / 穿透 / 脆弱
  conditional('初雪', '虚弱化', checkbox('lowHpTarget', '目标生命值低于40%且处于攻击范围内'),
    text => ({ effects: [fragilePct(number(text, /获得(\d+)%的脆弱效果/, '虚弱化'), 'all', '虚弱化')] })),
  conditional('巫恋', '溃败暗示', checkbox('lowHpTarget', '目标生命值低于40%且处于攻击范围内'),
    text => ({ effects: [fragilePct(number(text, /获得(\d+)%的脆弱效果/, '溃败暗示'), 'all', '溃败暗示')] })),
  conditional('铃兰', '画地为牢', checkbox('slowedTarget', '目标处于停顿状态且位于攻击范围内'),
    text => ({
      effects: [fragilePct(number(text, /受到等长时间的(\d+)%的脆弱效果/, '画地为牢'), 'all', '画地为牢')],
      omissions: /(?:攻击力减少|虚弱效果)/.test(text) ? ['Y模组附带的攻击力降低未计入（不影响当前输出估算）'] : [],
    })),
  conditional('早露', '深入骨髓', checkbox('heavyTarget', '目标重量等级大于等于3'),
    text => ({
      effects: [defPenPct(number(text, /无视其防御力的(\d+)%/, '深入骨髓'), '深入骨髓')],
      omissions: /额外造成/.test(text) ? ['X模组额外物理伤害未计入'] : [],
    })),
  conditional('见行者', '技巧射击', checkbox('heavyTarget', '目标重量等级大于等于3'),
    text => ({ effects: [defPenFlat(number(text, /无视目标(\d+)的防御力/, '技巧射击'), '技巧射击')] })),
  conditional('埃拉托', '琴音入梦', checkbox('sleepingTarget', '目标处于沉睡状态'),
    text => ({ effects: [defPenPct(number(text, /无视其防御力的(\d+)%/, '琴音入梦'), '琴音入梦')] })),
  conditional('芙兰卡', '铝热剑', checkbox('procTriggered', '本次攻击触发铝热剑（基础概率20%，模组提高至25%/28%）'),
    () => ({ effects: [defPenPct(100, '铝热剑')] })),
  conditional('黑', '尖锐箭头', checkbox('procTriggered', '本次攻击触发尖锐箭头并命中目标（基础概率20%）'),
    text => ({
      effects: [defenseReducePct(number(text, /防御力下降(\d+)%/, '尖锐箭头'), '尖锐箭头')],
      omissions: ['仅在触发本次攻击后计入防御降低；攻击力倍率期望另由主击概率规则计入'],
    })),
  conditional('暮落', '厄运宣告', checkbox('procTriggered', '攻击触发厄运宣告（基础概率20%）', '按触发后的减抗计入；不连续模拟概率期望与持续时间。'),
    text => ({ effects: [resistanceReducePct(number(text, /法术抗性-(\d+)%/, '厄运宣告'), '厄运宣告')] })),
  conditional('鸿雪', '弱点速记', checkbox('typewriterHit', '“打字机”已命中目标（基础减防档）', '未选择周围四格/八格的更高减防档。'),
    text => ({
      effects: [defenseReducePct(number(text, /防御力下降(\d+)%/, '弱点速记'), '弱点速记')],
      omissions: ['打字机位于周围四格/八格时的更高减防未计入'],
    })),
  conditional('伊内丝', '影织', checkbox('stolenAttack', '按已偷取目标攻击力计入', '开启按当前潜能和模组档位的攻击偷取值计入自身攻击力；关闭不计。不推断目标、首次伤害与偷取持续时间。'),
    text => ({
      effects: [attackFlat(number(text, /偷取其(\d+)点攻击力/, '影织'), '影织')],
      omissions: ['仅把偷取所得计入自身攻击力；不推断目标、首次伤害、束缚持续时间或目标攻击力降低。'],
    })),
  conditional('娜仁图亚', '“我见，我得”', checkbox('maxStolenAttack', '按攻击偷取攻击力上限计入', '开启按当前潜能和模组档位的上限计入自身攻击力；关闭不计。不推算每次攻击偷取、周围八格双倍触发或目标攻击力降低。'),
    text => ({
      effects: [attackFlat(number(text, /最高(\d+)点/, '“我见，我得”',), '“我见，我得”')],
      omissions: ['仅按攻击偷取攻击力上限估算；不推算每次攻击偷取、周围八格双倍触发或目标攻击力降低。'],
    })),
  conditional('予愿安洁莉娜', '飘浮大地之上', checkbox('lightTarget', '按重量小于等于3的目标计入', '开启按轻量目标档的额外法术伤害计入；关闭不计。不模拟起飞状态、失重或目标真实重量。'),
    text => {
      const values = [...text.matchAll(/额外造成相当于攻击力(\d+)%的法术伤害/g)].map(match => Number(match[1]));
      if (!values.length || values.some(value => !Number.isFinite(value))) throw Error('予愿安洁莉娜：飘浮大地之上额外法伤变化');
      return {
        effects: [],
        components: [extraComponent('talent-light-target-arts', '飘浮大地之上 · 额外法术伤害', 'arts', Math.max(...values) / 100)],
        omissions: ['按重量小于等于3的目标计入较高档；不模拟起飞状态、失重或目标真实重量。'],
      };
    }),
  conditional('濯尘芙蓉', '朝开夕落', checkbox('applied', '攻击已对目标施加朝开夕落'),
    text => ({ effects: [fragilePct(number(text, /施加(\d+)%的【法术脆弱】/, '朝开夕落'), 'arts', '朝开夕落')] })),
  conditional('焰影苇草', '灼痕', checkbox('procTriggered', '已触发灼痕（基础概率30%）', '按已施加时的法术脆弱计算。三技能触发率提升至 100%，持续法伤按有效跳数另计。'),
    text => ({ effects: [fragilePct(number(text, /、(\d+)%的【法术脆弱】/, '灼痕'), 'arts', '灼痕')] })),
  conditional('雪绒', '冰原生存', checkbox('airTarget', '目标为空中单位且处于攻击范围内'),
    text => ({ effects: [fragilePct(number(text, /获得(\d+)%的【法术脆弱】/, '冰原生存'), 'arts', '冰原生存')] })),
  conditional('海霓', '测绘器材的奇用', checkbox('ordinaryTarget', '目标为非精英且非领袖敌人并在攻击范围内'),
    text => ({ effects: [fragilePct(number(text, /获得(\d+)%的脆弱效果/, '测绘器材的奇用'), 'all', '测绘器材的奇用')] })),
  conditional('祐天寺若麦', '双利手', checkbox('procTriggered', '已触发双利手（基础概率10%）'),
    text => ({ effects: [fragilePct(number(text, /获得(\d+)%脆弱/, '双利手'), 'all', '双利手')] })),
  conditional('双月', '双子分身复制器', checkbox('phantomHit', '攻击幻影的敌人处于复制器脆弱期'),
    text => ({ effects: [fragilePct(number(text, /受到(\d+)%的脆弱/, '双子分身复制器'), 'all', '双子分身复制器')] })),
  conditional('德·托莱多', '“贵族血统”', checkbox('targetBlocked', '目标处于被阻挡状态且在攻击范围内'),
    text => ({ effects: [fragilePct(number(text, /获得(\d+)%的脆弱效果/, '“贵族血统”'), 'all', '“贵族血统”')] })),
  conditional('溯光星源', '能源解析', checkbox('inRangeFresh', '目标处于攻击范围内且未超过脆弱提升的停留时间（基础<7秒）'),
    text => ({ effects: [fragilePct(number(text, /攻击范围内的敌人受到(\d+)%的脆弱效果/, '能源解析'), 'all', '能源解析')] })),
  conditional('医生', '军医', null,
    text => ({ effects: [defPenFlat(number(text, /无视目标(\d+)的防御力/, '军医'), '军医')] })),
  conditional('阿兰娜', '临时改装', checkbox('deviceApplied', '已部署支援装置并作用于当前干员'),
    text => ({ effects: [defPenFlat(number(text, /无视其(\d+)点防御力/, '临时改装'), '临时改装')] })),

  // ---------------------------------------------------------- 条件增伤 / 倍率
  conditional('苦艾', '执法者', checkbox('lowHpTarget', '目标生命值满足执法者条件（基础<40%，X模组<50%）'),
    text => ({ effects: [damageScalePct(number(text, /伤害提高(\d+)%/, '执法者'), '执法者')] })),
  conditional('燧石', '身轻无痕', checkbox('notBlockedBySelf', '目标未被自身阻挡'),
    text => ({ effects: [damageScalePct(number(text, /伤害提升(\d+)%/, '身轻无痕'), '身轻无痕')] })),
  conditional('和弦', '不期而至', checkbox('targetBlocked', '目标处于被阻挡状态'),
    text => ({ effects: [damageScalePct(number(text, /伤害提升(\d+)%/, '不期而至'), '不期而至')] })),
  conditional('玫拉', '参数校准', checkbox('afterFirstSkill', '首次释放技能后的后续技能期间'),
    text => ({ effects: [damageScalePct(number(text, /伤害提升\+?(\d+)%/, '参数校准'), '参数校准')] })),
  conditional('戴菲恩', '濯洗剑锋', checkbox('highHpTarget', '目标生命值高于80%'),
    text => ({ effects: [damageScalePct(number(text, /伤害提高(\d+)%/, '濯洗剑锋'), '濯洗剑锋')] })),
  conditional('衡沙', '工匠遗训', checkbox('mechanicalTarget', '目标为机械敌人', '仅计衡沙本体增伤；发条羽兽自身攻击未建模。'),
    text => ({
      effects: [damageScalePct(number(text, /伤害提升(\d+)%/, '工匠遗训'), '工匠遗训')],
      omissions: ['发条羽兽独立攻击及攻速未计入'],
    })),
  conditional('裁度', '谨慎择客', checkbox('targetNotBlockedBySelf', '目标未被自身阻挡'),
    text => ({ effects: [damageScalePct(number(text, /伤害\+(\d+)%/, '谨慎择客'), '谨慎择客')] })),
  conditional('弑君者', '弑君者威名', checkbox('groundTargetNotHitSelf', '目标为未伤害过自身的地面敌人'),
    text => ({ effects: [damageScalePct(number(text, /物理伤害提升(\d+)%/, '弑君者威名'), '弑君者威名', 'physical')] })),
  conditional('森蚺', '勇冠三军', checkbox('aboveHalfHp', '自身生命值高于一半'),
    text => ({ effects: [attackScalePct(number(text, /攻击造成(\d+)%伤害/, '勇冠三军'), '勇冠三军')] })),
  conditional('慑砂', '弱点拆解', checkbox('targetBlocked', '目标处于被阻挡状态'),
    text => ({ effects: [damageScalePct(number(text, /物理伤害提高(\d+)%/, '弱点拆解'), '弱点拆解', 'physical')] })),
  conditional('黑', '交叉火力', checkbox('sniperAllyPresent', '场上/编队存在黑与至少一名其他【狙击】干员（当前干员享受加成）'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '交叉火力'), '交叉火力')] })),

  // ---------------------------------------------------------- 审计批1：目标条件、层数与概率倍率
  conditional('阿', '混合药物射击', null, text => {
    const branches = text
      .replace(/[；;]有\d+%概率同时触发以上所有效果$/, '')
      .split(/效果之一[：:]/).pop()
      .split(/[；;]/).filter(Boolean);
    if (branches.length !== 4) throw Error('混合药物射击：随机分支数量变化');
    const randomChance = 1 / branches.length;
    const simultaneous = optionalNumber(text, /有(\d+)%概率同时触发以上所有效果/);
    const allChance = simultaneous == null ? 0 : simultaneous / 100;
    const chance = allChance + (1 - allChance) * randomChance;
    return [chance, number(text, /当次攻击力提升至(\d+)%/, '混合药物射击') / 100];
  }, { template: 'talent.attack-proc' }),
  conditional('槐琥', '除害杂役', checkbox('targetInfected', '目标为【感染生物】'),
    text => ({ effects: [damageScalePct(number(text, /造成的物理伤害提升(\d+)%/, '除害杂役'), '除害杂役', 'physical')] }),
    { moduleOnly: true }),
  conditional('孑', '解剖高手', checkbox('targetInfected', '目标为【感染生物】'),
    text => ({ effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '解剖高手'), '解剖高手')] })),
  conditional('瑕光', '仁慈', checkbox('sleepingOrNightmare', '目标处于沉睡或噩梦状态'),
    text => ({ effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '仁慈'), '仁慈')] })),
  conditional('闪击', '持盾射击', checkbox('stunnedTarget', '目标处于晕眩状态'),
    text => ({ effects: [attackScalePct(number(text, /攻击晕眩敌人时攻击力提升至(\d+)%/, '持盾射击'), '持盾射击')] })),
  conditional('羽毛笔', '渐入佳境', layers('layers', '已击杀敌人数（层数）', '每击杀 1 名敌人叠加 1 层；按当前版本封顶。'),
    text => {
      const max = number(text, /最多叠加(\d+)次/, '渐入佳境');
      const fullBonus = optionalNumber(text, /叠满后攻击力\+(\d+)%/);
      return {
        effects: [aspdAdd(number(text, /每击杀一个敌人\+(\d+)攻速/, '渐入佳境'), '渐入佳境', true)],
        max,
        ...(fullBonus == null ? {} : { omissions: [`X 模组叠满 ${max} 层后的攻击力 +${fullBonus}% 需额外满层判定，未计入；仅计入每层攻速。`] }),
      };
    }),
  conditional('令', '随付笺咏醉屠苏', layers('layers', '已叠加攻击层数', '召唤物被击倒/吸收/回收时叠加；按当前版本封顶。'),
    text => ({
      effects: [attackPct(number(text, /攻击力\+(\d+)%/, '随付笺咏醉屠苏'), '随付笺咏醉屠苏', true)],
      max: number(text, /最多叠加(\d+)层/, '随付笺咏醉屠苏'),
      omissions: ['额外获得的技力未计入；仅计攻击力层数。'],
    })),
  conditional('星源', '科研热忱', layers('layers', '已叠加层数', '每在场上停留 15 秒（Y 模组 10 秒）叠加 1 层；按当前版本封顶。'),
    text => ({
      effects: [aspdAdd(number(text, /攻击速度\+(\d+)/, '科研热忱'), '科研热忱', true)],
      max: number(text, /最多可以叠加(\d+)次/, '科研热忱'),
    })),
  conditional('晓歌', '万全', checkbox('blocking', '自身阻挡敌人', '勾选按阻挡时攻击力加成；取消按未阻挡时攻速加成。两态互斥，不叠加。'),
    text => ({
      effects: [attackPct(number(text, /阻挡敌人时攻击力\+(\d+)%/, '万全'), '万全')],
      inactiveEffects: [aspdAdd(number(text, /未阻挡敌人时攻击速度\+(\d+)/, '万全'), '万全')],
    })),
  conditional('缄默德克萨斯', '德克萨斯剑术',
    checkbox('beforeFirstKillThisDeploy', '本次部署后尚未击倒敌人', '仅计入攻速；受到伤害降低与再部署时间效果未计入。'),
    text => ({
      effects: [aspdAdd(number(text, /攻击速度\+(\d+)/, '德克萨斯剑术'), '德克萨斯剑术')],
      omissions: ['受到的所有伤害降低与击倒后的再部署时间变化未计入。'],
    })),
  conditional('谜图', '序列', checkbox('targetFullHp', '目标生命值为满'),
    text => ({
      effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '序列'), '序列')],
      omissions: [
        ...(/移动速度下降/.test(text) ? ['X 模组附带的移动速度下降未计入'] : []),
        '额外回复的技力未计入',
      ],
    })),
  conditional('琳琅诗怀雅', '大买家', layers('layers', '已叠加攻击层数', '每消耗一次费用叠加 1 层；按当前版本封顶。'),
    text => ({
      effects: [attackPct(number(text, /提升自身(\d+)%的攻击力/, '大买家'), '大买家', true)],
      max: number(text, /最多叠加(\d+)次/, '大买家'),
      omissions: [
        '不计技能开启/特性消耗费用获得金币的过程；仅按输入层数计入攻击力。',
        ...(/在集成战略中/.test(text) ? ['集成战略专属金币上限、源石锭叠加上限与额外叠层未计入。'] : []),
      ],
    })),
  conditional('阿罗玛', '起泡性能测试', checkbox('firstAttackOnTarget', '该目标尚未被自身攻击过（首次攻击）'),
    text => ({
      effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '起泡性能测试'), '起泡性能测试')],
      omissions: ['使目标浮空与多名同名干员共享首次标记未计入。'],
    })),
  conditional('维娜·维多利亚', '诸王的叹息',
    layers('surroundingAllies', '周围8格内友方单位数', '不含自身与装置；按当前版本每名友方加成。', '名'),
    text => ({
      effects: [attackPct(number(text, /每个友方单位使维娜攻击力\+(\d+)%/, '诸王的叹息'), '诸王的叹息', true)],
      max: number(text, /周围(\d+)格/, '诸王的叹息'),
      omissions: ['物理减伤未计入；仅计每名友方单位的攻击力加成。'],
    })),
  conditional('云迹', '低空乱流', checkbox('hasTakenOff', '已起飞', '仅计入起飞后的攻击力加成；地面防御力未计入。'),
    text => ({
      effects: [attackScalePct(number(text, /起飞后攻击敌人时攻击力提升至(\d+)%/, '低空乱流'), '低空乱流')],
      omissions: ['在地面时防御力提升未计入。'],
    })),

  // ---------------------------------------------------------- 手动假设「天赋是否常驻生效」
  // 只纳入能稳定从各版本原文取数、且可分离到当前单目标输出的效果。
  // 勾选代表“视为满足条件/触发”，不是概率期望；其余附加机制继续列明未计入。
  alwaysActive('巡林者', '空射大师', text => ({
    effects: [attackScalePct(100 + number(text, /攻击力\+(\d+)%/, '空射大师'), '空射大师')],
  }), '假定目标为飞行单位。'),
  alwaysActive('流星', '空射专精', text => ({
    effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '空射专精'), '空射专精')],
  }), '假定目标为空中单位。'),
  alwaysActive('红豆', '蛮力穿刺', text => ({
    effects: [attackScalePct(100 + number(text, /当次攻击的攻击力\+(\d+)%/, '蛮力穿刺'), '蛮力穿刺')],
  }), '视为每次攻击都触发当次加攻。'),
  alwaysActive('古米', '平底锅专精', text => ({
    effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '平底锅专精'), '平底锅专精')],
  }), '视为每次攻击都触发当次倍率。'),
  alwaysActive('陨星', '爆破附着改装', text => ({
    effects: [attackScalePct(100 + number(text, /当次攻击的攻击力\+(\d+)%/, '爆破附着改装'), '爆破附着改装')],
  }), '视为每次攻击都触发当次加攻。'),
  alwaysActive('天火', '法术狙击', text => ({
    effects: [damageScalePct(number(text, /受到法术伤害时(?:伤害)?提升(\d+)%/, '法术狙击'), '法术狙击', 'arts')],
  }), '假定目标处于被阻挡状态。'),
  alwaysActive('普罗旺斯', '狩猎箭头', text => ({
    effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '狩猎箭头'), '狩猎箭头')],
  }), '视为每次攻击都触发当次倍率。'),
  alwaysActive('守林人', '暗杀者', text => ({
    effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '暗杀者'), '暗杀者')],
  }), '假定目标使用远程武器。'),
  alwaysActive('狮蝎', '隐匿的杀手·中级', text => ({
    effects: [attackScalePct(100 + number(text, /当次攻击的攻击力\+(\d+)%/, '隐匿的杀手·中级'), '隐匿的杀手·中级')],
  }), '视为离开不可选中状态后的每次当次加攻。'),
  alwaysActive('月见夜', '要害瞄准·初级', text => ({
    effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '要害瞄准·初级'), '要害瞄准·初级')],
  }), '视为每次攻击都触发当次倍率。'),
  alwaysActive('格劳克斯', '反制装置', text => ({
    effects: [attackScalePct(number(text, /攻击【无人机】时攻击力提升至(\d+)%/, '反制装置'), '反制装置')],
  }), '假定目标为【无人机】单位。'),
  alwaysActive('槐琥', '红眉咏春', text => ({
    effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '红眉咏春'), '红眉咏春')],
  }), '视为每次攻击都触发当次倍率。'),
  alwaysActive('惊蛰', '通流无阻', text => ({
    effects: [attackScalePct(number(text, /攻击未被阻挡的敌人时攻击力提升至(\d+)%/, '通流无阻'), '通流无阻')],
  }), '假定目标未被阻挡。'),
  alwaysActive('熔泉', '火热直觉', text => ({
    effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '火热直觉'), '火热直觉')],
  }), '假定目标为【萨卡兹】敌人。'),
  alwaysActive('歌蕾蒂娅', '弱肉强食', text => ({
    effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '弱肉强食'), '弱肉强食')],
  }), '假定目标重量小于等于 3。'),
  conditional('玛恩纳', '游侠', checkbox('alwaysActive', '周围至少 3 名敌人',
    '开启按游侠强化档，关闭保留基础倍率。只计算当前目标的物理主击，不影响反伤和附加真伤。'), text => ({
    effects: [attackScalePct(number(text, /周围存在3名及以上敌人时(?:改为|攻击力)提升至(\d+)%/, '游侠'), '游侠 · 强化')],
    inactiveEffects: [attackScalePct(number(text, /攻击敌人时攻击力提升至(\d+)%/, '游侠'), '游侠 · 常态')],
  })),
  conditional('提丰', '重如沼泥', {
    ...checkbox('alwaysActive', '计入重如沼泥首击', '默认关闭。二技能按所选一箭，三技能仅整匣首箭生效，SIE-Y 二、三级为前两箭。'),
    default: false,
  }, text => ({
    effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '重如沼泥'), '重如沼泥')],
    omissions: text.includes('集成战略') ? ['集成战略箭雨未计入'] : [],
  }), { skillIds: ['sk2', 'sk3'] }),
  conditional('提丰', '重如沼泥', null, () => ({
    effects: [], omissions: ['重如沼泥：一技能窗口未计入首次命中增伤（SIE-Y 二、三级为前两次）'],
  }), { skillIds: ['sk1'] }),
  alwaysActive('重岳', '止戈', text => ({
    effects: [damageScalePct(number(text, /造成的伤害提升(\d+)%/, '止戈'), '止戈')],
  }), '视为对目标持续处于增伤期。'),
  alwaysActive('霍尔海雅', '传承终焉', text => ({
    effects: [attackScalePct(number(text, /攻击空中(?:目标|敌人)时攻击力提升至(\d+)%/, '传承终焉'), '传承终焉')],
    omissions: /集成战略/.test(text) ? ['集成战略专属的浮空与目标生命效果未计入'] : [],
  }), '假定目标为空中单位。'),
  alwaysActive('跃跃', '戏耍随心', text => ({
    effects: [attackScalePct(number(text, /攻击力提升至(\d+)%/, '戏耍随心'), '戏耍随心')],
  }), '视为每次攻击都触发当次倍率。'),
  alwaysActive('冰酿', '不甘示弱', text => ({
    effects: [attackScalePct(number(text, /相当于攻击力(\d+)%的物理伤害/, '不甘示弱'), '不甘示弱')],
  }), '视为每次攻击都按该物理倍率结算。'),
  alwaysActive('异客', '机理分析', text => ({
    effects: [damageScalePct(number(text, /对其造成的伤害提升(\d+)%/, '机理分析'), '机理分析')],
    omissions: /雷击/.test(text) ? ['生息演算雷击等额外效果未计入'] : [],
  }), '假定目标满足生命值门槛且处于增伤期。'),
  alwaysActive('初旬', '新编大百科全书', text => ({
    effects: [damageScalePct(number(text, /受到初旬攻击的伤害提升(\d+)%/, '新编大百科全书'), '新编大百科全书')],
  }), '假定目标已满足停留时间。'),
  alwaysActive('八幡海铃', '毋畏恐惧', text => ({
    effects: [damageScalePct(number(text, /造成的伤害增加(\d+)%/, '毋畏恐惧'), '毋畏恐惧')],
  }), '假定当前干员为 Ave Mujica 成员且目标处于停顿或恐惧。'),
  alwaysActive('莱伊', '巡哨伙伴', text => ({
    effects: [damageScalePct(number(text, /造成的物理伤害提高(\d+)%/, '巡哨伙伴'), '巡哨伙伴', 'physical')],
  }), '假定目标位于沙地兽侦察区域内。'),
  alwaysActive('崖心', '雪境猎手', text => ({
    effects: [attackPct(number(text, /攻击力和防御力各\+(\d+)%/, '雪境猎手'), '雪境猎手')],
  }), '假定自身未阻挡敌人；只计攻击力。'),
  alwaysActive('布洛卡', '钻头强化', text => ({
    effects: [attackPct(number(text, /攻击力和防御力\+(\d+)%/, '钻头强化'), '钻头强化')],
  }), '假定阻挡两个以上敌人；只计攻击力。'),
  conditional('菲亚梅塔', '宣告终局', null, text => ({
    effects: [aspdAdd(number(text, /攻击速度\+(\d+)/, '宣告终局'), '宣告终局')],
  }), { skillIds: ['normal'] }),
  conditional('菲亚梅塔', '宣告终局', null, text => ({
    effects: text.includes('技能期间攻击速度')
      ? [aspdAdd(number(text, /技能期间攻击速度\+(\d+)/, '宣告终局'), '宣告终局')] : [],
  }), { skillIds: ['sk1', 'sk2', 'sk3'] }),
  alwaysActive('止颂', '痛楚砺刃', text => ({
    effects: [attackPct(number(text, /攻击力\+(\d+)%/, '痛楚砺刃'), '痛楚砺刃')],
  }), '假定受到伤害后的加攻持续生效。'),
  alwaysActive('奥达', '落锤', text => ({
    effects: [attackPct(number(text, /攻击力\+(\d+)%/, '落锤'), '落锤')],
  }), '假定已累计足够伤害次数。'),
  alwaysActive('祐天寺若麦', '毋畏爱意', text => ({
    effects: [attackPct(number(text, /Ave Mujica成员的攻击力\+(\d+)%/, '毋畏爱意'), '毋畏爱意')],
  }), '假定当前干员为 Ave Mujica 成员且在场。'),
  alwaysActive('玛露西尔', '可靠的同伴', text => ({
    effects: [aspdAdd(number(text, /攻击速度\+(\d+)/, '可靠的同伴'), '可靠的同伴')],
    omissions: ['假定编队中有4名【莱欧斯小队】干员；防御与初始魔力未计'],
  }), '只计莱欧斯小队攻速加成。'),
  alwaysActive('黑键', '倚音', text => {
    const scale = number(text, /额外造成相当于攻击力(\d+)%的法术伤害/, '倚音') / 100;
    return {
      effects: [],
      components: [extraComponent('talent-always-yiyin', '倚音 · 额外法术伤害', 'arts', scale)],
      omissions: [
        ...(/反之/.test(text) ? ['Y 模组目标周围存在其他敌人时的范围附伤未计入，仅计无其他敌人档'] : []),
        ...(/元素伤害/.test(text) ? ['Δ 模组对凋亡损伤爆发目标的额外元素伤害未计入'] : []),
      ],
    };
  }, '假定目标周围没有其他敌人。'),
  alwaysActive('仇白', '入隙', text => {
    const scale = number(text, /额外造成相当于攻击力(\d+)%的法术伤害/, '入隙') / 100;
    return {
      effects: [],
      components: [extraComponent('talent-always-ruxi', '入隙 · 额外法术伤害', 'arts', scale)],
      omissions: /同时处于停顿和束缚/.test(text) ? ['X 模组目标同时停顿与束缚时的额外倍率未计入'] : [],
    };
  }, '假定目标处于停顿或束缚。'),
  alwaysActive('麒麟R夜刀', '双雷剑麒麟', text => {
    const scale = number(text, /攻击额外造成攻击力(\d+)%的法术伤害/, '双雷剑麒麟') / 100;
    return {
      effects: [],
      components: [extraComponent('talent-always-shuang', '双雷剑麒麟 · 额外法术伤害', 'arts', scale)],
      omissions: /术法充盈/.test(text) ? ['Y 模组术法充盈叠层效果未计入'] : [],
    };
  }),
  alwaysActive('忍冬', '追凶', text => {
    const scale = number(text, /额外造成攻击力(\d+)%的法术伤害/, '追凶') / 100;
    return {
      effects: [],
      components: [extraComponent('talent-always-zhuixiong', '追凶 · 额外法术伤害', 'arts', scale)],
    };
  }, '假定目标处于首次伤害后的持续时间内。'),
  // “正中靶心”是概率替换本次主击倍率，不是追加一段伤害：先按未触发/触发各自扣防、
  // 保底，再按概率加权。受到雷鸣地雷影响时改为必定触发（chance = 1）。
  conditional('艾拉', '“正中靶心”',
    checkbox('landmineAffected', '目标受到雷鸣地雷影响', '开启按必定触发计入；关闭按原文概率取期望（基础 30%，Δ 模组二级 40%、三级 50%）。不计算地雷实体伤害、其他目标或控制。'),
    text => [
      number(text, /攻击有(\d+)%几率/, '“正中靶心”') / 100,
      number(text, /相当于攻击力(\d+)%的物理伤害/, '“正中靶心”') / 100,
    ],
    {
      template: 'talent.attack-proc',
      skillTemplates: ['skill.primary-hit'],
      guaranteedInput: { type: 'checkbox', key: 'char_4123_ela:talent:2:landmineAffected', label: '目标受到雷鸣地雷影响' },
    }),
  alwaysActive('夜烟', '黑色迷雾', text => ({
    effects: [resistanceReducePct(number(text, /法术抗性-(\d+)%/, '黑色迷雾'), '黑色迷雾')],
  }), '假定目标的法术抗性削减处于生效期。'),
  alwaysActive('伊芙利特', '精神融解', text => ({
    effects: [resistanceReducePct(number(text, /法术抗性-(\d+)%/, '精神融解'), '精神融解')],
    omissions: /元素伤害/.test(text) ? ['Δ 模组灼燃损伤爆发期间的额外元素伤害未计入'] : [],
  }), '假定目标位于攻击范围内。'),
  alwaysActive('艾丽妮', '审判之火', text => ({
    effects: [defPenPct(number(text, /无视其(\d+)%防御力/, '审判之火'), '审判之火')],
    omissions: /集成战略/.test(text) ? ['集成战略专属的物理增伤与浮空效果未计入'] : [],
  }), '视为本次攻击已触发无视防御。'),
  alwaysActive('莱欧斯', '迷宫魔物专家', text => ({
    effects: [defPenPct(number(text, /无视其(\d+)%防御力/, '迷宫魔物专家'), '迷宫魔物专家')],
  }), '假定已击倒过同名敌人并攻击同名目标。'),
  alwaysActive('谬因', '取样优化', text => ({
    effects: [resPenFlat(number(text, /无视敌方(\d+)点法术抗性/, '取样优化'), '取样优化')],
  }), '假定当前干员在攻击范围内且受其加成。'),
  alwaysActive('伺夜', '狼群天性', text => ({
    effects: [defPenFlat(number(text, /无视其(\d+)防御力/, '狼群天性'), '狼群天性')],
    omissions: /偷取/.test(text) ? ['Y 模组仅三技能按选定的已偷取防御力计算，其他技能与普攻尚未计入。'] : [],
  }), '假定目标被狼群阻挡。'),

  // ---------------------------------------------------------- 6★ 单目标本体条件收益
  conditional('克莱门莎', '生死定夺',
    checkbox('defenseLowered', '目标防御力低于初始值', '开启按目标防御力低于初始值时 50% 概率计入；关闭按基础 25% 概率。概率只替换本次物理主击的攻击倍率，不追加独立伤害段。'),
    text => [
      number(text, /造成物理伤害时有(\d+)%概率/, '生死定夺') / 100,
      number(text, /攻击力提升至(\d+)%/g, '生死定夺') / 100,
    ],
    {
      template: 'talent.attack-proc',
      skillTemplates: ['skill.primary-hit', 'skill.next-hit', 'skill.steady-window'],
      guaranteedInput: {
        type: 'checkbox', key: 'char_4231_clemnt:talent:1:defenseLowered', label: '目标防御力低于初始值',
        chance: 0.5, missing: '未勾选「目标防御力低于初始值」，按基础 25% 概率取期望',
      },
    }),
  conditional('迷迭香', '感知稳定', checkbox('casterOnField', '部署时场上有【术师】干员'),
    text => ({ effects: [attackPct(number(text, /自身和其的攻击力\+(\d+)%/, '感知稳定'), '感知稳定')] })),
  conditional('号角', '血战', checkbox('revived', '已触发复起并存活（单次部署一次）'),
    text => {
      const before = number(text, /攻击速度\+(\d+)/, '血战');
      const after = /攻击速度改为\+(\d+)/.exec(text);
      const active = after ? Number(after[1]) : before;
      return {
        effects: [aspdAdd(active, '血战')],
        ...(after ? { inactiveEffects: [aspdAdd(before, '血战')] } : {}),
        omissions: ['只计攻击速度；防御力、生命上限变化与复起机制未计入'],
      };
    }),
  conditional('黑键', '强弱法', checkbox('energyAttack', '本次为储存的攻击能量造成的伤害'),
    text => ({ effects: [attackScalePct(number(text, /造成的伤害提升至(\d+)%/, '强弱法'), '强弱法')] })),
  conditional('Mon3tr', '战术协同', checkbox('healingOccurred', '自身或重构体已造成治疗'),
    text => ({
      effects: [aspdAdd(number(text, /攻击速度\+(\d+)/, '战术协同'), '战术协同')],
      omissions: ['只计自身攻速；队友攻速与治疗链未计入'],
    })),
  conditional('焰狐龙梓兰', '翔虫机动', checkbox('deployWindow', '部署位置与 30 秒窗口均满足'),
    text => ({ effects: [attackPct(number(text, /30秒内攻击力\+(\d+)%/, '翔虫机动'), '翔虫机动')] })),
  conditional('缇缇', '勇气的报偿', checkbox('factionHighHp', '当前干员属于米诺斯/萨尔贡且生命值高于 50%'),
    text => ({ effects: [aspdAdd(number(text, /获得\+(\d+)攻速/, '勇气的报偿'), '勇气的报偿')] })),
  conditional('W', '落井下石', checkbox('targetStunned', '目标处于晕眩状态'),
    text => ({ effects: [fragilePct(number(text, /受到的物理伤害\+(\d+)%/, '落井下石'), 'physical', '落井下石')] })),
  conditional('可露希尔', '极限调度', null,
    text => ({
      effects: [attackPct(number(text, /【罗德岛】干员攻击力\+(\d+)%/, '极限调度'), '极限调度')],
      omissions: ['只计自身的罗德岛攻击力加成；其他干员未计入'],
    })),
  conditional('新约能天使', '铳弹协约', checkbox('isLateranoAmmo', '当前干员为【拉特兰】且携带弹药类技能'),
    text => {
      const base = number(text, /攻击力\+(\d+)%/, '铳弹协约');
      return {
        effects: [attackPct(base * 2, '铳弹协约')],
        inactiveEffects: [attackPct(base, '铳弹协约')],
      };
    }),
  conditional('予愿安洁莉娜', '天穹间的舞步', checkbox('takeoff', '当前干员处于起飞状态'),
    text => ({ effects: [attackPct(number(text, /攻击力\+(\d+)%/, '天穹间的舞步'), '天穹间的舞步')] })),
  conditional('丰川祥子', '颂乐音符', layers('notes', '已存在音符数', '每存在一个音符，按当前版本封顶。'),
    text => ({
      effects: [
        defPenPct(number(text, /无视敌人(\d+(?:\.\d+)?)%的防御力/, '颂乐音符'), '颂乐音符', true),
        resPenPct(number(text, /(?:防御力和|、)(\d+(?:\.\d+)?)%法术抗性/, '颂乐音符'), '颂乐音符', true),
      ],
      max: number(text, /最多(?:可)?叠加(?:至)?(\d+)层/, '颂乐音符'),
      omissions: /技能期间远程攻击不再降低攻击力/.test(text) ? ['技能期间远程攻击不再降低攻击力未计入'] : [],
    })),
  conditional('蕾缪安', '跨境追缉许可', checkbox('targetWanted', '目标已被通缉且本次攻击来源为【拉特兰】'),
    text => {
      const self = /来自蕾缪安的伤害改为提升(\d+)%/.exec(text);
      const value = self ? Number(self[1]) : number(text, /受到(?:来自)?拉特兰干员的(?:攻击时)?伤害提升(\d+)%/, '跨境追缉许可');
      return { effects: [fragilePct(value, 'all', '跨境追缉许可')] };
    }),

  // ---------------------------------------------------------- 6★ 互斥状态（只能取一档）
  conditional('浊心斯卡蒂', '捕食习性',
    select('allyState', '攻击范围内的友方状态', [
      ['none', '没有符合条件的友方'],
      ['ally', '有其他友方干员'],
      ['deepSea', '有【深海猎人】干员'],
    ], '有深海猎人时覆盖普通友方档，不叠加。'),
    text => {
      const ally = number(text, /自身攻击力\+(\d+)%/, '捕食习性');
      const deepSeaRaw = /(?:改为攻击力|攻击力改为)\+(\d+)%/.exec(text);
      return {
        options: {
          none: { effects: [], missing: '未选择友方状态，未计入「捕食习性」' },
          ally: { effects: [attackPct(ally, '捕食习性')] },
          deepSea: { effects: [attackPct(Number(deepSeaRaw?.[1] ?? ally), '捕食习性')] },
        },
        omissions: /防御力|技力/.test(text) ? ['防御力与技力效果未计入'] : [],
      };
    }),
  conditional('灵知', '坚冰',
    select('targetTemperature', '目标寒冷状态', [
      ['none', '目标不处于寒冷/冻结'],
      ['cold', '目标寒冷'],
      ['frozen', '目标冻结'],
    ], '冻结档替换寒冷档，不相加。'),
    text => {
      const cold = number(text, /寒冷的敌人受到(\d+)%的脆弱/, '坚冰');
      return {
        options: {
          none: { effects: [], missing: '目标未处于寒冷/冻结状态，未计入「坚冰」' },
          cold: { effects: [fragilePct(cold, 'all', '坚冰')] },
          frozen: { effects: [fragilePct(cold * 2, 'all', '坚冰')] },
        },
        omissions: /集成战略/.test(text) ? ['集成战略中的全场/逐秒叠加效果未计入'] : [],
      };
    }, { excludeModuleTypes: ['ISW-α'] }),
  conditional('老鲤', '和气生财',
    select('nearbyEnemyState', '阻挡与周围敌人状态', [
      ['none', '未阻挡目标'],
      ['blocking', '阻挡目标且周围八格存在多个敌人'],
      ['single', '阻挡目标且周围八格仅一名敌人'],
    ], '仅一名敌人时取双倍自我攻速，不叠加。'),
    text => {
      const value = number(text, /且自身攻击速度\+(\d+)/, '和气生财');
      return {
        options: {
          none: { effects: [], missing: '未阻挡目标，未计入「和气生财」' },
          blocking: { effects: [aspdAdd(value, '和气生财')] },
          single: { effects: [aspdAdd(value * 2, '和气生财')] },
        },
        omissions: ['只计自身攻击速度；目标攻速降低未计入'],
      };
    }),
  conditional('缄默德克萨斯', '德克萨斯传统', null,
    text => ({
      effects: [attackPct(number(text, /被动技能持续时间内攻击力\+(\d+)%/, '德克萨斯传统'), '德克萨斯传统')],
      omissions: ['只计攻击力；复生与重新释放被动技能未计入'],
    }), { skillIds: ['sk1', 'sk2', 'sk3'] }),
  conditional('怒潮凛冬', '万众巨潮', null,
    text => ({
      effects: [attackPct(
        number(text, /技能期间所有场上干员攻击力和防御力\+(\d+)%/, '万众巨潮') * 2,
        '万众巨潮',
      )],
      omissions: ['按乌萨斯学生自治团翻倍计入自身攻击力；其他干员与防御力未计入'],
    }), { skillIds: ['sk1', 'sk2', 'sk3'] }),
  conditional('黍', '天有四时',
    select('conditionSet', '三种队伍条件', [
      ['none', '三项均未满足'],
      ['h', '仅三名不同职业'],
      ['s', '仅三名相同职业'],
      ['f', '仅编队有四名【岁】'],
      ['hs', '三同职业 + 四岁'],
      ['hf', '三异职业 + 四岁'],
      ['sf', '三同职业 + 三异职业'],
      ['hsf', '三项全部满足'],
    ], '不同职业只影响生命上限并参与 Y 模组额外判定；按当前组合一次性计算，不推演配队。'),
    text => {
      const same = number(text, /三名相同职业干员时所有干员攻击速度\+(\d+)/, '天有四时');
      const sui = number(text, /四名【岁】干员时所有干员攻击力\+(\d+)%/, '天有四时');
      const extraMatch = /上述三个条件达成两种或以上时，则额外使所有干员攻击力\+(\d+)%/.exec(text);
      const extra = extraMatch ? Number(extraMatch[1]) : 0;
      const options = {};
      for (const value of ['none', 'h', 's', 'f', 'hs', 'hf', 'sf', 'hsf']) {
        const flags = value === 'none' ? [] : [...value];
        const effects = [];
        if (flags.includes('s')) effects.push(aspdAdd(same, '天有四时'));
        if (flags.includes('f')) effects.push(attackPct(sui, '天有四时'));
        if (extra && flags.length >= 2) effects.push(attackPct(extra, '天有四时'));
        options[value] = effects.length
          ? { effects, missing: extra && flags.length < 3 ? ['未选入的组合假定不满足本组额外攻击条件'] : [] }
          : { effects: [], missing: value === 'none' ? '三项均未满足，未计入「天有四时」' : '该组合只影响生命上限/技力，不计入伤害' };
      }
      return { options, omissions: ['生命上限与技力效果未计入；按输入的队伍条件组合简化计算，不推演编队。'] };
    }),
  conditional('贝洛内', '家族手段',
    layers('defStacks', '已叠加的防御削减层数', '每层降低目标防御力，按当前版本封顶；不推演叠层过程。'),
    text => ({
      effects: [defenseReducePct(number(text, /防御力降低(\d+)%/, '家族手段'), '家族手段')],
      max: number(text, /最多叠加(\d+)次/, '家族手段'),
    }), { skillIds: ['normal', 'sk1', 'sk3'] }),
  conditional('贝洛内', '家族手段',
    layers('defStacks', '已叠加的防御削减层数', '技能期间上限 8 层，按固定层数（默认满 8 层）估算；不逐击叠层，不推演叠层过程。'),
    text => ({
      effects: [defenseReducePct(number(text, /防御力降低(\d+)%/, '家族手段'), '家族手段')],
      max: 8,
    }), { skillIds: ['sk2'] }),
  conditional('贝洛内', '家族手段',
    checkbox('lowHpTarget', '目标剩余生命值不高于 20%'),
    text => ({
      effects: [{
        type: 'damageScale', mode: 'mult',
        value: number(text, /生命值时伤害提高到最高(\d+)%/, '家族手段') / 100,
        source: '家族手段 · 低生命目标伤害倍率',
      }],
      omissions: ['仅按目标生命值不高于 20% 时取最高伤害档；未模拟中间生命比例曲线'],
    })),
  conditional('溯光星源', '数据建模',
    layers('layers', '已叠加层数', '每次对敌人造成停顿叠 1 层；按当前版本封顶，不推演叠层过程。'),
    text => ({
      effects: [aspdAdd(1, '数据建模', true)],
      max: number(text, /最多叠加(\d+)次/, '数据建模'),
      maxEffects: /叠满后使自身攻击力\+(\d+)%/.test(text)
        ? [attackPct(number(text, /叠满后使自身攻击力\+(\d+)%/, '数据建模'), '数据建模')]
        : [],
    })),
];
