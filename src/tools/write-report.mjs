import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function writeReport(url, content, options) {
  const file = url instanceof URL ? fileURLToPath(url) : url;
  await mkdir(dirname(typeof file === 'string' ? file : file.toString()), { recursive: true });
  return writeFile(url, content, options);
}
