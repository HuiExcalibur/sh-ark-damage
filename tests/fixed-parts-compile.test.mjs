import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileRules } from '../src/tools/build-skill-rules.mjs';
import { PRTS_OPERATORS } from '../src/runtime/data/prts-operators.js';
import { cleanInline } from '../src/tools/parsers/wikitext.mjs';
import { fixedApproval, resolveFixedReference } from '../src/runtime/mechanics/fixed-approval.js';
import { fingerprint } from '../src/tools/skill-source.mjs';

const read = async path => JSON.parse(await readFile(new URL('../' + path, import.meta.url), 'utf8'));
const inventory = (await read('src/tools/source/skill-inventory.json')).rows;
const audits = (await read('reports/skill-effects.json')).rows;
const approvals = await read('src/tools/skill-approvals.json');

const FIXED_IDS = [
  'char_4082_qiubai:sk2',
  'char_1050_chen3:sk2',
  'char_4247_oxi:sk2',
  'char_1044_hsgma2:sk3',
];
const approvalById = new Map(approvals.map(item => [item[0], item]));
const inventoryById = new Map(inventory.map(row => [row.id, row]));
const auditSubset = ids => audits.filter(row => ids.includes(row.id));
const fixedApprovals = FIXED_IDS.map(id => structuredClone(approvalById.get(id)));
const fixedInventory = FIXED_IDS.map(id => structuredClone(inventoryById.get(id)));
const mutated = (id, patch) => {
  const approval = structuredClone(approvalById.get(id));
  patch(approval[5]);
  return approval;
};
const rejects = (approval, pattern, inventoryRows = inventory, auditRows = auditSubset([approval[0]])) => {
  assert.throws(() => compileRules(inventoryRows, auditRows, [approval]), pattern);
};

const ZERO = Array(10).fill(0);
const ONE = Array(10).fill(1);
const QIUBAI_SCALE = [1.5, 1.65, 1.8, 1.95, 2.1, 2.25, 2.4, 2.6, 2.8, 3];
const QIUBAI_ATK = [60, 65, 70, 75, 80, 85, 90, 100, 120, 140];
const CHEN3_SCALE = [3.5, 3.6, 3.7, 3.9, 4, 4.1, 4.3, 4.5, 4.6, 4.8];
const CHEN3_ATK = [200, 210, 220, 230, 240, 250, 260, 270, 280, 300];
const OXI_ATK = [30, 32, 35, 37, 40, 43, 47, 50, 55, 60];
const OXI_SCALE = [1.4, 1.5, 1.6, 1.7, 1.9, 2.1, 2.3, 2.5, 2.7, 3];
const HSGMA2_ATK = [120, 130, 140, 150, 160, 170, 180, 190, 210, 230];

const EXPECTED = {
  'char_4082_qiubai:sk2': {
    kind: 'primary', referenceId: 'open', duration: 5,
    top: { atk: ZERO, scale: QIUBAI_SCALE, hits: ONE, damageType: 'arts' },
    parts: [
      { id: 'open', name: '开场法击', atk: ZERO, scale: QIUBAI_SCALE, hits: 1, damageType: 'arts' },
      { id: 'window', name: '持续普攻', atk: QIUBAI_ATK, scale: ONE, hits: 1, damageType: 'physical' },
      { id: 'end', name: '收尾物击', atk: QIUBAI_ATK, scale: QIUBAI_SCALE, hits: 1, damageType: 'physical', at: 4.88 },
    ],
  },
  'char_1050_chen3:sk2': {
    kind: 'primary', referenceId: 'open', duration: 6,
    top: { atk: ZERO, scale: CHEN3_SCALE, hits: Array(10).fill(10), damageType: 'arts' },
    parts: [
      { id: 'open', name: '十连斩', atk: ZERO, scale: CHEN3_SCALE, hits: 10, damageType: 'arts' },
      { id: 'window', name: '移动后普攻', atk: CHEN3_ATK, scale: ONE, hits: 1, damageType: 'arts' },
    ],
  },
  'char_4247_oxi:sk2': {
    kind: 'primary', referenceId: 'window', duration: 5,
    top: { atk: OXI_ATK, scale: ONE, hits: ONE, damageType: 'arts' },
    parts: [
      { id: 'open', name: '受击反击', atk: ZERO, scale: OXI_SCALE, hits: 1, damageType: 'arts' },
      { id: 'window', name: '阻挡普攻', atk: OXI_ATK, scale: ONE, hits: 1, damageType: 'arts' },
    ],
  },
  'char_1044_hsgma2:sk3': {
    kind: 'steady', referenceId: 'window', duration: 32,
    top: { atk: HSGMA2_ATK, scale: ONE, hits: Array(10).fill(2), damageType: 'arts', aspd: ZERO, intervalAdd: ZERO },
    parts: [
      { id: 'window', name: '关闭前二连', atk: HSGMA2_ATK, scale: ONE, hits: 2, damageType: 'arts' },
      { id: 'after', name: '关闭后四连', atk: HSGMA2_ATK, scale: ONE, hits: 4, damageType: 'arts', duration: 11 },
    ],
  },
};

test('固定分段仅四项白名单，compileRules 十档产物与口径一致，塔露拉按文本取 5 秒', () => {
  const fixedApprovalIds = approvals
    .filter(item => item[5]?.composition?.type === 'fixed')
    .map(item => item[0])
    .sort();
  assert.deepEqual(fixedApprovalIds, [...FIXED_IDS].sort());

  const oxiRow = inventoryById.get('char_4247_oxi:sk2');
  for (const [index, level] of oxiRow.levels.entries()) {
    const label = `char_4247_oxi:sk2 Lv${index + 1}`;
    assert.equal(level.duration, null, label);
    assert.ok(cleanInline(level.source).includes('之后5秒内'), label);
  }

  const compiled = compileRules(fixedInventory, auditSubset(FIXED_IDS), fixedApprovals);
  assert.deepEqual([...compiled.keys()].sort(), [...FIXED_IDS].sort());
  for (const id of FIXED_IDS) {
    const rule = compiled.get(id);
    const expected = EXPECTED[id];
    const declared = fixedApproval(...id.split(':'));
    assert.ok(declared, id);
    assert.equal(declared.kind, expected.kind, id);
    assert.equal(declared.referenceId, expected.referenceId, id);
    assert.equal(declared.duration, expected.duration, id);
    assert.equal(rule.kind, expected.kind, id);
    assert.equal(rule.levels.length, 10, id);
    for (const [index, level] of rule.levels.entries()) {
      const label = `${id} Lv${index + 1}`;
      assert.equal(level.atk, expected.top.atk[index], label + ' atk');
      assert.equal(level.scale, expected.top.scale[index], label + ' scale');
      assert.equal(level.hits, expected.top.hits[index], label + ' hits');
      assert.equal(level.damageType, expected.top.damageType, label + ' damageType');
      if (expected.top.aspd) assert.equal(level.aspd, expected.top.aspd[index], label + ' aspd');
      if (expected.top.intervalAdd) assert.equal(level.intervalAdd, expected.top.intervalAdd[index], label + ' intervalAdd');
      const composition = level.composition;
      assert.deepEqual(Object.keys(composition).sort(), ['duration', 'parts', 'type'], label);
      assert.equal(composition.type, 'fixed', label);
      assert.equal(composition.duration, expected.duration, label);
      assert.equal(composition.parts.length, expected.parts.length, label);
      composition.parts.forEach((part, partIndex) => {
        const expectedPart = expected.parts[partIndex];
        const target = {
          id: expectedPart.id,
          name: expectedPart.name,
          atk: expectedPart.atk[index],
          scale: expectedPart.scale[index],
          hits: expectedPart.hits,
          damageType: expectedPart.damageType,
        };
        if (expectedPart.at !== undefined) target.at = expectedPart.at;
        if (expectedPart.duration !== undefined) target.duration = expectedPart.duration;
        assert.deepEqual(part, target, `${label} ${expectedPart.id}`);
      });
      const referencePart = composition.parts.find(part => part.id === expected.referenceId);
      assert.ok(referencePart, `${label} reference part`);
      assert.equal(referencePart.hits, level.hits, `${label} reference hits`);
      assert.equal(referencePart.damageType, level.damageType, `${label} reference damageType`);
      assert.equal(referencePart.atk, level.atk, `${label} reference atk`);
      assert.equal(referencePart.scale, level.scale, `${label} reference scale`);
    }
  }
});

test('修改审批副本的分段缺项、错误标识/类型/倍率/时点/时长会被 compileRules 拒绝', () => {
  rejects(mutated('char_4082_qiubai:sk2', spec => {
    spec.composition.parts.pop();
  }), /fixed 分段数量未批准/);
  rejects(mutated('char_1050_chen3:sk2', spec => {
    spec.composition.parts[1].id = 'not-approved';
  }), /fixed 分段标识或顺序未批准/);
  rejects(mutated('char_1050_chen3:sk2', spec => {
    spec.composition.parts[1].damageType = 'physical';
  }), /fixed 分段伤害类型未批准/);
  rejects(mutated('char_4082_qiubai:sk2', spec => {
    spec.composition.parts[1].scale = 0;
  }), /fixed 分段倍率无效/);
  rejects(mutated('char_4082_qiubai:sk2', spec => {
    spec.composition.parts[1].duration = 5;
  }), /fixed 分段持续时间字段未批准/);
  rejects(mutated('char_4082_qiubai:sk2', spec => {
    spec.composition.parts[2].at = 5;
  }), /fixed 分段时点无效/);
  rejects(mutated('char_4082_qiubai:sk2', spec => {
    delete spec.composition.parts[2].at;
  }), /fixed 分段时点字段未批准/);
  rejects(mutated('char_1044_hsgma2:sk3', spec => {
    spec.composition.parts[1].duration = 10;
  }), /fixed 分段持续时间无效/);
  rejects(mutated('char_1044_hsgma2:sk3', spec => {
    delete spec.composition.parts[1].duration;
  }), /fixed 分段持续时间字段未批准/);
  const mismatchedPrimary = structuredClone(approvalById.get('char_4082_qiubai:sk2'));
  mismatchedPrimary[5].hits = 2;
  rejects(mismatchedPrimary, /fixed 参考段与主击不一致/);
});

test('固定分段核对表内时长，塔露拉要求表内无时长，非白名单技能不能启用固定分段', () => {
  const patchSkillDuration = (operatorId, skillId, duration, callback) => {
    const operator = PRTS_OPERATORS.find(item => item.id === operatorId);
    const skill = operator.skills.find(item => item.id === skillId);
    const original = skill.levels.map(level => level.duration);
    skill.levels.forEach(level => { level.duration = duration; });
    try {
      return callback();
    } finally {
      skill.levels.forEach((level, index) => { level.duration = original[index]; });
    }
  };
  const rowWithDuration = (id, duration) => {
    const row = structuredClone(inventoryById.get(id));
    row.levels.forEach(level => { level.duration = duration; });
    return [row];
  };

  const qiubai = structuredClone(approvalById.get('char_4082_qiubai:sk2'));
  patchSkillDuration('char_4082_qiubai', 'sk2', 6, () => {
    rejects(qiubai, /fixed 分段持续时间未批准/, rowWithDuration('char_4082_qiubai:sk2', 6));
  });
  const oxi = structuredClone(approvalById.get('char_4247_oxi:sk2'));
  patchSkillDuration('char_4247_oxi', 'sk2', 5, () => {
    rejects(oxi, /fixed 分段持续时间未批准/, rowWithDuration('char_4247_oxi:sk2', 5));
  });

  const injected = structuredClone(approvalById.get('char_4082_qiubai:sk1'));
  injected[5].composition = { type: 'fixed', parts: [] };
  rejects(injected, /fixed 分段未批准或技能类型不符/, [structuredClone(inventoryById.get('char_4082_qiubai:sk1'))], []);

  const oxiText = structuredClone(inventoryById.get('char_4247_oxi:sk2'));
  const oxiTextApproval = structuredClone(approvalById.get('char_4247_oxi:sk2'));
  const oxiSkill = PRTS_OPERATORS.find(item => item.id === 'char_4247_oxi').skills.find(item => item.id === 'sk2');
  const originalDesc = oxiSkill.levels.map(level => level.desc);
  try {
    oxiText.levels.forEach((level, index) => {
      const source = cleanInline(level.source).replaceAll('之后5秒内', '之后6秒内');
      level.source = source;
      oxiSkill.levels[index].desc = source;
    });
    oxiTextApproval[4] = fingerprint(oxiText);
    rejects(oxiTextApproval, /fixed 分段持续时间未批准/, [oxiText]);
  } finally {
    oxiSkill.levels.forEach((level, index) => { level.desc = originalDesc[index]; });
  }
});

test('共享固定分段声明深冻结，resolveFixedReference 按声明审核并拒绝篡改', () => {
  const compiled = compileRules(fixedInventory, auditSubset(FIXED_IDS), fixedApprovals);
  for (const id of FIXED_IDS) {
    const [operatorId, skillId] = id.split(':');
    const approval = fixedApproval(operatorId, skillId);
    assert.ok(approval, id);
    assert.ok(Object.isFrozen(approval), id);
    assert.ok(Object.isFrozen(approval.parts), id);
    approval.parts.forEach(part => assert.ok(Object.isFrozen(part), id));
  }
  assert.equal(fixedApproval('char_000_none', 'sk1'), undefined);
  assert.equal(fixedApproval(undefined, 'sk2'), undefined);

  for (const id of FIXED_IDS) {
    const [operatorId, skillId] = id.split(':');
    const referenceId = fixedApproval(operatorId, skillId).referenceId;
    for (const level of compiled.get(id).levels) {
      assert.equal(resolveFixedReference({
        operatorId, skillId, composition: structuredClone(level.composition),
      }), referenceId, id);
    }
  }

  const rejectRef = (id, patch, pattern) => {
    const [operatorId, skillId] = id.split(':');
    const composition = structuredClone(compiled.get(id).levels[0].composition);
    patch(composition);
    assert.throws(() => resolveFixedReference({ operatorId, skillId, composition }), pattern, id);
  };

  assert.throws(() => resolveFixedReference({
    operatorId: 'char_4082_qiubai', skillId: 'sk1',
    fixedApproved: true, executionType: 'fixed', referenceId: 'open',
    composition: structuredClone(compiled.get('char_4082_qiubai:sk2').levels[0].composition),
  }), /固定分段技能未获批准/);
  rejectRef('char_4082_qiubai:sk2', composition => { composition.type = 'overload'; }, /固定分段类型无效/);
  rejectRef('char_4082_qiubai:sk2', composition => { composition.duration = 6; }, /固定分段阶段次序或结构无效/);
  rejectRef('char_4082_qiubai:sk2', composition => { composition.parts.reverse(); }, /固定分段阶段次序或结构无效/);
  rejectRef('char_1050_chen3:sk2', composition => { composition.parts[1].id = 'end'; }, /固定分段阶段次序或结构无效/);
  rejectRef('char_1050_chen3:sk2', composition => { composition.parts.pop(); }, /固定分段阶段次序或结构无效/);
  rejectRef('char_4082_qiubai:sk2', composition => { composition.parts[0].hits = 2; }, /固定分段阶段命中次数无效/);
  rejectRef('char_4082_qiubai:sk2', composition => { composition.parts[1].damageType = 'arts'; }, /固定分段阶段伤害类型无效/);
  rejectRef('char_4082_qiubai:sk2', composition => { composition.parts[2].at = 5; }, /固定分段阶段时点无效/);
  rejectRef('char_4082_qiubai:sk2', composition => { delete composition.parts[2].at; }, /固定分段阶段时点无效/);
  rejectRef('char_4082_qiubai:sk2', composition => { composition.parts[0].at = 0; }, /固定分段阶段时点无效/);
  rejectRef('char_1044_hsgma2:sk3', composition => { composition.parts[1].duration = 10; }, /固定分段阶段持续时间无效/);
  rejectRef('char_1044_hsgma2:sk3', composition => { delete composition.parts[1].duration; }, /固定分段阶段持续时间无效/);
  rejectRef('char_1044_hsgma2:sk3', composition => { composition.parts[0].duration = 32; }, /固定分段阶段持续时间无效/);
  rejectRef('char_4082_qiubai:sk2', composition => { composition.approved = true; }, /固定分段接口包含未支持字段/);
  rejectRef('char_4082_qiubai:sk2', composition => { composition.referenceId = 'open'; }, /固定分段接口包含未支持字段/);
  rejectRef('char_4082_qiubai:sk2', composition => { composition.parts[0].approved = true; }, /固定分段阶段包含未支持字段/);
});
