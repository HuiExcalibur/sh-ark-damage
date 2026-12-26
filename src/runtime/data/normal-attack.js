const inactive = new Set(['阵法术师', '解放者', '吟游者']);
const healing = new Set(['医师', '群愈师', '行医', '疗养师', '链愈师', '守望者']);
const arts = new Set(['轰击术师', '中坚术师', '凝滞师', '召唤师', '扩散术师', '术战者', '链术师',
  '削弱者', '驭械术师', '秘术师', '咒愈师', '护佑者', '巫役', '本源术师', '塑灵术师']);

const notes = new Map([
  ['投掷手', '主击与半倍率余震分别扣防，BOM-X 追加一次余震。'],
  ['秘术师', '只算未储能的普通攻击，未计入预存攻击能量。'],
  ['驭械术师', '只算术师本体，不含浮游单元。'],
  ['驭法铁卫', '未开技能，主击为物理伤害。'],
  ['战术家', '只计本体，援军阻挡的倍率可关闭。'],
  ['猎手', '按有子弹的一次攻击计算，不推算装填。'],
  ['本源近卫', '元素效果与主击分开，主击类型按干员核对。'],
]);

export function normalSkill(operator) {
  if (operator?.stars !== 6) return null;
  const branch = operator.subProfession;
  const kind = inactive.has(branch) ? 'inactive' : healing.has(branch) ? 'healing' : 'damage';
  const hits = branch === '剑豪' ? 2 : 1;
  const damageType = arts.has(branch) || operator.id === 'char_4247_oxi' ? 'arts' : 'physical';
  const note = notes.get(branch) ?? '';
  const desc = kind === 'inactive' ? `${branch}未开技能时不攻击。`
    : kind === 'healing' ? `${branch}普通攻击治疗友方，不对敌造成伤害。`
    : `${branch}本体一次普攻：${hits} 段${damageType === 'arts' ? '法术' : '物理'}主击。${note}`;
  return {
    id: 'normal', name: '普通攻击', normal: { kind, hits: kind === 'damage' ? hits : 0, damageType: kind === 'damage' ? damageType : null },
    levels: [{ level: 1, label: '无技能加成', desc, duration: null }],
  };
}
