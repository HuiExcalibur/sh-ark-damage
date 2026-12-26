import { num } from './format.js';
import {
  DEFAULT_WINDOW_SECONDS,
  MAX_WINDOW_SECONDS,
  FRAME_EPSILON,
} from './consts/timing.js';

export {
  DEFAULT_WINDOW_SECONDS,
  MAX_WINDOW_SECONDS,
  MAX_TIMELINE_POINTS,
  FRAME_EPSILON,
} from './consts/timing.js';

export function normalizeWindowDuration(value, warnings = [], measure = 'window') {
  let duration = num(value, DEFAULT_WINDOW_SECONDS);
  if (measure === 'window' && !(duration > 0)) {
    warnings.push(`窗口时长必须大于 0，已按 ${DEFAULT_WINDOW_SECONDS} 秒计算。`);
    duration = DEFAULT_WINDOW_SECONDS;
  }
  if (duration > MAX_WINDOW_SECONDS) {
    warnings.push(`窗口时长超过 ${MAX_WINDOW_SECONDS} 秒，已按 ${MAX_WINDOW_SECONDS} 秒处理。`);
    duration = MAX_WINDOW_SECONDS;
  }
  return duration;
}

export function countRoundsBefore(seconds, timing) {
  const { fps, frames, offset } = timing;
  return Math.max(0, Math.ceil(seconds * fps / frames - FRAME_EPSILON) - offset);
}
