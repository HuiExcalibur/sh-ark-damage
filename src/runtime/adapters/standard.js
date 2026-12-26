/** 通用模式：不追加任何模式效果。伤害由干员、技能、外部增益与附加伤害、敌方抗性四部分结算。 */
export const standardAdapter = {
  id: 'standard',
  name: '通用模式',
  tagline: 'STANDARD',
  description: '只按干员、技能、外部增益与附加伤害、敌方抗性四部分结算；不追加任何玩法专属规则。',
  defaultFps: 30,
  defaultState: {},
  getFields() {
    return [];
  },
  afterFieldChange(state) {
    return state;
  },
  evaluate() {
    return { effects: [], warnings: [], notes: [], hooks: {} };
  },
};
