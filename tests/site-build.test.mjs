import './helpers/load-default-data.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { buildSite, collectSiteFiles } from '../src/tools/build-site.mjs';
import { loadDataVersion } from '../src/runtime/data/version-loader.js';
import { DATASET_VERSION } from '../src/runtime/data/versions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSIONS = path.join(ROOT, 'data', 'versions');
const fileFetch = async (url) => new Response(await readFile(fileURLToPath(url)));

test('默认站点只发布当前数据版本，源码与站点索引均只含当前版本且旧链接不静默换数据', async () => {
  const scratch = path.join(ROOT, '.tmp');
  await mkdir(scratch, { recursive: true });
  const out = await mkdtemp(path.join(scratch, 'site-build-'));
  try {
    const built = await buildSite({ outDir: out });
    assert.deepEqual(built.dataVersions, [DATASET_VERSION]);
    const sourceManifest = JSON.parse(await readFile(
      path.join(VERSIONS, DATASET_VERSION, 'manifest.json'), 'utf8',
    ));
    const payloadPaths = new Set(Object.values(sourceManifest.files).map(
      entry => `data/versions/${DATASET_VERSION}/${entry.path}`,
    ));
    const expectedFiles = (await collectSiteFiles(ROOT)).map(
      file => (payloadPaths.has(file) ? `${file}.gz` : file),
    );
    assert.deepEqual(built.files, expectedFiles, '站点实际构建清单应与 collectSiteFiles 预期清单逐项一致');
    assert.ok(built.files.includes('src/runtime/engine/overload.js'), '站点清单应包含 overload.js');
    assert.ok(built.files.includes('src/runtime/engine/fixed-parts.js'), '站点清单应包含 fixed-parts.js');
    assert.ok(built.files.includes('src/runtime/engine/dispatch.js'), '站点清单应包含 dispatch.js');
    assert.ok(built.files.includes('src/runtime/engine/timing.js'), '站点清单应包含 timing.js');
    assert.ok(built.files.includes('src/runtime/mechanics/fixed-approval.js'), '站点清单应包含 fixed-approval.js');
    assert.ok(built.files.includes('src/runtime/mechanics/execution-bindings.js'), '站点清单应包含 execution-bindings.js');
    assert.ok(built.files.includes('src/runtime/application/skill-category.js'), '站点清单应包含 skill-category.js');
    assert.ok(built.files.includes('src/runtime/application/skill-cycle.js'), '站点清单应包含 skill-cycle.js');
    assert.ok(built.files.includes('src/runtime/application/skill-sustained.js'), '站点清单应包含 skill-sustained.js');
    for (const file of built.files) {
      assert.ok(!file.startsWith('src/tools/'), `站点不应包含构建工具 ${file}`);
      assert.ok(!/^(?:\.tmp|\.cache)\//.test(file), `站点不应包含本地临时或基线文件 ${file}`);
    }
    assert.ok(!built.files.includes('.tmp/dispatch-r0-20261225.jsonl'), '站点不应包含本地基线');
    assert.ok(built.bytes < 2 * 1024 * 1024, `站点仍过大：${built.bytes}`);

    const sourceIndex = JSON.parse(await readFile(path.join(VERSIONS, 'index.json'), 'utf8'));
    assert.deepEqual(sourceIndex, {
      schemaVersion: 1, defaultVersion: DATASET_VERSION, versions: [DATASET_VERSION],
    });
    assert.deepEqual((await readdir(VERSIONS)).sort(), [DATASET_VERSION, 'index.json'].sort());
    const deployedIndex = JSON.parse(await readFile(path.join(out, 'data', 'versions', 'index.json'), 'utf8'));
    assert.deepEqual(deployedIndex, {
      schemaVersion: 1, defaultVersion: DATASET_VERSION, versions: [DATASET_VERSION],
    });
    assert.deepEqual((await readdir(path.join(out, 'data', 'versions'))).sort(), [DATASET_VERSION, 'index.json']);

    const versionDir = path.join(out, 'data', 'versions', DATASET_VERSION);
    const manifest = JSON.parse(await readFile(path.join(versionDir, 'manifest.json'), 'utf8'));
    let compressedBytes = 0;
    for (const entry of Object.values(manifest.files)) {
      assert.equal(entry.encoding, 'gzip');
      const gz = path.join(versionDir, `${entry.path}.gz`);
      assert.equal(existsSync(gz), true);
      assert.equal(existsSync(path.join(versionDir, entry.path)), false);
      compressedBytes += (await readFile(gz)).byteLength;
    }
    assert.ok(compressedBytes < 1024 * 1024, `当前数据包仍过大：${compressedBytes}`);

    const deployedBase = pathToFileURL(`${path.join(out, 'data', 'versions').split(path.sep).join('/')}/`).href;
    await assert.rejects(
      loadDataVersion('2026-12-22.4', { baseUrl: deployedBase, fetchImpl: fileFetch }),
      /默认站点只发布当前数据包/,
    );
    const loaded = await loadDataVersion(DATASET_VERSION, { baseUrl: deployedBase, fetchImpl: fileFetch });
    assert.equal(loaded.version, DATASET_VERSION);
    const fallback = await loadDataVersion('2026-12-22.4', {
      baseUrl: deployedBase, fetchImpl: fileFetch, fallbackToDefault: true,
    });
    assert.equal(fallback.version, DATASET_VERSION);
    assert.equal(fallback.fallback, true);
    assert.equal(fallback.fallbackFrom, '2026-12-22.4');

    // 某些主机可能已替客户端解开 Content-Encoding；加载器对非 gzip 魔数按原始 JSON 处理。
    const decodedFetch = async (url) => {
      const target = new URL(url);
      if (!target.pathname.endsWith('.gz')) return fileFetch(url);
      return new Response(gunzipSync(await readFile(fileURLToPath(target))));
    };
    const transparent = await loadDataVersion(DATASET_VERSION, { baseUrl: deployedBase, fetchImpl: decodedFetch });
    assert.equal(transparent.version, DATASET_VERSION);

    const operators = path.join(versionDir, 'operators.json.gz');
    const corrupted = Buffer.from(await readFile(operators));
    corrupted[Math.floor(corrupted.length / 2)] ^= 0xff;
    await writeFile(operators, corrupted);
    await assert.rejects(
      loadDataVersion(DATASET_VERSION, { baseUrl: deployedBase, fetchImpl: fileFetch }),
      /gzip 解压失败|SHA-256 不符|大小不符/,
    );
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
