// Local persistence of non-sensitive preferences. No camera/mic media is ever
// stored — only configuration values.

import type { AppConfig } from '../types.ts';
import { defaultConfig, CONFIG_VERSION } from './defaults.ts';

const STORAGE_KEY = 'gesture-vocoder:config:v1';

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Deep-merge saved values onto defaults so new fields always get a value. */
function mergeConfig(base: AppConfig, saved: unknown): AppConfig {
  if (!isObject(saved)) return base;
  const out = structuredClone(base) as unknown as Record<string, unknown>;
  const baseObj = base as unknown as Record<string, unknown>;

  for (const key of Object.keys(baseObj)) {
    const s = (saved as Record<string, unknown>)[key];
    if (s === undefined) continue;
    if (key === 'voicings') {
      if (Array.isArray(s) && s.length === 5) out[key] = s;
      continue;
    }
    if (isObject(baseObj[key]) && isObject(s)) {
      out[key] = { ...(baseObj[key] as object), ...(s as object) };
    } else if (typeof baseObj[key] === typeof s) {
      out[key] = s;
    }
  }
  return out as unknown as AppConfig;
}

export function loadConfig(): AppConfig {
  const base = defaultConfig();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    const merged = mergeConfig(base, parsed);
    merged.version = CONFIG_VERSION;
    return merged;
  } catch {
    return base;
  }
}

export function saveConfig(config: AppConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Storage may be unavailable (private mode / quota); fail silently.
  }
}

export function clearConfig(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** A debounced saver to avoid thrashing localStorage during slider drags. */
export function makeDebouncedSaver(delayMs = 400): (config: AppConfig) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (config: AppConfig) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => saveConfig(config), delayMs);
  };
}
