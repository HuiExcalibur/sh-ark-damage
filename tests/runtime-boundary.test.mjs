import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { collectSiteFiles, SITE_ENTRIES } from '../src/tools/build-site.mjs';
import { APP_VERSION, DATASET_VERSION } from '../src/runtime/data/versions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const slash = value => value.split(path.sep).join('/');

async function jsFiles(dir) {
  const result = [];
  for (const entry of await readdir(path.join(ROOT, dir), { withFileTypes: true })) {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) result.push(...await jsFiles(relative));
    else if (entry.name.endsWith('.js')) result.push(relative);
  }
  return result;
}

function staticImports(source) {
  return [...source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)].map(match => match[1]);
}

function sideEffectImports(source) {
  return [...source.matchAll(/(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g)].map(match => match[1]);
}

function assertNoDynamicLoading(file, source) {
  assert.doesNotMatch(source, /\bimport\s*\(/, `${file} 不应使用动态 import()`);
  assert.doesNotMatch(source, /\brequire\s*\(/, `${file} 不应使用运行时 require()`);
}

async function browserImportClosure() {
  const seen = new Set();
  const queue = ['src/runtime/ui/app.js'];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = await readFile(path.join(ROOT, file), 'utf8');
    for (const specifier of staticImports(source)) {
      assert.ok(specifier.startsWith('.'), `${file} 不允许运行时依赖 ${specifier}`);
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      assert.ok(target.startsWith('src/runtime/') || target.startsWith('src/public/'), `${file} → ${target} 越出运行时边界`);
      assert.ok(!target.startsWith('src/tools/') && !target.startsWith('tests/') && !target.startsWith('docs/'));
      queue.push(target);
    }
  }
  return seen;
}

async function assertLayerImports(directory, allowedPrefixes) {
  for (const file of await jsFiles(directory)) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    for (const specifier of staticImports(source)) {
      if (!specifier.startsWith('.')) continue;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      assert.ok(allowedPrefixes.some(prefix => target.startsWith(prefix)),
        `${file} 不应依赖上层或跨层模块 ${target}`);
    }
  }
}

test('runtime/data 层是底层：只依赖自身与 src/public 纯契约', async () => {
  await assertLayerImports('src/runtime/data', ['src/runtime/data/', 'src/public/']);
});

test('runtime/engine 纯计算层不依赖 state、application、mechanics、adapters 或 UI', async () => {
  await assertLayerImports('src/runtime/engine', ['src/runtime/engine/']);
});

test('runtime/engine 只允许相对路径静态引入自身，禁止动态依赖', async () => {
  const files = await jsFiles('src/runtime/engine');
  assert.ok(files.length > 0);
  for (const file of files) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    assertNoDynamicLoading(file, source);
    for (const specifier of staticImports(source)) {
      assert.ok(specifier.startsWith('.'), `${file} 只能相对路径静态引入引擎内部模块 ${specifier}`);
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      assert.ok(target.startsWith('src/runtime/engine/'), `${file} 不应引入引擎外模块 ${target}`);
    }
  }
});

test('runtime/consts 常量模块不导入上层业务或运行逻辑，且禁止动态加载', async () => {
  const layers = [
    ['src/runtime/engine/consts', ['src/runtime/engine/consts/']],
    ['src/runtime/mechanics/consts', [
      'src/runtime/mechanics/consts/', 'src/runtime/engine/consts/', 'src/public/',
    ]],
    ['src/runtime/application/consts', [
      'src/runtime/application/consts/', 'src/runtime/mechanics/consts/', 'src/runtime/engine/consts/', 'src/public/',
    ]],
  ];
  for (const [directory, allowedPrefixes] of layers) {
    const files = await jsFiles(directory);
    assert.ok(files.length > 0, `${directory} 应包含常量模块`);
    for (const file of files) {
      const source = await readFile(path.join(ROOT, file), 'utf8');
      assertNoDynamicLoading(file, source);
      for (const specifier of staticImports(source)) {
        assert.ok(specifier.startsWith('.'), `${file} 只能相对路径静态引入常量模块 ${specifier}`);
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
        assert.ok(allowedPrefixes.some(prefix => target.startsWith(prefix)),
          `${file} 不应依赖上层业务或运行逻辑 ${target}`);
      }
    }
  }
});

test('静态规则文件只依赖 consts 等纯静态定义，不依赖应用、计算逻辑或动态加载', async () => {
  const ruleFiles = await jsFiles('src/runtime/mechanics/rules');
  assert.ok(ruleFiles.length > 0);
  const allowedPrefixes = [
    'src/runtime/mechanics/consts/', 'src/runtime/mechanics/rules/',
    'src/runtime/engine/consts/', 'src/public/',
  ];
  for (const file of ruleFiles) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    assert.ok(source.trim().length > 0, `${file} 不应为空`);
    assertNoDynamicLoading(file, source);
    for (const specifier of staticImports(source)) {
      assert.ok(specifier.startsWith('.'), `${file} 只能静态引入纯定义模块 ${specifier}`);
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      assert.ok(allowedPrefixes.some(prefix => target.startsWith(prefix)),
        `${file} 不应依赖应用、计算逻辑或上层模块 ${target}`);
    }
  }
});

test('runtime/engine 通用执行层不包含干员 ID', async () => {
  const files = await jsFiles('src/runtime/engine');
  assert.ok(files.length > 0);
  for (const file of files) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    assert.doesNotMatch(source, /char_[0-9A-Za-z_]+/, `${file} 不应包含干员 ID`);
  }
});

test('技能模板与覆盖判定不包含具体干员 ID', async () => {
  for (const file of ['src/runtime/mechanics/templates/skills.js', 'src/runtime/mechanics/coverage.js']) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    assert.ok(source.trim().length > 0, `${file} 不应为空`);
    assert.doesNotMatch(source, /char_\d+/, `${file} 不应包含具体干员 ID`);
  }
});

test('稳定窗口规则编译不包含具体干员或技能 ID', async () => {
  const source = await readFile(path.join(ROOT, 'src/tools/build-skill-rules.mjs'), 'utf8');
  const steady = source.match(/function compileSteady\([\s\S]*?\r?\n\}/)?.[0];
  assert.ok(steady, '未找到 compileSteady 函数');
  assert.doesNotMatch(steady, /(?:char_\d|skchr_[A-Za-z0-9])/, 'compileSteady 不应包含具体干员或技能 ID');
});

test('state、application 与新装配工厂不包含具体干员 ID', async () => {
  const files = [
    ...await jsFiles('src/runtime/state'),
    ...await jsFiles('src/runtime/application'),
    'src/runtime/mechanics/factories/skill-classifier.js',
    'src/runtime/mechanics/factories/contribution.js',
  ];
  for (const file of files) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    assert.ok(source.trim().length > 0, `${file} 不应为空`);
    assert.doesNotMatch(source, /char_[0-9A-Za-z_]+/, `${file} 不应包含具体干员 ID`);
  }
});

test('runtime/ui 与结果视图不包含具体干员 ID，仅拦截 char_数字', async () => {
  const files = [...await jsFiles('src/runtime/ui'), 'src/runtime/application/result-view.js'];
  assert.ok(files.includes('src/runtime/ui/skill-card.js'));
  for (const file of files) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    assert.ok(source.trim().length > 0, `${file} 不应为空`);
    assert.doesNotMatch(source, /char_\d+/, `${file} 不应包含具体干员 ID`);
  }
});

test('runtime/ui 与结果视图不硬编码技能行标识或分段展示名', async () => {
  const tokens = [
    'mcnist-combat-ii', 'mcnist-barrier-break', 'clemnt-bombard-',
    'typhon2-extra-arrow', 'astx-counter', 'rity-apoptosis',
  ];
  const files = [...await jsFiles('src/runtime/ui'), 'src/runtime/application/result-view.js'];
  assert.ok(files.includes('src/runtime/ui/results.js'));
  assert.ok(files.includes('src/runtime/application/result-view.js'));
  for (const file of files) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    assert.ok(source.trim().length > 0, `${file} 不应为空`);
    for (const token of tokens) {
      assert.ok(!source.includes(token), `${file} 不应硬编码技能行标识 ${token}`);
    }
  }
});

test('runtime/ui 不保留专属提示或按备注关键词推断整匣口径', async () => {
  const skillCard = await readFile(path.join(ROOT, 'src/runtime/ui/skill-card.js'), 'utf8');
  assert.doesNotMatch(skillCard, /末段爆炸|切割加攻/, 'skill-card.js 不应出现末段爆炸/切割加攻专属提示');
  const results = await readFile(path.join(ROOT, 'src/runtime/ui/results.js'), 'utf8');
  assert.doesNotMatch(results, /额外箭矢/, 'results.js 不应包含额外箭矢业务文案');
  assert.doesNotMatch(
    results,
    /\/[^/\n]*(?:整匣需|未满|所选|非完整整匣|有效命中)[^/\n]*\//,
    'results.js 不应通过备注关键词正则判断整匣口径',
  );
});

test('runtime/engine 不按业务专名或展示文案耦合派发', async () => {
  const directDamage = await readFile(path.join(ROOT, 'src/runtime/engine/direct-damage.js'), 'utf8');
  for (const token of ['aftershocks', '主爆炸', '余震']) {
    assert.ok(!directDamage.includes(token), `direct-damage.js 不应依赖 ${token}`);
  }
  const calculator = await readFile(path.join(ROOT, 'src/runtime/engine/calculator.js'), 'utf8');
  assert.doesNotMatch(calculator, /\blabel\??\.includes\(\s*['"]期望['"]\s*\)/, 'calculator.js 不应读取 label 中的“期望”派发');
});

test('浏览器运行时 import 闭包只允许 src/runtime 与 src/public，不进入 src/tools', async () => {
  const seen = await browserImportClosure();
  assert.ok(seen.has('src/runtime/data/active-data.js'));
  assert.ok(seen.has('src/runtime/data/version-loader.js'));
  assert.ok(seen.has('src/public/skill-fields.js'));
  assert.ok(![...seen].some(file => /\.generated\.js$|prts-operators\.js$/.test(file)));
  assert.ok(![...seen].some(file => file.startsWith('src/tools/')));
});

test('src/runtime 与 src/public 中不含构建侧解析器或运行时文本提取入口', async () => {
  const runtime = [...await jsFiles('src/runtime'), ...await jsFiles('src/public')];
  const forbidden = ['extractSkillFields', 'skill-extract', 'intrinsic-extract', 'prts-intrinsics', 'wikitext.mjs'];
  for (const file of runtime) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    for (const token of forbidden) assert.ok(!source.includes(token), `${file} 仍包含 ${token}`);
    for (const specifier of staticImports(source)) {
      if (!specifier.startsWith('.')) continue;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      assert.ok(!target.startsWith('src/tools/'), `${file} 不允许导入 ${target}`);
    }
  }
});

test('模板显式初始化：运行时不以裸副作用导入 templates', async () => {
  const runtime = [...await jsFiles('src/runtime'), ...await jsFiles('src/public')];
  for (const file of runtime) {
    const source = await readFile(path.join(ROOT, file), 'utf8');
    for (const specifier of sideEffectImports(source)) {
      if (!specifier.startsWith('.')) continue;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      assert.ok(!target.includes('/templates/'), `${file} 不应以裸副作用导入模板 ${target}`);
    }
  }
});

test('旧门面单独导入即完成四域装饰，随后动态导入 registries 得到同一实例', () => {
  const url = relative => JSON.stringify(pathToFileURL(path.join(ROOT, relative)).href);
  const script = `
    import assert from 'node:assert/strict';
    import * as legacy from ${url('src/runtime/mechanics/template-registry.js')};
    for (const [domain, registry] of [
      ['operator', legacy.operatorTemplates], ['skill', legacy.skillTemplates],
      ['talent', legacy.talentTemplates], ['module', legacy.moduleTemplates],
    ]) {
      assert.equal(registry.domain, domain);
      assert.ok(registry.size > 0, domain + ' 模板未初始化');
    }
    assert.deepEqual(legacy.operatorTemplates.ids(), ['operator.numeric-panel']);
    assert.equal(typeof legacy.operatorTemplates.get('operator.numeric-panel').build, 'function');
    assert.ok(legacy.skillTemplates.has('skill.zero'));
    assert.ok(legacy.skillTemplates.has('skill.primary-hit'));
    assert.equal(typeof legacy.skillTemplates.get('skill.zero').coverage, 'function');
    assert.equal(typeof legacy.skillTemplates.get('skill.steady-window').coverage, 'function');
    assert.ok(legacy.talentTemplates.has('talent.self-stat'));
    assert.ok(legacy.moduleTemplates.has('module.trait.self-stat'));
    const operator = await import(${url('src/runtime/mechanics/registries/operator.js')});
    const skill = await import(${url('src/runtime/mechanics/registries/skill.js')});
    const talent = await import(${url('src/runtime/mechanics/registries/talent.js')});
    const module = await import(${url('src/runtime/mechanics/registries/module.js')});
    assert.equal(legacy.operatorTemplates, operator.operatorTemplates);
    assert.equal(legacy.skillTemplates, skill.skillTemplates);
    assert.equal(legacy.talentTemplates, talent.talentTemplates);
    assert.equal(legacy.moduleTemplates, module.moduleTemplates);
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: ROOT, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('发布清单只含运行时、公共契约、数据与静态入口，不含 tools', async () => {
  assert.deepEqual([...SITE_ENTRIES], ['index.html', '.nojekyll', 'LICENSE', 'NOTICE.md', 'src', 'data']);
  const files = await collectSiteFiles(ROOT);
  const expected = [
    ...await browserImportClosure(),
    '.nojekyll',
    'LICENSE',
    'NOTICE.md',
    'index.html',
    'data/versions/index.json',
    `data/versions/${DATASET_VERSION}/manifest.json`,
    `data/versions/${DATASET_VERSION}/mechanics.json`,
    `data/versions/${DATASET_VERSION}/operators.json`,
    `data/versions/${DATASET_VERSION}/passives.json`,
    `data/versions/${DATASET_VERSION}/skill-fields.json`,
    `data/versions/${DATASET_VERSION}/skill-rules.json`,
    'src/runtime/application/index.js',
    'src/runtime/engine/index.js',
    'src/runtime/mechanics/template-registry.js',
    'src/runtime/covenant-picker.css',
    'src/runtime/panel-folds.css',
    'src/runtime/share-image.css',
    'src/runtime/styles.css',
    'src/runtime/ux.css',
    'src/runtime/watermark.css',
    'src/runtime/workbench.css',
    'src/runtime/specter-background.webp',
    'src/runtime/specter-notes.webp',
    'src/runtime/specter-peek.webp',
    'src/runtime/sunbeams.svg',
  ].sort();
  assert.deepEqual(files, expected);
  for (const required of ['index.html', 'src/public/skill-fields.js', 'src/public/skill-templates.js', 'src/runtime/ui/app.js',
    'src/runtime/data/active-data.js', 'src/runtime/data/version-loader.js', 'data/versions/index.json',
    `data/versions/${DATASET_VERSION}/manifest.json`, 'src/runtime/application/calculate.js',
    'src/runtime/mechanics/templates/operator.js', 'src/runtime/mechanics/templates/skills.js',
    'src/runtime/engine/overload.js', 'src/runtime/engine/fixed-parts.js', 'src/runtime/engine/dispatch.js',
    'src/runtime/engine/timing.js',
    'src/runtime/engine/consts/timing.js', 'src/runtime/engine/consts/damage.js',
    'src/runtime/engine/consts/execution.js', 'src/runtime/engine/consts/limits.js',
    'src/runtime/mechanics/consts/skill-category.js', 'src/runtime/application/consts/metrics.js',
    'src/runtime/mechanics/fixed-approval.js', 'src/runtime/mechanics/execution-bindings.js',
    'src/runtime/application/skill-category.js', 'src/runtime/application/skill-cycle.js',
    'src/runtime/application/skill-sustained.js',
    'src/runtime/engine/registries/execution.js', 'src/runtime/engine/factories/plan-evaluator.js',
    'src/runtime/mechanics/factories/template-registry.js',
    'src/runtime/mechanics/registries/operator.js', 'src/runtime/mechanics/registries/skill.js',
    'src/runtime/mechanics/registries/talent.js', 'src/runtime/mechanics/registries/module.js',
    'src/runtime/mechanics/rules/skill-category.js', 'src/runtime/mechanics/rules/skill-output.js',
    'src/runtime/mechanics/rules/skill-ammo.js', 'src/runtime/mechanics/rules/skill-reference.js',
    'src/runtime/mechanics/consts/contribution.js',
    'src/runtime/mechanics/factories/skill-classifier.js', 'src/runtime/mechanics/factories/contribution.js',
    'src/runtime/application/registries/skill-output.js', 'src/runtime/application/factories/skill-output.js',
    'src/runtime/application/skill-output-status.js', 'src/runtime/application/display-metric.js',
    'src/runtime/ui/covenant-picker.js', 'src/runtime/ui/panel-folds.js',
    'src/runtime/covenant-picker.css', 'src/runtime/panel-folds.css',
    'src/runtime/ux.css', 'src/runtime/watermark.css',
    'src/runtime/specter-peek.webp', 'src/runtime/specter-notes.webp', 'src/runtime/specter-background.webp',
    'src/runtime/sunbeams.svg']) {
    assert.ok(files.includes(required), `缺少发布文件 ${required}`);
  }
  for (const excluded of ['src/runtime/data/prts-operators.js', 'src/runtime/data/skill-fields.generated.js',
    'src/runtime/data/skill-rules.generated.js', 'src/runtime/data/passives.generated.js', 'src/runtime/data/mechanics.generated.js']) {
    assert.ok(!files.includes(excluded), `不应发布构建中间表 ${excluded}`);
  }
  for (const retired of ['src/runtime/specter-peek.svg', 'src/runtime/specter-notes.svg']) {
    assert.ok(!files.includes(retired), `不应发布已废弃素材 ${retired}`);
  }
  for (const file of files) {
    assert.ok(!/^(src\/tools|tests|docs|\.cache|\.tmp|node_modules|dist)\//.test(file), `不应发布构建文件 ${file}`);
    assert.ok(!['server.mjs', 'package.json', 'README.md'].includes(file), `不应发布工具文件 ${file}`);
    assert.ok(!file.endsWith('.test.mjs'));
  }
  const versions = new Set(files.map(file => /^data\/versions\/([^/]+)\//.exec(file)?.[1]).filter(Boolean));
  assert.deepEqual([...versions], [DATASET_VERSION]);
  assert.ok(!files.includes('data/versions/2026-12-22.4/manifest.json'));
  const full = await collectSiteFiles(ROOT, { allData: true });
  const index = JSON.parse(await readFile(path.join(ROOT, 'data/versions/index.json'), 'utf8'));
  assert.deepEqual(index, {
    schemaVersion: 1, defaultVersion: DATASET_VERSION, versions: [DATASET_VERSION],
  });
  assert.deepEqual(full, files);
  assert.ok(!full.includes('data/versions/2026-12-22.4/manifest.json'));
  for (const version of index.versions) {
    const prefix = `data/versions/${version}/`;
    assert.ok(full.includes(`${prefix}manifest.json`), version);
    assert.equal(full.filter(file => file.startsWith(prefix)).length, 6, version);
  }
  assert.equal(full.length, files.length + (index.versions.length - 1) * 6);
});

test('package.json 与运行时使用同一个应用版本号和项目名', async () => {
  const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, APP_VERSION);
  assert.equal(pkg.name, 'sh-ark-damage');
});
