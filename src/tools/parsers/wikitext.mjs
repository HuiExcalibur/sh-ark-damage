/**
 * PRTS wikitext helpers shared by dataset sync and intrinsic extraction.
 * These are import-time pure functions; no filesystem or network access.
 */

export function scanTopLevelTemplates(text) {
  const out = [];
  let i = 0;
  while (i < text.length - 1) {
    if (text[i] === '{' && text[i + 1] === '{') {
      let depth = 0;
      let j = i;
      while (j < text.length - 1) {
        if (text[j] === '{' && text[j + 1] === '{') { depth += 1; j += 2; continue; }
        if (text[j] === '}' && text[j + 1] === '}') {
          depth -= 1;
          j += 2;
          if (depth === 0) break;
          continue;
        }
        j += 1;
      }
      if (depth === 0) {
        out.push({ raw: text.slice(i, j), start: i, end: j });
        i = j;
        continue;
      }
    }
    i += 1;
  }
  return out;
}

export function splitTopLevel(text, sep = '|') {
  const parts = [];
  let buf = '';
  let curly = 0;
  let square = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.startsWith('{{', i)) { curly += 1; buf += '{{'; i += 1; continue; }
    if (text.startsWith('}}', i)) { curly -= 1; buf += '}}'; i += 1; continue; }
    if (text.startsWith('[[', i)) { square += 1; buf += '[['; i += 1; continue; }
    if (text.startsWith(']]', i)) { square -= 1; buf += ']]'; i += 1; continue; }
    if (text[i] === sep && curly === 0 && square === 0) { parts.push(buf); buf = ''; continue; }
    buf += text[i];
  }
  parts.push(buf);
  return parts;
}

export function parseTemplate(block) {
  const inner = block.slice(2, -2);
  const parts = splitTopLevel(inner).map((s) => s.trim());
  const name = parts.shift() ?? '';
  const params = {};
  const positional = [];
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq >= 0) params[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
    else positional.push(part);
  }
  return { name, params, positional };
}

/** Parse every top-level template in a page, preserving source offsets. */
export function parsePageTemplates(wikitext) {
  const commentFree = String(wikitext ?? '').replace(/<!--[\s\S]*?-->/g, '');
  return scanTopLevelTemplates(commentFree).map((item) => ({ ...item, parsed: parseTemplate(item.raw) }));
}

function findClosing(text, start, open, close) {
  let depth = 0;
  let i = start;
  while (i < text.length - 1) {
    if (text.startsWith(open, i)) { depth += 1; i += 2; continue; }
    if (text.startsWith(close, i)) {
      depth -= 1;
      i += 2;
      if (depth === 0) return i;
      continue;
    }
    i += 1;
  }
  return -1;
}

function renderTemplate(block, depth) {
  const inner = block.slice(2, -2);
  const parts = splitTopLevel(inner, '|').map((part) => part.trim());
  const name = (parts.shift() ?? '').trim().toLowerCase();
  const positional = [];
  const named = {};
  for (const part of parts) {
    const pieces = splitTopLevel(part, '=');
    if (pieces.length > 1) {
      named[pieces[0].trim()] = renderWikitext(pieces.slice(1).join('='), depth);
    } else {
      positional.push(renderWikitext(part, depth).trim());
    }
  }
  const nonEmpty = positional.filter(Boolean);
  if (name === 'mdi') return '';
  if (name === '修正') return nonEmpty[0] ?? named['原文'] ?? '';
  if (['color', 'col', 'color2', '变动数值lite', '变动', '数值', '术语'].includes(name)) {
    return nonEmpty.at(-1) ?? '';
  }
  if (name === '+' || name === '*') {
    return nonEmpty.length >= 2 ? nonEmpty.at(-1) : (nonEmpty[0] ?? '');
  }
  if (name === '!') return '|';
  return nonEmpty.at(-1) ?? Object.values(named).filter(Boolean).at(-1) ?? '';
}

function renderWikitext(text, depth) {
  if (depth > 20) return text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('{{', i)) {
      const end = findClosing(text, i, '{{', '}}');
      if (end > 0) {
        out += renderTemplate(text.slice(i, end), depth + 1);
        i = end;
        continue;
      }
    }
    if (text.startsWith('[[', i)) {
      const end = findClosing(text, i, '[[', ']]');
      if (end > 0) {
        const parts = splitTopLevel(text.slice(i + 2, end - 2), '|');
        const display = parts.length > 1 ? parts.slice(1).join('|') : parts[0];
        out += renderWikitext(display, depth + 1);
        i = end;
        continue;
      }
    }
    out += text[i];
    i += 1;
  }
  return out;
}

/** 把 PRTS wikitext 描述清洗成纯文本（递归处理模板、链接、HTML 标签）。 */
export function cleanInline(text) {
  let s = String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/<br\s*\/?>/gi, ' ');
  s = renderWikitext(s, 0);
  s = s.replace(/<[^>]+>/g, ' ');
  s = s
    .replace(/'{2,}/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0*39;/g, "'").replace(/\u200b/g, '');
  s = s
    .replace(/[ \t\r\n]+/g, ' ')
    .replace(/\s+([，。；：、）】》])/g, '$1')
    .replace(/([（【《])\s+/g, '$1');
  return s.trim();
}
