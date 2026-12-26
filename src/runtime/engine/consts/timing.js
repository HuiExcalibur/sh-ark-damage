/** 计时、攻速与帧率口径的纯常量声明。 */

export const DEFAULT_WINDOW_SECONDS = 15;
export const MAX_WINDOW_SECONDS = 3600;
export const MAX_TIMELINE_POINTS = 1200;
export const FRAME_EPSILON = 1e-9;

export const ASPD = Object.freeze({
  BASE: 100,
  MIN: 20,
  MAX: 600,
});

export const FPS = Object.freeze({
  DEFAULT: 30,
  MIN: 1,
  MAX: 240,
});

export const INVALID_INTERVAL_FALLBACK = 0.01;
export const FRAME_ROUNDING_COMPENSATION = 4 * Number.EPSILON;
