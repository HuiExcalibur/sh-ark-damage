/**
 * Assemble the static website from an explicit runtime allowlist.
 * src/tools/, tests/, docs/, caches and server files are not published.
 */
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { validateDataIndex, validateManifest } from '../runtime/data/data-package.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Every published entry; src/ contains runtime code, public contracts and tools (excluded below). */
export const SITE_ENTRIES = Object.freeze([
  'index.html',
  '.nojekyll',
  'LICENSE',
  'NOTICE.md',
  'src',
  'data',
]);

/** Node-only build, audit and scraping tools; never shipped to browsers. */
export const SITE_EXCLUDED_PREFIXES = Object.freeze(['src/tools/']);

/** Flat generated tables are build/test staging; runtime consumes data/versions/. */
export const SITE_EXCLUDES = Object.freeze([
  'src/runtime/data/prts-operators.js',
  'src/runtime/data/skill-fields.generated.js',
  'src/runtime/data/skill-rules.generated.js',
  'src/runtime/data/passives.generated.js',
  'src/runtime/data/mechanics.generated.js',
]);

function slash(value) {
  return value.split(path.sep).join('/');
}

async function listFiles(root, relative) {
  const absolute = path.join(root, relative);
  const info = await stat(absolute);
  if (info.isFile()) return [slash(relative)];
  const files = [];
  for (const entry of (await readdir(absolute, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const child = path.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(root, child));
    else if (entry.isFile()) files.push(slash(child));
  }
  return files;
}

export async function readSourceDataIndex(root = ROOT) {
  return validateDataIndex(JSON.parse(
    await readFile(path.join(root, 'data', 'versions', 'index.json'), 'utf8'),
  ));
}

/**
 * Deterministic source file list selected for publication.
 * By default only the default data version is included; allData keeps every
 * archived version for a full replay or archive build.
 */
export async function collectSiteFiles(root = ROOT, { allData = false } = {}) {
  const index = await readSourceDataIndex(root);
  const published = new Set(allData ? index.versions : [index.defaultVersion]);
  const files = [];
  for (const entry of SITE_ENTRIES) files.push(...await listFiles(root, entry));
  return [...new Set(files)]
    .filter(file => !SITE_EXCLUDES.includes(file)
      && !SITE_EXCLUDED_PREFIXES.some(prefix => file.startsWith(prefix)))
    .filter((file) => {
      const match = /^data\/versions\/([^/]+)\//.exec(file);
      return !match || published.has(match[1]);
    })
    .sort();
}

export async function buildSite({
  root = ROOT, outDir = path.join(root, 'dist'), allData = false,
} = {}) {
  const resolvedRoot = path.resolve(root);
  const resolvedOut = path.resolve(outDir);
  const relativeOut = path.relative(resolvedRoot, resolvedOut);
  if (!relativeOut || relativeOut.startsWith('..') || path.isAbsolute(relativeOut)) {
    throw new Error('站点输出目录必须位于项目内且不能是项目根目录');
  }
  const sourceIndex = await readSourceDataIndex(resolvedRoot);
  const dataVersions = allData ? sourceIndex.versions : [sourceIndex.defaultVersion];
  const files = await collectSiteFiles(resolvedRoot, { allData });
  const manifests = new Map();
  for (const version of dataVersions) {
    const prefix = `data/versions/${version}/`;
    const manifest = validateManifest(JSON.parse(await readFile(
      path.join(resolvedRoot, prefix, 'manifest.json'), 'utf8',
    )), { expectedVersion: version, checkEngine: false });
    manifests.set(version, { prefix, manifest });
  }
  const publishedIndex = {
    schemaVersion: 1,
    defaultVersion: sourceIndex.defaultVersion,
    versions: dataVersions,
  };
  validateDataIndex(publishedIndex);
  await rm(resolvedOut, { recursive: true, force: true });
  let bytes = 0;
  const outputs = [];
  for (const relative of files) {
    const source = path.join(resolvedRoot, relative);
    if (relative === 'data/versions/index.json') {
      const target = path.join(resolvedOut, relative);
      const body = `${JSON.stringify(publishedIndex, null, 2)}\n`;
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, body, 'utf8');
      outputs.push(relative);
      bytes += Buffer.byteLength(body);
      continue;
    }
    const versionDir = [...manifests.values()].find(({ prefix }) => relative.startsWith(prefix));
    if (versionDir) {
      const { prefix, manifest } = versionDir;
      const localPath = relative.slice(prefix.length);
      const payloadEntry = Object.values(manifest.files).find((entry) => entry.path === localPath);
      if (relative === `${prefix}manifest.json`) {
        const deployed = {
          ...manifest,
          files: Object.fromEntries(Object.entries(manifest.files).map(([key, entry]) => [
            key, { ...entry, encoding: 'gzip' },
          ])),
        };
        const body = `${JSON.stringify(deployed, null, 2)}\n`;
        const target = path.join(resolvedOut, relative);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, body, 'utf8');
        outputs.push(relative);
        bytes += Buffer.byteLength(body);
        continue;
      }
      if (payloadEntry) {
        const compressed = gzipSync(await readFile(source), { level: 9 });
        const targetRelative = `${relative}.gz`;
        const target = path.join(resolvedOut, targetRelative);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, compressed);
        outputs.push(targetRelative);
        bytes += compressed.length;
        continue;
      }
    }
    const target = path.join(resolvedOut, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(source, target);
    outputs.push(relative);
    bytes += (await stat(source)).size;
  }
  return { outDir: resolvedOut, files: outputs, bytes, dataVersions };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const allData = process.argv.includes('--all-data');
  const result = await buildSite({ allData });
  console.log(`站点产物：${path.relative(ROOT, result.outDir)}（${result.files.length} 个文件，${(result.bytes / 1024 / 1024).toFixed(2)} MB）`);
  console.log(`数据版本：${result.dataVersions.join('、')}；数据 JSON 已按 gzip 发布`);
  console.log('仅包含：index.html、src/runtime/、src/public/、data/、LICENSE、NOTICE.md、.nojekyll');
  if (!allData) console.log('当前离线包按索引仅包含默认数据版本；若索引包含多个数据版本，可用 node src/tools/build-site.mjs --all-data 按索引全部收录');
}
