import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installDataPackage } from '../runtime/data/active-data.js';
import {
  DATA_FILE_KEYS, decodeDataFiles, engineIsCompatible, validateDataIndex, validateManifest,
} from '../runtime/data/data-package.js';
import { ENGINE_VERSION } from '../runtime/data/versions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERSIONS_ROOT = path.join(ROOT, 'data', 'versions');
const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');

export function readDataPackageSync(requestedVersion = null, {
  versionsRoot = VERSIONS_ROOT, engineVersion = ENGINE_VERSION,
} = {}) {
  const index = validateDataIndex(JSON.parse(readFileSync(path.join(versionsRoot, 'index.json'), 'utf8')));
  const version = requestedVersion ?? index.defaultVersion;
  if (!index.versions.includes(version)) {
    throw new Error(`找不到数据版本 ${version}。可用版本：${index.versions.join('、')}`);
  }
  const directory = path.join(versionsRoot, version);
  const manifest = validateManifest(JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8')), {
    expectedVersion: version, engineVersion,
  });
  const files = {};
  for (const [key, entry] of Object.entries(manifest.files)) {
    const buffer = readFileSync(path.join(directory, entry.path));
    if (buffer.byteLength !== entry.bytes) throw new Error(`数据文件大小不符：${version}/${entry.path}`);
    if (sha256(buffer) !== entry.sha256) throw new Error(`数据文件 SHA-256 不符：${version}/${entry.path}`);
    files[key] = JSON.parse(buffer.toString('utf8'));
  }
  return {
    version, index, manifest, data: decodeDataFiles(files),
  };
}

export function loadDataPackageSync(version = null, options = {}) {
  const loaded = readDataPackageSync(version, options);
  installDataPackage(loaded.data, loaded.manifest);
  return { version: loaded.version, manifest: loaded.manifest, index: loaded.index };
}

export function verifyDataVersionsSync({ versionsRoot = VERSIONS_ROOT, engineVersion = ENGINE_VERSION } = {}) {
  const index = validateDataIndex(JSON.parse(readFileSync(path.join(versionsRoot, 'index.json'), 'utf8')));
  const entries = [];
  for (const version of index.versions) {
    const directory = path.join(versionsRoot, version);
    const manifest = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
    validateManifest(manifest, { expectedVersion: version, checkEngine: false });
    let bytes = 0;
    const files = {};
    for (const key of DATA_FILE_KEYS) {
      const entry = manifest.files[key];
      const buffer = readFileSync(path.join(directory, entry.path));
      if (buffer.byteLength !== entry.bytes) throw new Error(`数据文件大小不符：${version}/${entry.path}`);
      if (sha256(buffer) !== entry.sha256) throw new Error(`数据文件 SHA-256 不符：${version}/${entry.path}`);
      files[key] = JSON.parse(buffer.toString('utf8'));
      bytes += buffer.byteLength;
    }
    decodeDataFiles(files);
    entries.push({
      version, bytes, files: DATA_FILE_KEYS.length,
      sourceFetchedAt: manifest.source?.snapshot?.fetchedAt ?? null,
      engineCompatibility: manifest.engineCompatibility,
      compatible: engineIsCompatible(manifest, engineVersion),
    });
  }
  return { index, entries };
}
