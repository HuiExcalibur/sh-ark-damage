import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { ok, strictEqual, deepStrictEqual } from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { fingerprint, parameter } from './skill-source.mjs';
import { markers as parseMarkers } from './build-skill-inventory.mjs';
import { cleanInline } from './parsers/wikitext.mjs';
import { PRTS_OPERATORS } from '../runtime/data/prts-operators.js';
import { PRTS_INTRINSICS } from './source/prts-intrinsics.js';
import { compileSkillTemplates } from './skill-templates.mjs';
import { SKILL_TEMPLATE, SKILL_TEMPLATE_BY_KIND } from '../public/skill-templates.js';
import { fixedApproval } from '../runtime/mechanics/fixed-approval.js';
import { applySteadyDuration, applySteadyStrategy } from './steady-rules.mjs';

const file = name => new URL('../../' + name, import.meta.url);
const load = async name => JSON.parse(await readFile(file(name),'utf8'));

function templateSlotsMatch(candidate, legacy) {
  if (candidate.length !== legacy.length) return false;
  return candidate.every((level, index) => {
    if (Array.isArray(level) || typeof level === 'number') return isDeepStrictEqual(level, legacy[index]);
    return Object.entries(level).every(([slot, value]) => isDeepStrictEqual(value, legacy[index]?.[slot]));
  });
}

function mergeTemplateLevel(candidate, legacy) {
  return candidate && typeof candidate === 'object' && !Array.isArray(candidate)
    ? { ...legacy, ...candidate }
    : candidate ?? legacy;
}

const normalWindows = {
  'char_4072_ironmn:sk2': ['physical','atk',/攻击力\+(\d+)%，防御力\+\d+%，攻击所有阻挡的敌人/, '只算一个阻挡目标，不计装置回技力'],
  'char_4072_ironmn:sk3': ['physical','both',/开启时立即获得一个装置，攻击力\+(\d+)%，攻击速度\+(\d+)$/, '只算白铁物理普攻，不计装置群体物伤'],
  'char_4212_nasti:sk1': ['physical','atk',/攻击力\+(\d+)%，防御力\+\d+%，同时攻击阻挡的所有敌人/, '只算一个阻挡目标，不叠加装置效果'],
  'char_4212_nasti:sk3': ['physical','atk',/攻击力\+(\d+)%，防御力\+\d+%；小工程师/, '仅本体物理攻击，不计装置和回复'],
  'char_4246_dminon:sk3': ['physical','both',/攻击力\+(\d+)%，攻击速度\+(\d+)，同时攻击“国度”上的所有敌人/, '只算国度上的一个敌人，不计受击扩散反伤；实质坍缩按条件输入计入'],
  'char_225_haak:sk2': ['physical',null,/友方单位用500的攻击力攻击15次，之后持续时间内使自身和目标防御力和生命上限/, '仅算增益期间对敌普攻，15次攻击的目标是友方，不计随机天赋'],
  'char_225_haak:sk3': ['physical','both',/友方单位用500的攻击力攻击15次，之后持续时间内使自身和目标攻击力\+(\d+)%，攻击速度\+(\d+)/, '假定15次友方攻击已完成，只算增益期间对敌普攻，不计随机天赋'],
  'char_127_estell:sk2': ['physical', 'atk', /^攻击力\+(\d+)%，不再成为其他角色的治疗目标$/, '仅算一个阻挡目标，不计禁疗与击杀回血'],
  'char_185_frncat:sk2': ['arts', 'atk', /^攻击力和防御力各\+(\d+)%$/, '未计天赋概率二连击'],
  'char_110_deepcl:sk2': ['arts', null, /^攻击范围扩大，攻击范围内的友方单位获得\d+%的物理闪避$/, '只算本体普攻，不计触手与友方闪避'],
  'char_115_headbr:sk2': ['physical', 'atk', /^技能持续时间内逐渐获得\d+点部署费用 所有先锋干员攻击力和防御力\+(\d+)%，并在击杀敌人时额外获得1点部署费用$/, '自身享受先锋加攻，不计队友与回费收益'],
  'char_164_nightm:sk1': ['arts', null, /^每次攻击对敌人造成伤害的同时会对范围内至多\d+名友方单位恢复相当于自身攻击力\d+%的生命值$/, '不计治疗；回血比例不是攻击倍率'],
  'char_220_grani:sk2': ['physical', 'atk', /^攻击范围缩短，攻击力和防御力\+(\d+)%，阻挡数\+1，同时攻击阻挡的所有敌人$/, '仅算一个阻挡目标，不计其他目标及回费'],
  'char_355_ethan:sk2': ['physical', 'atk', /^攻击力\+(\d+)%，天赋的触发几率提升至[\d.]+倍$/, '不计其他目标及概率束缚'],
  'char_1026_gvial2:sk1': ['physical', 'atk', /^攻击力\+(\d+)%，每次攻击治疗自身相当于造成伤害\d+%的生命值$/, '已计入战地巨斧基础加攻；不计每多阻挡一个敌人的额外加成、自疗或其他目标'],
  'char_4102_threye:sk2': ['arts', 'aspd', /^攻击速度\+(\d+)，额外攻击一名目标，每次攻击附带\d+%攻击力的凋亡损伤$/, '已计入隐居者；不计额外目标、凋亡损伤和条件天赋'],
  'char_4133_logos:sk3': ['arts', 'atk', /^攻击范围扩大，攻击力\+(\d+)%，同时攻击[34]个目标，使攻击范围内敌方子弹的飞行速度大幅降低、并在技能结束时将其全部清除$/, '只算单一目标本体法术攻击；语汇演化与剜魂具辞按条件输入计入，不计其他目标与子弹减速/清除'],
  'char_4199_makiri:sk2': ['physical', 'atk', /^逐渐回复总共15点部署费用，攻击力\+(\d+)%，每秒恢复\d+%的最大生命值；技能开启时立即使待部署区所有重装与辅助干员费用-1，并且最大生命值\+\d+%（生命加成最多叠加2次，持续至下次撤退）$/, '不计回费、自疗与待部署单位增益'],
  'char_4056_titi:sk1': ['arts', 'atk', /^攻击力\+(\d+)%，每次攻击有\d+%概率使目标沉睡[\d.]+秒$/, '只算单一目标本体法术攻击；凝固的时光附伤按条件输入计入，不计沉睡施加与条件攻速'],
};

function compileNormalWindow(id, desc, duration, audit) {
  const [damageType, stat, pattern, omission] = normalWindows[id];
  const match = pattern.exec(desc);
  ok(duration > 0 && !audit?.warnings.length && match, id);
  return { damageType, atk: stat === 'atk' || stat === 'both' ? +match[1] : 0, aspd: stat === 'both' ? +match[2] : stat === 'aspd' ? +match[1] : 0, omission };
}

const strikePatterns = {
  'char_340_shwaz:sk1': [/^下一次攻击的攻击力提高至(\d+)%，且天赋发动概率提高至\d+%$/, 'physical'],
  'char_4039_horn:sk1': [/^下次攻击时造成(\d+)%攻击力的物理伤害，若为远程攻击则溅射范围扩大且在周围产生一个持续\d+秒的照明区域使敌人隐匿失效 可充能\d+次$/, 'physical'],
  'char_4009_irene:sk1': [/^下一次攻击对目标造成相当于攻击力(\d+)%的物理伤害并使其浮空1秒，再对其追加一次相当于攻击力\1%的物理伤害$/, 'physical', 2],
  'char_157_dagda:sk1': [/^使下次受到的物理伤害减少\d+%，触发后下次攻击的攻击力提高至(\d+)%$/, 'physical'],
  'char_4100_caper:sk1': [/^下次攻击的攻击力提高至(\d+)%$/, 'physical'],
  'char_446_aroma:sk1': [/^下次攻击造成相当于攻击力(\d+)%的法术伤害，对空中敌人额外造成相当于攻击力\d+%的法术伤害 可充能2次$/, 'arts'],
  'char_1035_wisdel:sk1': [/^下次攻击额外造成2次余震并使所有目标晕眩[\d.]+秒，此次攻击的溅射范围略微扩大且余震伤害变为攻击力的\d+%$/, 'physical'],
  'char_1019_siege2:sk1': [/^下次攻击对四周所有地面敌人额外造成相当于攻击力\d+%的真实伤害$/, 'arts'],
  'char_4026_vulpis:sk1': [/^下次攻击额外造成攻击力\d+%的法术伤害，并获得1点部署费用 可充能3次$/, 'physical'],
  'char_1042_phatm2:sk1': [/^下次攻击造成两次相当于攻击力(\d+)%的法术伤害并使目标束缚[\d.]+秒，该次束缚期间目标受到的神经损伤提升至[\d.]+倍，优先攻击未处于爆发期间的敌人$/, 'arts', 2],
  'char_4204_mantra:sk1': [/^下次攻击造成攻击力(\d+)%的法术伤害并附带伤害\d+%的神经损伤，若目标处于神经损伤爆发期间则额外造成\d+%攻击力的元素伤害$/, 'arts'],
  'char_4211_snhunt:sk1': [/^下次攻击的攻击力提高至(\d+)%$/, 'physical'],
  'char_4223_botany:sk1': [/^下一次攻击造成相当于攻击力(\d+)%的法术伤害并附带\d+%攻击力的侵蚀损伤；若目标未受到侵蚀损伤，则额外造成相当于攻击力\d+%的法术伤害并附带\d+%攻击力的侵蚀损伤$/, 'arts'],
  'char_4231_clemnt:sk1': [/^下次攻击的攻击力提高至(\d+)%并造成相当于物理伤害\d+%的侵蚀损伤$/, 'physical'],
};

function compileStrikePrimary(id, desc, duration) {
  const rule = strikePatterns[id];
  if (!rule) return null;
  const [pattern, damageType, hits = 1] = rule;
  const match = pattern.exec(desc);
  if (!match || duration) throw new Error(`${id} 下次攻击主击原文变更`);
  // No capture: only the additional effect is modified by the skill.
  const scale = match[1] === undefined ? 1 : Number(match[1]) / 100;
  return { damageType, hits, scale };
}

function compileLevel(kind, l, audit, id) {
  const desc = cleanInline(l.source);
  if (kind==='droneScenarios') {
    const count=desc.match(/浮游单元\+(\d+)/);
    const atk=desc.match(/攻击力\+(\d+)%/);
    ok(id.startsWith('char_377_gdglow:') && count && atk && desc.includes('自爆') && desc.includes('释放浮游单元锁定敌人攻击'),id);
    return {count:1+Number(count[1]),atk:Number(atk[1]),body:!desc.startsWith('停止攻击'),locked:true};
  }
  if(kind==='droneVolley') {
    const match=desc.match(/^下次攻击造成相当于攻击力(\d+)%的法术伤害，并连续攻击两次 可充能\d+次$/);
    ok(match && !l.duration,id);
    return {scale:Number(match[1])/100,hits:2,count:1,locked:false,damageType:'arts'};
  }
  if (kind==='drone') {
    const atk=desc.match(/攻击力\+(\d+)%/);
    const extra=desc.match(/^浮游单元\+(\d+)/);
    const locked=desc.includes('释放浮游单元锁定敌人攻击');
    const speed=desc.match(/攻击速度\+(\d+)/);
    ok(atk && l.duration>0 && (locked || /^攻击力\+\d+%(?:，攻击速度\+\d+)?$/.test(desc)) && !/过载|自爆/.test(desc),id);
    return {atk:+atk[1],aspd:Number(speed?.[1]??0),count:1+Number(extra?.[1]??0),locked};
  }
  if (kind==='procWindow') {
    const multi=/^攻击力\+(\d+)%，攻击变为(\d+)连射，并获得迷彩$/.exec(desc);
    const boost=/^技能持续时间内逐渐获得\d+点部署费用，攻击力\+(\d+)%，攻击速度\+(\d+)，第一天赋的触发几率提升至([\d.]+)倍$/.exec(desc);
    ok(l.duration>0 && (multi || boost),id);
    return multi ? {atk:+multi[1],hits:+multi[2],aspd:0} : {atk:+boost[1],hits:1,aspd:+boost[2],chanceMult:+boost[3]};
  }
  if(kind==='solo') {
    const match=/^攻击力\+(\d+)%，攻击距离\+1，攻击目标数\+1，仅攻击到一个敌人时对其攻击力提升至(\d+)%$/.exec(desc);
    ok(match && l.duration>0,id);
    return {atk:Number(match[1]),scale:Number(match[2])/100};
  }
  if(kind==='scatter') {
    const op=PRTS_INTRINSICS.find(o=>o.id===id.split(':')[0]);
    const scale=trait=>Number(trait.text.match(/对自己前方一横排的敌人攻击力提升至(\d+)%/)?.[1])/100;
    const baseScale=scale(op.trait),moduleScale=scale(op.modules.find(m=>m.type==='RPR-X').trait);
    ok(baseScale>1 && moduleScale>1 && l.duration>0,id);
    const all=/^攻击力\+(\d+)%，攻击时对攻击范围内的所有敌人应用特性加成$/.exec(desc);
    if(all) return {atk:Number(all[1]),hits:1,baseScale,moduleScale};
    const double=/^普通攻击变为二连击，且攻击间隔[^()]+缩短\((-?[\d.]+)\)$/.exec(desc);
    ok(double && l.markers.some(m=>m.symbol==='+' && Number(m.algorithm.replace(/[()]/g,''))===Number(double[1])),id);
    return {atk:0,hits:2,intervalAdd:Number(double[1])};
  }
  if(kind==='shock') {
    const op=PRTS_INTRINSICS.find(o=>o.id===id.split(':')[0]);
    ok(op.trait.text.includes('第二次为余震，伤害降低至攻击力的一半') && op.modules.some(m=>m.type==='BOM-X' && m.trait.text.includes('后两次为余震，伤害降低至攻击力的50%')),id);
    const magic=/^下次攻击额外造成一次相当于攻击力(\d+)%的法术伤害$/.exec(desc);
    if (magic && !l.duration) return {arts:Number(magic[1])/100,extra:0};
    if (id==='char_391_rosmon:sk3') {
      const hit=desc.match(/^攻击间隔缩短\(-50%\)，攻击力\+(\d+)%/);
      ok(hit && l.duration>0 && desc.includes('阻挡的敌人防御力-160') &&
        l.markers.some(m=>m.symbol==='*' && m.before.endsWith('攻击间隔') && m.algorithm==='(-50%)'),id);
      return {interval:['directPct',-0.5],atk:Number(hit[1]),extra:0};
    }
    const splash=/^攻击间隔增大\(\+(\d+)%\)，攻击力\+(\d+)%，溅射范围扩大，每次攻击额外造成(\d+)次余震/.exec(desc);
    ok(splash && l.duration>0 && l.markers.some(m=>m.symbol==='*' && m.before.endsWith('攻击间隔') && m.algorithm===splash[1]+'%'),id);
    return {interval:['directPct',Number(splash[1])/100],atk:Number(splash[2]),extra:Number(splash[3])};
  }
  if (kind==='nextHit') {
    const primary=compileStrikePrimary(id,desc,l.duration);
    if(primary) return primary;
    ok(!l.duration && /^下(?:一)?次/.test(desc) && !audit?.warnings.length,id);
    // Match the attack before any secondary heal or separate target's ratio.
    const direct=desc.match(/造成相当于攻击力(\d+)%的(物理|法术)?伤害/);
    const basic=desc.match(/攻击力(?:提高至|提升至)(\d+)%/);
    const double=desc.match(/变为攻击力(\d+)%的二连击/);
    const triple=desc.match(/三连击，每次造成相当于(\d+)%攻击力的物理伤害/);
    const scale=Number((direct??basic??double??triple)?.[1])/100;
    const hits=triple?3:double||desc.includes('额外攻击一次')?2:Number(desc.match(/变为(\d+)连射/)?.[1]??1);
    const type=direct?.[2] ?? (['char_472_pasngr:sk1','char_135_halo:sk1','char_4079_haini:sk1','char_350_surtr:sk1'].includes(id)?'法术':'物理');
    ok(scale>0 && hits>=1 && hits<=3,id);
    return {hits,scale,damageType:type==='法术'?'arts':'physical'};
  }
  if (kind==='fixedWindow') {
    if (normalWindows[id]) return compileNormalWindow(id,desc,l.duration,audit);
    // Elemental buildup is not the multiplier of the operator's own attack.
    if (id==='char_2026_yu:sk1') {
      ok(l.duration>0 && /每次受到攻击对目标造成相当于余攻击力\d+%的灼燃损伤$/.test(desc),id);
      return {atk:0,aspd:0};
    }
    if (id==='char_4146_nymph:sk3' || id==='char_1042_phatm2:sk3') {
      const m=id==='char_4146_nymph:sk3'
        ? /^攻击范围扩大，攻击力\+(\d+)%，攻击速度\+(\d+)，同时攻击2个目标，若目标处于凋亡损伤爆发期间，攻击造成元素伤害$/.exec(desc)
        : /^攻击范围扩大，攻击力\+(\d+)%，优先攻击未处于损伤爆发期间的敌人，.*每秒受到攻击力10%的神经损伤/.exec(desc);
      ok(l.duration>0 && m,id);
      return {atk:Number(m[1]),aspd:Number(m[2]??0)};
    }
    const clauses=desc.split(/，(?!使至多)/);
    const stats={};
    ok(l.duration>0 && !audit?.warnings.length,id);
    for (const clause of clauses) {
      if (id==='char_1037_amiya3:sk1' && /^每次攻击时额外治疗自身周围一定范围内所有我方相当于攻击力\d+%的生命$/.test(clause)) continue;
      if (id==='char_4241_renatu:sk2' && /^同时攻击两名敌人；技能持续期间.*被束缚[\d.]+秒$/.test(clause)) continue;
      const m=/^(攻击力|攻击速度|防御力|法术抗性)\+(\d+)(%?)$/.exec(clause);
      ok(m && !Object.hasOwn(stats,m[1]) && (m[1]==='攻击速度')===!m[3],id);
      stats[m[1]]=Number(m[2]);
    }
    ok(stats.攻击力 || stats.攻击速度,id);
    return {atk:stats.攻击力??0,aspd:stats.攻击速度??0};
  }
  if(kind==='healingStrike') {
    const m=/^下次攻击的攻击力提升至(\d+)%，且触发的特性额外治疗一个目标$/.exec(desc);
    ok(m && !l.duration,id);
    return {hits:1,damageType:'arts',scale:Number(m[1])/100};
  }
  if (kind === 'follow') {
    const extra=desc.match(/相当于(?:伊内丝)?攻击力(\d+)%的法术伤害/) ?? desc.match(/相当于火哨(\d+)%攻击力的法术伤害/);
    const primary=desc.match(/造成(\d+)%攻击力的物理伤害/);
    const seconds=desc.match(/持续(\d+)秒|目标(\d+)秒内/);
    ok(!l.duration && extra && (desc.includes('每秒') ? seconds : desc.includes('额外造成一次')),id);
    return [{damageType:'physical',scale:primary?Number(primary[1])/100:1},
      {damageType:'arts',scale:Number(extra[1])/100,hits:seconds?Number(seconds[1]??seconds[2]):1}];
  }
  if (kind === 'periodic') {
    const textSeconds=desc.match(/持续(\d+)秒的孢子群/);
    const duration=textSeconds?Number(textSeconds[1]):l.duration;
    const magic=desc.match(/相当于攻击力(\d+)%的法术伤害/);
    const physical=desc.match(/攻击力\+(\d+)%.*每秒受到一次攻击/);
    ok(Number.isInteger(duration) && duration>0 && desc.includes('每秒') && (magic || physical),id);
    return {duration,damageType:physical?'physical':'arts',scale:magic?Number(magic[1])/100:1,atk:physical?Number(physical[1]):0};
  }
  if (kind === 'progression') {
    ok(l.duration>0,id);
    const pair=desc.match(/攻击变为(\d+)连射，击中目标(\d+)次后技能剩余时间内攻击变为(\d+)连射/);
    if(pair) return {type:'hits',initial:Number(pair[1]),threshold:Number(pair[2]),after:Number(pair[3])};
    const steal=desc.match(/偷取目标(\d+)点(攻击速度|防御力)。?（最多(\d+)点/);
    ok(steal,id);
    return {type:steal[2]==='攻击速度'?'aspd':'defense',step:Number(steal[1]),limit:Number(steal[3])};
  }
  if (kind === 'burst') {
    const matches=[...desc.matchAll(/造成(两次)?相当于(?:自己)?攻击力(\d+)%的(物理|法术|真实)的?伤害/g)];
    ok(!l.duration && matches.length===1,id);
    const [,twice,pct,type]=matches[0];
    return {hits:twice?2:1,scale:Number(pct)/100,damageType:({物理:'physical',法术:'arts',真实:'true'})[type]};
  }
  if (kind === 'ammo') {
    const ammo = desc.match(/攻击装有(\d+)发弹药/);
    ok(ammo && !l.duration,id);
    const data = {rounds:Number(ammo[1]),hits:1,scale:1,damageType:'physical',atk:0};
    const read = re => { const match=desc.match(re); ok(match,id); return Number(match[1]); };
    const consume = desc.match(/每次攻击消耗(\d+)发/);
    if (consume) {
      data.ammoCount = Number(ammo[1]);
      data.ammoPerRound = Number(consume[1]);
      ok(Number.isInteger(data.ammoPerRound) && data.ammoPerRound > 0, id);
      data.rounds = Math.ceil(data.ammoCount / data.ammoPerRound);
    }
    if (/攻击造成两次伤害/.test(desc)) data.hits = 2;
    switch (id) {
      case 'char_363_toddi:sk2':
        data.interval=['directPct',read(/攻击间隔稍微延长\(\+(\d+)%\)/)/100];
        data.scale=read(/发射龙矢对敌人造成相当于攻击力(\d+)%的物理伤害/)/100;
        data.extra=read(/对目标以及周围敌人造成相当于攻击力(\d+)%的物理伤害/)/100;
        break;
      case 'char_498_inside:sk1': data.scale=read(/每次攻击造成相当于攻击力(\d+)%的物理伤害/)/100; break;
      case 'char_498_inside:sk2':
        data.atk=read(/^攻击力\+(\d+)%/);
        data.interval=['directPct',-read(/攻击间隔略微缩短\(-(\d+)%\)/)/100];
        break;
      case 'char_1052_kalts2:sk2':
        data.atk=read(/攻击力\+(\d+)%/);
        data.damageType='true';
        data.scale=read(/敌人造成相当于攻击力(\d+)%的真实伤害/)/100;
        break;
      case 'char_4230_mcnist:sk1':
        data.hits=5;
        data.scale=read(/五连击的群体攻击，每次造成攻击力(\d+)%的范围物理伤害/)/100;
        break;
      case 'char_1013_chen2:sk1':
      case 'char_1013_chen2:sk2':
      case 'char_1013_chen2:sk3':
        data.atk = read(/攻击力\+(\d+)%/);
        break;
      default: throw Error(`未审弹药：${id}`);
    }
    return data;
  }
  if (kind === 'barrage') {
    const match = /^向周围寻找最近的敌方目标，对其发动(10)次连续斩击，每次造成相当于攻击力(\d+)%的物理伤害，并在最后一击时使目标晕眩[\d.]+秒$/.exec(desc);
    ok(match && !l.duration, id);
    return [Number(match[1]), Number(match[2])/100];
  }
  if (kind === 'strike' && id === 'char_010_chen:sk1') {
    const match = /^下次攻击使用刀鞘砸向敌人，造成相当于攻击力(\d+)%的物理伤害，令命中目标晕眩[\d.]+秒$/.exec(desc);
    ok(match && !l.duration, id);
    return Number(match[1])/100;
  }
  if (kind === 'sequence') {
    if (id === 'char_4121_zuole:sk3') {
      const slash = /^立刻对前方进行(\d+)次斩击，每次对最多\d+名敌人造成攻击力(\d+)%的物理伤害（最后一击系数加倍且使目标晕眩[\d.]+秒）/.exec(desc);
      ok(slash && !l.duration && Number(slash[1])>1,id);
      return [{damageType:'physical',hits:Number(slash[1])-1,scale:Number(slash[2])/100}, {damageType:'physical',scale:Number(slash[2])/50}];
    }
    if (id === 'char_4218_aigis:sk2') {
      const kick = /^锁定范围内一个目标，对其发射(\d+)枚导弹，每枚导弹造成相当于攻击力(\d+)%的物理伤害，之后自身飞踢向目标，对目标及目标周围敌人造成相当于攻击力(\d+)%的物理伤害$/.exec(desc);
      ok(kick && !l.duration,id);
      return [{damageType:'physical',hits:Number(kick[1]),scale:Number(kick[2])/100}, {damageType:'physical',scale:Number(kick[3])/100}];
    }
    const match = /^对前方范围内最多\d+名敌人造成相当于攻击力(\d+)%的物理和相当于攻击力(\d+)%的法术伤害$/.exec(desc);
    ok(id === 'char_010_chen:sk2' && match && !l.duration, id);
    return [{ damageType: 'arts', scale: Number(match[2])/100 }, { damageType: 'physical', scale: Number(match[1])/100 }];
  }
  if (kind === 'stats') {
    ok(audit?.eligible, `${id} 不再符合替换条件`);
    const effects = audit.levels.find(x => x.level === l.level).replacement;
    const values = effects.map(e => {
      ok(e.type === 'attack' && e.mode === 'directPct' || e.type === 'aspd' && e.mode === 'add',id);
      return e.type === 'attack' ? `攻击力+${Number((e.value*100).toFixed(6))}%` : `攻击速度+${e.value}`;
    });
    strictEqual(values.join('，'), desc, id);
    return [Number(((effects.find(e=>e.type==='attack')?.value ?? 0)*100).toFixed(6)), effects.find(e=>e.type==='aspd')?.value ?? 0];
  }
  if (kind === 'strike') {
    const match = /^下次攻击的攻击力提高至(\d+)%(?:，并回复自身[\d.]+%的生命|，并使目标停顿[\d.]+秒|，将目标朝攻击方向以小力度推开并造成[\d.]+秒停顿)?$/.exec(desc);
    ok(match && !l.duration, id);
    return Number(match[1])/100;
  }
  if (kind === 'volley') {
    const text = desc.replace(/ (?:可|可以)充能\d+次$/, '');
    const match = /^下次攻击时连续射击2次，每次射击造成相当于攻击力(\d+)%的物理伤害$/.exec(text)
      ?? /^下次攻击的攻击力提升至(\d+)%，并连续攻击两次$/.exec(text)
      ?? /^下次攻击造成相当于攻击力(\d+)%的物理伤害，并连续攻击[两三]次$/.exec(text)
      ?? /^下次攻击连续攻击两次，每次造成相当于攻击力(\d+)%的法术伤害$/.exec(text)
      ?? /^下次攻击对(?:目标|周围最多\d+名地面敌人)造成两次相当于攻击力(\d+)%的物理伤害$/.exec(text);
    ok(match && !l.duration, id);
    return [text.endsWith('三次') ? 3 : 2,Number(match[1])/100];
  }
  strictEqual(kind,'interval');
  const markers = l.markers.filter(m=>m.before.endsWith('攻击间隔'));
  strictEqual(markers.length,1,id);
  const { symbol,algorithm,display } = markers[0];
  const { value,percent } = parameter(algorithm);
  const shown = display.match(/\(([+*\-])([\d.]+%?)\)$/);
  ok(shown && (symbol === '**' || symbol === '*' && percent),id);
  const visible = parameter(shown[2]).value;
  const factor = symbol === '*' ? 1+value : value;
  ok(factor > 0 && Math.abs(factor - (shown[1]==='*' ? visible : 1+(shown[1]==='-'?-visible:visible))) < 1e-8, id);
  const timing = [symbol==='*'?'directPct':'finalMult', value];
  if (id === 'char_222_bpipe:sk3' || id === 'char_264_f12yin:sk3') {
    const hits = desc.match(/攻击变为(三|2)连击/);
    const atk = desc.match(/攻击力(?:和防御力)?\+(\d+)%/);
    ok(hits && atk && l.markers.some(m=>m.symbol==='*' && m.before.endsWith(id==='char_222_bpipe:sk3'?'攻击力和防御力':'攻击力') && m.algorithm===atk[1]+'%'),id);
    timing.push(hits[1]==='三'?3:2, Number(atk[1]));
  }
  return timing;
}

const nonBodyMarkers = new Map([
  ['char_003_kalts:sk2', /Mon3tr/], ['char_003_kalts:sk3', /Mon3tr/],
  ['char_1033_swire2:sk2', /香槟炸弹/], ['char_427_vigil:sk2', /狼群/],
  ['char_113_cqbw:sk2', /地雷/], ['char_4046_ebnhlz:sk2', /旧日残影/],
  ['char_4048_doroth:sk1', /陷阱/], ['char_4048_doroth:sk2', /陷阱/], ['char_4048_doroth:sk3', /陷阱/],
  ['char_2027_wang:sk1', /棋子/], ['char_2027_wang:sk2', /棋子/],
  ['char_4217_makoto:sk1', /俄耳甫斯/], ['char_4217_makoto:sk2', /塔纳托斯/], ['char_4217_makoto:sk3', /塔纳托斯/],
]);

export function compileZero(inventory, approvals) {
  const result = new Map();
  for (const [id,operator,name,kind,digest] of approvals) {
    const row = inventory.find(r=>r.id===id);
    const [opId,skillId] = id.split(':');
    const op = PRTS_OPERATORS.find(o=>o.id===opId);
    const skill = op?.skills.find(s=>s.id===skillId);
    ok(!result.has(id) && row?.operator===operator && op?.name===operator && skill?.name===name && row.name===name &&
      row.revision===op.source.revid && fingerprint(row)===digest, `${id} 零伤依据变更`);
    ok(['care','stop','utility','replacement','assist','blessing','nextHeal','bard','shield','trigger','controlTrap','aura','crabs','lowHpStop','guard','wolf','nonBody'].includes(kind) && row.levels.length===skill.levels.length,id);
    if (kind==='bard') {
      const intrinsic=PRTS_INTRINSICS.find(x=>x.id===opId);
      ok(op.subProfession==='吟游者' && intrinsic.trait.text.startsWith('不攻击'),id);
    }
    if (kind==='blessing') {
      const intrinsic=PRTS_INTRINSICS.find(x=>x.id===opId);
      ok(op.subProfession==='护佑者' && [intrinsic.trait,...intrinsic.modules.map(m=>m.trait)].every(t=>/技能开启后改为治疗/.test(t.text)),id);
    }
    for (const [i,l] of row.levels.entries()) {
      const text=cleanInline(l.source);
      strictEqual(text,skill.levels[i].desc,id);
      strictEqual(l.level,i+1,id);
      if(kind==='nonBody') ok(nonBodyMarkers.has(id) && nonBodyMarkers.get(id).test(text),`${id} 非本体零伤依据不符`);
      if(kind==='aura') ok(id==='char_242_otter:sk1' && row.trigger==='被动' && /^所有机械水獭获得\d+%的物理和法术闪避( 机械水獭周围四格的友军也获得同样的效果)?$/.test(text),id);
      if(kind==='crabs') ok(id==='char_452_bstalk:sk2' && l.duration===15 && /^立即在战术点周围四格的所有近战位临时召唤磐蟹（不包括战术点本身）；技能持续时间内回复总共\d+点部署费用，所有磐蟹的防御力\+\d+%$/.test(text),id);
      if(kind==='lowHpStop') ok(id==='char_455_nothin:sk1' && l.duration===5 && row.trigger==='自动触发' && text.startsWith('主动开启：当生命低于20%时自身停止攻击且不阻挡敌人') && !text.includes('伤害'),id);
      if(kind==='guard') ok(id==='char_003_kalts:sk1' && /^自身和Mon3tr的防御力\+\d+%，且自身获得\d+%的物理格挡$/.test(text),id);
      if(kind==='wolf') ok(id==='char_427_vigil:sk1' && /^立即获得\d+点部署费用，并增加一只“狼影”$/.test(text) && /战术点形态.*未达上限.*重设狼群生命值/.test(cleanInline(row.note)),id);
      if(kind==='nextHeal') ok(op.subProfession==='守护者' && /^下(?:一)?次攻击.*友方.*生命/.test(text) && !/伤害/.test(text),id);
      if(kind==='blessing') ok(!/造成|受到相当于.*伤害|每秒受到/.test(text),id);
      if(kind==='care') ok(op.profession==='医疗' && op.subProfession!=='咒愈师' && !/造成[^，。；]*?(物理|法术|真实)伤害|Mon3tr|反击/.test(text),id);
      if(kind==='stop') ok(text.startsWith('停止攻击') && !/伤害|反击|召唤/.test(text),id);
      if(kind==='bard') {
        const regen=id==='char_4134_cetsyr:sk1' && /^自身特性效果提高至\d+%，“微尘”的重生速度加快 持续时间无限$/.test(text);
        ok((regen || /鼓舞效果|伤害的\d+%直接转移/.test(text)) && !/造成|受到.*攻击力.*伤害/.test(text),id);
      }
      if(kind==='shield') ok(text.includes('停止攻击') && text.includes('屏障') && !/造成|反击/.test(text),id);
      if(kind==='controlTrap') ok(id==='char_4123_ela:sk1' && /^被动效果：陷阱触发时使周围所有目标停顿且物理与法术命中率-\d+%，持续[\d.]+秒 主动效果：立即获得一个陷阱$/.test(text),id);
      if(kind==='trigger') ok(/干员施加触发型效果/.test(text) && /屏障|技能变为自动开启/.test(text) && !/造成|伤害/.test(text),id);
      if(kind==='replacement') ok(/停止攻击|普通攻击替换为|替换当次攻击|普通攻击改为治疗友方单位/.test(text+row.note) && /治疗|回复|恢复/.test(text),id);
      if(kind==='assist') ok(/治疗|部署费用|晕眩|沉睡|术法充盈|每秒回复/.test(text) && !/造成.{0,25}伤害/.test(text),id);
      if(kind==='utility') ok(/^(立即获得\d+点部署费用|立即恢复最大生命的\d+%|获得一个诅咒娃娃)/.test(text),id);
    }
    result.set(id,{name,kind,handler:SKILL_TEMPLATE.zero,revision:row.revision,levels:row.levels.length});
  }
  return result;
}

function compileProfile(op,kind) {
  const innate=PRTS_INTRINSICS.find(o=>o.id===op.id);
  if(kind==='hunter' || kind==='scatter') {
    const hunter=kind==='hunter';
    strictEqual(op.subProfession,hunter?'猎手':'散射手');
    const pattern=hunter?/攻击时需要消耗子弹且攻击力提升至(\d+)%/:/对自己前方一横排的敌人攻击力提升至(\d+)%/;
    const base=Number(innate.trait.text.match(pattern)?.[1]);
    strictEqual(base,hunter?120:150);
    const values={none:base};
    for(const m of innate.modules) {
      const pct=Number(m.trait.text.match(pattern)?.[1]??base);
      strictEqual(pct,m.type==='HUN-Y'?133:m.type==='RPR-X'?160:base);
      values[m.type]=pct;
    }
    return {kind,values};
  }
  const sleep=kind==='sleep';
  ok(sleep ? op.id==='char_4056_titi' : kind==='talentAtk' && ['char_411_tomimi','char_4217_makoto'].includes(op.id),op.id);
  const talent=innate.talents[0];
  const pattern=sleep?/沉睡中的敌人每秒受到缇缇攻击力(\d+)%/:/攻击力\+(\d+)%/;
  const values={};
  for(const v of talent.variants.filter(v=>v.requirements.elite===2)) {
    const {moduleStage,moduleType}=v.requirements;
    const key=moduleStage?`${moduleType}${moduleStage}`:'none';
    const pct=[v.text,v.enhanced?.text].map(text=>Number(text?.match(pattern)?.[1]));
    ok(!values[key] && pct.every(n=>n>0) && pct[1]>pct[0],op.id);
    values[key]=pct;
  }
  ok(values.none && Number.isInteger(talent.potentialEnhanceAt),op.id);
  for(const m of innate.modules) for(const stage of [2,3]) ok(values[m.type.at(-1)+stage],op.id);
  return {kind,values,potential:talent.potentialEnhanceAt};
}

function compilePrimary(id, spec, count) {
  ok(spec && ['body','shot','tick','impact'].includes(spec.unit),`${id} 缺少结算单位`);
  ok(['physical','arts','true','elemental'].includes(spec.damageType),id);
  const hits=Array.isArray(spec.hits)?spec.hits:Array(count).fill(spec.hits);
  ok(hits.length===count && hits.every(n=>Number.isInteger(n) && n>=1 && n<=100 && (spec.unit!=='tick'||n===1)),`${id} 逐档段数无效`);
  ok(typeof spec.note==='string' && spec.note.trim().length>=6,id);
  for(const key of ['atk','scale']) {
    const values=spec[key];
    ok(Array.isArray(values) && values.length===count && values.every(v=>Number.isFinite(v) && (key==='atk'?v>-100:v>0)),`${id} ${key} 逐档参数无效`);
  }
  return spec.atk.map((atk,i)=>({atk,scale:spec.scale[i]/100,hits:hits[i],damageType:spec.damageType}));
}

function compileComposition(id, spec, row, levels) {
  const count = row.levels.length;
  ok(count === 10, `${id} 阶段组合仅批准十档`);
  const composition = spec.composition;
  ok(composition && typeof composition === 'object' && !Array.isArray(composition), `${id} composition 无效`);
  const timing = composition.timing;
  ok(timing === 'continuous' || timing === 'waves', `${id} composition.timing 仅批准 continuous 或 waves`);
  if (timing === 'waves') ok(id === 'char_4247_oxi:sk3', `${id} waves 阶段组合仅批准塔露拉 S3`);
  const compositionKeys = timing === 'waves'
    ? ['parts','repeatScale','splitRatio','timing','type']
    : ['parts','splitRatio','timing','type'];
  deepStrictEqual(Object.keys(composition).sort(), compositionKeys, `${id} composition 字段未批准`);
  ok(composition.type === 'overload', `${id} composition.type 仅批准 overload`);
  ok(composition.splitRatio === 0.5, `${id} composition.splitRatio 仅批准 0.5`);
  ok(Array.isArray(composition.parts) && composition.parts.length === 2, `${id} composition 必须恰好两段`);
  const [normal, overload] = composition.parts;
  ok(normal && typeof normal === 'object' && !Array.isArray(normal), `${id} 普通阶段无效`);
  ok(overload && typeof overload === 'object' && !Array.isArray(overload), `${id} 过载阶段无效`);
  const partKeys = timing === 'waves' ? ['id','intervalFrames','name'] : ['id','name'];
  deepStrictEqual(Object.keys(normal).sort(), partKeys, `${id} 普通阶段字段未批准`);
  ok(normal.id === 'normal' && normal.name === '普通阶段', `${id} 普通阶段标识无效`);
  deepStrictEqual(Object.keys(overload).sort(), timing === 'waves' ? partKeys : ['id','name','override'], `${id} 过载阶段字段未批准`);
  ok(overload.id === 'overload' && overload.name === '过载阶段', `${id} 过载阶段标识无效`);
  if (timing === 'waves') {
    const frameLimit = value => Number.isInteger(value) && value > 0 && value <= 100_000;
    ok(frameLimit(normal.intervalFrames) && frameLimit(overload.intervalFrames), `${id} 阶段波间隔帧数无效`);
    const repeatScale = composition.repeatScale;
    ok(Number.isFinite(repeatScale) && repeatScale > 0 && repeatScale <= 1_000_000, `${id} repeatScale 必须为有限正数`);
  }
  let atk = null;
  let scale = null;
  let hits = null;
  if (timing === 'continuous') {
    const override = overload.override;
    ok(override && typeof override === 'object' && !Array.isArray(override), `${id} 过载覆盖无效`);
    const keys = Object.keys(override);
    ok(keys.length > 0 && keys.every(key => ['atk','scale','hits'].includes(key)), `${id} 过载覆盖字段未批准`);
    const limits = {
      atk: value => Number.isFinite(value) && value > -100 && value <= 1_000_000,
      scale: value => Number.isFinite(value) && value > 0 && value <= 1_000_000,
      hits: value => Number.isInteger(value) && value >= 1 && value <= 100,
    };
    const tenLevels = key => {
      const values = override[key];
      ok(Array.isArray(values) && values.length === count && values.every(limits[key]), `${id} 过载 ${key} 必须为十档有限值`);
      return values;
    };
    atk = override.atk === undefined ? null : tenLevels('atk');
    scale = override.scale === undefined ? null : tenLevels('scale');
    if (override.hits !== undefined) {
      hits = Array.isArray(override.hits)
        ? tenLevels('hits')
        : Array(count).fill(override.hits);
      ok(hits.every(limits.hits), `${id} 过载 hits 必须为有限整数`);
    }
  }
  return row.levels.map((level, i) => {
    ok(Number.isFinite(level.duration) && level.duration > 0, `${id} composition 需要原始 duration`);
    const base = levels[i];
    const first = {
      id: normal.id, name: normal.name, atk: base.atk, scale: base.scale, hits: base.hits,
      ...(timing === 'waves' ? { intervalFrames: normal.intervalFrames } : {}),
    };
    const second = {
      id: overload.id, name: overload.name,
      atk: atk ? atk[i] : first.atk,
      scale: scale ? scale[i] / 100 : first.scale,
      hits: hits ? hits[i] : first.hits,
      ...(timing === 'waves' ? { intervalFrames: overload.intervalFrames } : {}),
    };
    return {
      type: composition.type, splitRatio: composition.splitRatio, timing: composition.timing,
      duration: level.duration,
      ...(timing === 'waves' ? { repeatScale: composition.repeatScale / 100 } : {}),
      parts: [first, second],
    };
  });
}

// Fixed phases are whitelisted per reviewed skill; overload stays strict in compileComposition.
function compileFixedComposition(id, spec, row, levels, kind) {
  const [operatorId, skillId] = id.split(':');
  const approved = fixedApproval(operatorId, skillId);
  ok(approved && approved.kind === kind, `${id} fixed 分段未批准或技能类型不符`);
  const count = row.levels.length;
  ok(count === 10, `${id} fixed 分段仅批准十档`);
  const composition = spec.composition;
  ok(composition && typeof composition === 'object' && !Array.isArray(composition), `${id} fixed 配置无效`);
  deepStrictEqual(Object.keys(composition).sort(), ['parts', 'type'], `${id} fixed 配置字段未批准`);
  ok(composition.type === 'fixed', `${id} fixed 配置类型无效`);
  ok(Array.isArray(composition.parts) && composition.parts.length === approved.parts.length, `${id} fixed 分段数量未批准`);
  const partKeys = ['at', 'atk', 'atkFrom', 'damageType', 'duration', 'hits', 'id', 'name', 'scale', 'scaleFrom'];
  const atkLimit = value => Number.isFinite(value) && value > -100 && value <= 1_000_000;
  const scaleLimit = value => Number.isFinite(value) && value > 0 && value <= 1_000_000;
  const tenLevels = (value, limit) => Array.isArray(value) && value.length === count && value.every(limit);
  const valueValid = (value, limit) => limit(value) || tenLevels(value, limit);
  const resolved = [];
  const byId = new Map();
  composition.parts.forEach((part, index) => {
    const expected = approved.parts[index];
    ok(part && typeof part === 'object' && !Array.isArray(part), `${id} fixed 分段参数无效`);
    ok(Object.keys(part).every(key => partKeys.includes(key)), `${id} fixed 分段字段未批准`);
    ok(part.id === expected.id, `${id} fixed 分段标识或顺序未批准`);
    ok(typeof part.name === 'string' && part.name.trim().length > 0 && part.name.length <= 160, `${id} fixed 分段名称无效`);
    ok(part.damageType === expected.damageType, `${id} fixed 分段伤害类型未批准`);
    ok(Number.isInteger(part.hits) && part.hits === expected.hits, `${id} fixed 分段命中数未批准`);
    ok(Object.hasOwn(part, 'atk') !== Object.hasOwn(part, 'atkFrom'), `${id} fixed 分段攻击加成来源无效`);
    ok(Object.hasOwn(part, 'scale') !== Object.hasOwn(part, 'scaleFrom'), `${id} fixed 分段倍率来源无效`);
    ok(Object.hasOwn(part, 'at') === (expected.at !== undefined), `${id} fixed 分段时点字段未批准`);
    ok(Object.hasOwn(part, 'duration') === (expected.duration !== undefined), `${id} fixed 分段持续时间字段未批准`);
    if (expected.at !== undefined) ok(part.at === expected.at, `${id} fixed 分段时点无效`);
    if (expected.duration !== undefined) ok(part.duration === expected.duration, `${id} fixed 分段持续时间无效`);
    const readRef = (ref, field) => {
      ok(typeof ref === 'string' && (ref === 'base' || byId.has(ref)), `${id} fixed 分段 ${field} 引用无效`);
      return ref === 'base' ? levels.map(level => level[field]) : byId.get(ref)[field];
    };
    const atk = Object.hasOwn(part, 'atkFrom')
      ? readRef(part.atkFrom, 'atk')
      : (ok(valueValid(part.atk, atkLimit), `${id} fixed 分段攻击加成无效`),
        Array.isArray(part.atk) ? part.atk.slice() : Array(count).fill(part.atk));
    const scale = Object.hasOwn(part, 'scaleFrom')
      ? readRef(part.scaleFrom, 'scale')
      : (ok(valueValid(part.scale, scaleLimit), `${id} fixed 分段倍率无效`),
        Array.isArray(part.scale) ? part.scale.map(value => value / 100) : Array(count).fill(part.scale / 100));
    ok(atk.length === count && atk.every(atkLimit), `${id} fixed 分段攻击加成逐档无效`);
    ok(scale.length === count && scale.every(scaleLimit), `${id} fixed 分段倍率逐档无效`);
    const entry = { ...part, atk, scale };
    byId.set(part.id, entry);
    resolved.push(entry);
  });
  const reference = resolved.find(part => part.id === approved.referenceId);
  ok(reference, `${id} fixed 分段参考阶段未批准`);
  return row.levels.map((level, i) => {
    let duration = level.duration;
    if (approved.sourceText !== undefined) {
      ok(level.duration === null && cleanInline(level.source).includes(approved.sourceText), `${id} fixed 分段持续时间未批准`);
      duration = approved.duration;
    } else {
      ok(Number.isFinite(level.duration) && level.duration === approved.duration, `${id} fixed 分段持续时间未批准`);
    }
    ok(reference.hits === levels[i].hits && reference.damageType === levels[i].damageType
      && reference.atk[i] === levels[i].atk && reference.scale[i] === levels[i].scale,
      `${id} fixed 参考段与主击不一致`);
    return {
      type: 'fixed', duration,
      parts: resolved.map(part => ({
        id: part.id, name: part.name, atk: part.atk[i], scale: part.scale[i],
        hits: part.hits, damageType: part.damageType,
        ...(part.id === 'end' ? { at: part.at } : {}),
        ...(part.id === 'after' ? { duration: part.duration } : {}),
      })),
    };
  });
}

function compileSteady(id,spec,row) {
  const levels=compilePrimary(id,{...spec,unit:'body'},row.levels.length);
  for(const attr of ['aspd','intervalAdd']) {
    const values=spec[attr];
    ok(Array.isArray(values) && values.length===levels.length && values.every(Number.isFinite),`${id} ${attr}`);
  }
  return levels.map((d,i)=>{
    const l=row.levels[i],aspd=spec.aspd[i],intervalAdd=spec.intervalAdd[i];
    const text=cleanInline(l.source);
    if(!l.duration) applySteadyDuration(id,{id,row,l,d,text});
    if(intervalAdd) {
      const match=text.match(/攻击间隔[^()（）]{0,30}[（(]([+-]?[\d.]+)s?[）)]/);
      ok(match && Number(match[1])===intervalAdd,id);
    }
    applySteadyStrategy(id,{id,row,l,d,text});
    return {...d,aspd,intervalAdd};
  });
}

// These two older rule families originally supplied only stats or timing.
// Keep the reviewed primary hit independent from the generic text extractor.
function compileBasicHits(op,skill,kind,levels) {
  const arts=['扩散术师','中坚术师','轰击术师','凝滞师','驭法铁卫','链术师','秘术师'];
  const physical=['不屈者','冲锋手','无畏者','速射手','强攻手','斗士','怪杰','炮手','推击手','攻城手','神射手','领主','重射手','散射手','收割者','要塞','尖兵','投掷手','重剑手','哨戒铁卫'];
  ok([...arts,...physical].includes(op.subProfession),op.id);
  return skill.levels.map(({desc,duration},i)=>{
    const magic=op.id!=='char_411_tomimi' && (arts.includes(op.subProfession) || /造成法术伤害/.test(desc));
    const scale=desc.match(/每次攻击(?:只能)?造成相当于攻击力(\d+)%的法术伤害/);
    const atk=Number(desc.match(/攻击力(?:和防御力)?\+(\d+)%/)?.[1]??0);
    const aspd=Number(desc.match(/攻击速度\+(\d+)/)?.[1]??0);
    if(kind==='stats') deepStrictEqual([atk,aspd],levels[i],op.id);
    if(kind==='interval' && levels[i].length===4) strictEqual(atk,levels[i][3],op.id);
    ok(duration>0 || desc.includes('持续时间无限'),op.id);
    if (op.id==='char_311_mudrok' && skill.id==='sk3') {
      ok(desc.includes('无法行动且不受到伤害10秒') && duration===30, op.id);
      duration-=10;
    }
    return {damageType:magic?'arts':'physical',scale:scale?Number(scale[1])/100:1,atk,aspd,
      hits:kind==='interval'?levels[i][2]??1:1,seconds:duration??30};
  });
}

// Reviewed post-hit segments. The primary seven classes keep their own
// damage type and multiplier; only 斥罪 S1 inherits the charged attack scale
// because its PRTS note explicitly says the talent bonus also applies there.
function compileExtraSegments(id, skill) {
  if (id === 'char_1048_orchd2:sk2') {
    const scales = [2.4,2.45,2.5,2.55,2.6,2.65,2.7,2.8,2.9,3];
    ok(skill.levels.length === scales.length, id);
    return skill.levels.map((_, i) => [{
      name: '落地冲击', damageType: 'physical', scale: scales[i], hits: 1,
    }]);
  }
  if (id === 'char_4082_qiubai:sk1') {
    return skill.levels.map(() => [{
      name: '起手物理', damageType: 'physical', scale: 1, hits: 1,
    }]);
  }
  if (id === 'char_456_ash:sk3') {
    const scales = [3,3.1,3.2,3.3,3.4,3.5,3.6,3.7,3.8,4];
    ok(scales.length === skill.levels.length, id);
    return skill.levels.map((_, i) => [{
      name: '爆炸', damageType: 'physical', scale: scales[i], hits: 1,
    }]);
  }
  if (id === 'char_4009_irene:sk3') {
    const rows = [[1.8,8],[1.9,8],[2,8],[2,10],[2.1,10],[2.2,10],[2.3,10],[2.3,12],[2.4,12],[2.5,12]];
    ok(rows.length === skill.levels.length, id);
    return skill.levels.map((_, i) => Array.from({ length: rows[i][1] }, (_, hit) => ({
      name: `第 ${hit + 1} 次轰击`, damageType: 'physical', scale: rows[i][0], hits: 1,
    })));
  }
  if (id === 'char_1048_orchd2:sk3') {
    const scales = [0.2,0.2,0.2,0.3,0.3,0.3,0.4,0.45,0.5,0.6];
    ok(scales.length === skill.levels.length, id);
    return skill.levels.map((_, i) => [{
      name: '随后法伤', damageType: 'arts', scale: scales[i], hits: 1,
    }]);
  }
  if (id === 'char_450_necras:sk3') {
    const rows = [[4.5,2],[4.8,2],[5.2,2],[5.5,2],[5.8,2],[6.2,2],[6.5,2],[7,3],[7.5,3],[8,3]];
    ok(rows.length === skill.levels.length, id);
    return skill.levels.map((_, i) => Array.from({ length: rows[i][1] - 1 }, (_, extra) => ({
      name: `第 ${extra + 2} 次范围法伤`, damageType: 'arts', scale: rows[i][0], hits: 1,
    })));
  }
  if (id === 'char_1051_headb2:sk3') {
    const rows = [[1.7,0.5,0.3],[1.75,0.55,0.3],[1.8,0.6,0.3],[1.9,0.65,0.3],[1.95,0.7,0.3],[2,0.75,0.3],[2.1,0.8,0.3],[2.2,0.9,0.3],[2.3,0.95,0.3],[2.4,1,0.3]];
    ok(rows.length === skill.levels.length, id);
    return skill.levels.map((_, i) => Array.from({ length: 4 }, (_, extra) => ({
      name: `第 ${extra + 2} 次锤击`, damageType: 'physical', scale: rows[i][0],
      attackPct: Number((rows[i][1] + rows[i][2] * (extra + 1)).toFixed(10)), hits: 1,
    })));
  }
  if (id === 'char_4182_oblvns:sk1') {
    const rows = [[0.46,0.38,0.29,0.21,0.17,0.08,0.03],[0.5,0.42,0.32,0.23,0.19,0.09,0.03],[0.55,0.45,0.35,0.25,0.2,0.1,0.03],[0.6,0.49,0.38,0.27,0.22,0.11,0.04],[0.64,0.53,0.41,0.29,0.24,0.12,0.04],[0.69,0.57,0.44,0.31,0.25,0.12,0.04],[0.73,0.6,0.47,0.33,0.27,0.13,0.04],[0.78,0.64,0.5,0.35,0.29,0.14,0.05],[0.83,0.68,0.53,0.38,0.3,0.15,0.05],[0.92,0.75,0.58,0.42,0.33,0.17,0.05]];
    ok(rows.length === skill.levels.length, id);
    return skill.levels.map((_, i) => rows[i].map((scale, noteIndex) => ({
      name: `第 ${noteIndex + 2} 枚音符`, damageType: 'arts', scale, hits: 1,
    })));
  }
  if (id === 'char_4116_blkkgt:sk3') {
    const scales = [3,3,3,3,3,3,3,3.1,3.2,3.3];
    ok(scales.length === skill.levels.length, id);
    return skill.levels.map((_, i) => [{
      name: '末段', damageType: 'physical', scale: scales[i], hits: 1,
    }]);
  }
  if (id === 'char_017_huang:sk3') {
    // huang_s_3 的反向剩余比例插值，末尾 1.05 秒不参与增长。按每秒一次估算。
    return skill.levels.map(({ desc, duration }) => {
      const max = Number(desc.match(/逐渐增至\+(\d+)%/)?.[1]) / 100;
      ok(max > 0 && duration === 10, id);
      return Array.from({ length: 8 }, (_, i) => ({
        name: `第 ${i + 1} 次切割`, damageType: 'physical', scale: 1,
        attackPct: max * (i + 1) / (duration - 1.05),
      }));
    });
  }
  const builders = {
    'char_1029_yato2:sk2': desc => {
      const mult = Number(desc.match(/第一天赋效果提升至([\d.]+)倍/)?.[1]);
      if (!(mult > 0)) throw Error(`${id} 第一天赋倍率缺失`);
      return [{ damageType: 'arts', scale: 0.2 * mult, hits: 16 }];
    },
    'char_4026_vulpis:sk1': desc => {
      const pct = Number(desc.match(/额外造成攻击力(\d+)%的法术伤害/)?.[1]);
      if (!(pct > 0)) throw Error(`${id} 额外法伤倍率缺失`);
      return [{ damageType: 'arts', scale: pct / 100, hits: 1 }];
    },
    'char_4065_judge:sk1': desc => {
      const pct = Number(desc.match(/额外造成相当于攻击力(\d+)%的法术伤害/)?.[1]);
      if (!(pct > 0)) throw Error(`${id} 额外法伤倍率缺失`);
      return [{ damageType: 'arts', scale: pct / 100, hits: 1 }];
    },
    'char_134_ifrit:sk2': desc => {
      if (!/命中目标在3秒内防御力-\d+并持续受到灼烧伤害/.test(desc)) throw Error(`${id} 灼烧语义缺失`);
      return [{ damageType: 'arts', scale: 0.33, hits: 3 }];
    },
    'char_1019_siege2:sk1': desc => {
      const pct = Number(desc.match(/额外造成相当于攻击力(\d+)%的真实伤害/)?.[1]);
      if (!(pct > 0)) throw Error(`${id} 额外真伤倍率缺失`);
      return [{ damageType: 'true', scale: pct / 100, hits: 1 }];
    },
  };
  const build = builders[id];
  return build ? skill.levels.map(level => build(level.desc)) : null;
}

export function compileRules(inventory, audits, approvals) {
  const rules = new Map();
  const eligible = audits.filter(r=>r.eligible).map(r=>r.id).sort();
  deepStrictEqual(approvals.filter(a=>a[3]==='stats').map(a=>a[0]).sort(), eligible, '替换范围变更，需复核');
  for (const [id,operator,name,kind,digest,spec] of approvals) {
    const row = inventory.find(r=>r.id===id);
    const audit = audits.find(r=>r.id===id);
    ok(row && row.name===name && row.operator===operator && !rules.has(id) && fingerprint(row)===digest, `${id} 技能身份或原文变更`);
    const [opId,skId] = id.split(':');
    const op = PRTS_OPERATORS.find(o=>o.id===opId);
    const skill = op.skills.find(s=>s.id===skId);
    strictEqual(op.source.revid,row.revision);
    strictEqual(skill.name,name);
    if (id === 'char_010_chen:sk2') ok(row.note.includes('先造成法术伤害，后造成物理伤害'), id);
    strictEqual(skill.levels.length,row.levels.length);
    const candidates=compileSkillTemplates({id,row,skill,operator:op,kind,audit,spec});
    const primary=kind==='primary' ? compilePrimary(id,spec,row.levels.length) : kind==='steady' ? compileSteady(id,spec,row) : null;
    // Template migration is fail-closed: every slot it produces must match the
    // legacy path. Legacy-only metadata (omission text, appended fields) stays
    // as the exception overlay on top of the template result.
    const legacyLevels=primary ?? row.levels.map((l,i)=>compileLevel(kind,l,audit,id));
    const templated=candidates.find(candidate=>templateSlotsMatch(candidate.levels,legacyLevels)) ?? null;
    const levels = row.levels.map((l,i)=>{
      strictEqual(l.level,i+1);
      strictEqual(skill.levels[i].desc,cleanInline(l.source));
      deepStrictEqual(parseMarkers(l.source), l.markers, id);
      strictEqual(skill.levels[i].duration,l.duration);
      const level = templated ? mergeTemplateLevel(templated.levels[i],legacyLevels[i]) : legacyLevels[i];
      if (id==='char_479_sleach:sk3') {
        ok(row.note.includes('脆弱效果会在军旗落地前就开始生效'), id);
        level.fragile=Number(skill.levels[i].desc.match(/(\d+)%的脆弱/)?.[1])/100;
        ok(level.fragile>0,id);
      }
      if(primary && id==='char_155_tiger:sk1') {
        const pct=Number(skill.levels[i].desc.match(/无视目标防御(\d+)%/)?.[1]);
        ok(pct>0 && pct<=100,id);
        level.defPctPen=pct/100;
      }
      if(primary && id==='char_180_amgoat:sk2') {
        const pct=Number(skill.levels[i].desc.match(/法术抗性-(\d+)%/)?.[1]);
        const full=Number(skill.levels[i].desc.match(/相当于攻击力(\d+)%/)?.[1]);
        ok(row.note.includes('先削减主攻击目标') && l.markers.some(m=>m.symbol==='**' && m.algorithm===`${100-pct}%`),id);
        ok(level.hits===2 && level.scale===full/200,id);
        level.resFactor=(100-pct)/100;
      }
      if(primary && spec.penetration) {
        const value=Number(skill.levels[i].desc.match(/无视(?:目标|敌人|其)(\d+)的防御力/)?.[1]);
        ok(value>0 && spec.damageType==='physical',id);
        level.defPen=value;
      }
      return level;
    });
    if (id === 'char_017_huang:sk3') ok(row.note.includes('前8秒内每秒更新一次攻防属性') && row.note.includes('9s时攻防属性更新至最大属性值'), id);
    const extraSegments = compileExtraSegments(id, skill);
    if (extraSegments) {
      ok(['primary', 'nextHit'].includes(kind), `${id} 额外段只能附在已审核的单次规则`);
      levels.forEach((level, i) => { level.segments = extraSegments[i]; });
    }
    if (spec && Object.hasOwn(spec, 'composition')) {
      let compositions;
      if (spec.composition?.type === 'fixed') {
        ok(primary && (kind === 'primary' || kind === 'steady'), `${id} fixed 分段仅支持 primary 或 steady`);
        compositions = compileFixedComposition(id, spec, row, levels, kind);
      } else {
        ok(primary && kind === 'primary', `${id} 阶段组合仅支持 primary`);
        compositions = compileComposition(id, spec, row, levels);
      }
      levels.forEach((level, i) => { level.composition = compositions[i]; });
    }
    rules.set(id,{ kind, handler:SKILL_TEMPLATE_BY_KIND[kind], ...(templated ? { template:templated.id } : {}), revision:row.revision, name, levels });
    if (['char_4116_blkkgt:sk2', 'char_4116_blkkgt:sk3'].includes(id)) {
      rules.get(id).chance = skill.levels.map((entry, i) => {
        const match = /天赋的发动概率提升至(\d+)%/.exec(entry.desc);
        ok(match && Number(match[1]) === 100, `${id} 第 ${i + 1} 级天赋必触发概率缺失或非 100%`);
        return Number(match[1]) / 100;
      });
    }
    if (['char_340_shwaz:sk1','char_340_shwaz:sk2','char_340_shwaz:sk3'].includes(id)) {
      rules.get(id).chance = skill.levels.map((entry, i) => {
        const match = /天赋(?:的)?发动概率提高至(\d+)%/.exec(entry.desc);
        ok(match && Number(match[1]) > 0 && Number(match[1]) <= 100, `${id} 第 ${i + 1} 级天赋概率缺失`);
        return Number(match[1]) / 100;
      });
    }
    if (extraSegments) {
      if (id === 'char_4065_judge:sk1') rules.get(id).segmentsInheritAttackScale = true;
    }
    if (spec?.proc) rules.get(id).proc = true;
    if(kind==='stats'||kind==='interval') rules.get(id).basicHits=compileBasicHits(op,skill,kind,levels);
    if(primary) Object.assign(rules.get(id),{unit:spec?.unit??'body',note:spec?.note});
    if(kind==='ammo' && spec) Object.assign(rules.get(id),{
      ...(spec.unit ? {unit:spec.unit} : {}), ...(spec.note ? {note:spec.note} : {}),
    });
    if(spec?.basis) {
      const expected={distance:'char_164_nightm:sk2',defense:'char_381_bubble:sk2',heal:'char_4202_haruka:sk2'};
      ok(primary && id===expected[spec.basis] && !spec.subject && !spec.profile,id);
      if(spec.basis==='distance') ok(cleanInline(row.note).includes('1200伤害/格'),id);
      rules.get(id).basis=spec.basis;
    }
    if(spec?.subject!==undefined) {
      ok(primary && !spec.profile && !spec.penetration && typeof spec.subject==='string' && spec.subject.trim().length>0 && spec.subject.length<=32,id);
      rules.get(id).subject=spec.subject;
    }
    if(spec?.profile) rules.get(id).profile=compileProfile(op,spec.profile);
    if(['drone','droneScenarios','droneVolley'].includes(kind)) {
      if(kind==='droneVolley') ok(row.note.includes('与特性倍率间乘算'),id);
      const intrinsic=PRTS_INTRINSICS.find(o=>o.id===opId);
      ok(intrinsic.subProfession==='驭械术师' && intrinsic.trait.text.includes('最高造成干员110%攻击力'),id);
      const profiles={none:[20,110]};
      for(const mod of intrinsic.modules) {
        const cap=mod.trait.text.match(/最高造成干员(\d+)%攻击力/);
        const initial=mod.trait.text.match(/单元初始伤害提高（(\d+)%）/);
        ok(cap && (mod.type==='FUN-Y' && !initial || mod.type==='FUN-X' && initial),id);
        profiles[mod.type]=[Number(initial?.[1]??20),Number(cap[1])];
      }
      rules.get(id).profiles=profiles;
    }
    if (id==='char_264_f12yin:sk3') {
      rules.get(id).chance=skill.levels.map(l=>{
        const match=/第一天赋的发动几率提升至(\d+)%/.exec(l.desc);
        ok(match && +match[1]<=100,id);
        return +match[1]/100;
      });
    }
    if ((kind==='fixedWindow' || kind==='healingStrike') && !normalWindows[id]) {
      const trait=PRTS_INTRINSICS.find(x=>x.id===opId).trait.text;
      const arts=/攻击造成法术伤害|技能开启时普通攻击会造成法术伤害/.test(trait);
      ok(arts || id==='char_2026_yu:sk1' || ['铁卫','哨戒铁卫','炮手'].includes(op.subProfession),id);
      for(const level of levels) level.damageType=arts?'arts':'physical';
    }
  }
  return rules;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const inventory=(await load('src/tools/source/skill-inventory.json')).rows;
  const rules=compileRules(inventory,(await load('reports/skill-effects.json')).rows,await load('src/tools/skill-approvals.json'));
  const zeros=compileZero(inventory,await load('src/tools/zero-approvals.json'));
  for (const id of zeros.keys()) ok(!rules.has(id),`${id} 伤害规则冲突`);
  const output=['// Generated by src/tools/build-skill-rules.mjs','export const SKILL_RULES = new Map([',
    ...[...rules].map(r=>`  ${JSON.stringify(r)},`),']);','export const ZERO_RULES = new Map([',
    ...[...zeros].map(r=>`  ${JSON.stringify(r)},`),']);',''].join('\n');
  const url=file('src/runtime/data/skill-rules.generated.js');
  if (process.argv.includes('--check')) strictEqual((await readFile(url,'utf8')).replaceAll('\r\n','\n'),output,'技能运行表已过期');
  else await writeFile(url,output);
  console.log(`技能运行表：${rules.size} 个技能，${[...rules.values()].flatMap(r=>r.levels).length} 个等级`);
}
