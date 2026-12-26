/** 极简 DOM 文本工具：所有用户输入/外部 JSON 内容输出前必须 esc()。 */
const ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

export function attr(value) {
  return esc(value);
}

export function safeJsonForHtml(value) {
  return esc(JSON.stringify(value, null, 2));
}

/** 轻量质数；用于给动态 input 生成稳定的 id。 */
export function fieldId(prefix, path) {
  return `${prefix}-${String(path).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function joinClasses(...values) {
  return values.filter(Boolean).join(' ');
}
