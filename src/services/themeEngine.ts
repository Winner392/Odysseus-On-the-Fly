import {
  OdysseusPref,
  OdysseusThemePresetId,
  OdysseusVisualConfig,
  UiDensity,
} from '../types/odysseus';

export interface ThemePresetDefinition {
  id: OdysseusThemePresetId;
  label: string;
  isDark: boolean;
  description: string;
  bg: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  fg: string;
  fgMuted: string;
  accent: string;
  accentHover: string;
  accentFg: string;
}

export const ODYSSEUS_THEME_PRESETS: Record<OdysseusThemePresetId, ThemePresetDefinition> = {
  light: {
    id: 'light',
    label: 'Odysseus Light',
    isDark: false,
    description: 'Clean studio neutral slate with sapphire accent',
    bg: '#f8fafc',
    surface: '#ffffff',
    surfaceMuted: '#f1f5f9',
    border: '#e2e8f0',
    fg: '#0f172a',
    fgMuted: '#475569',
    accent: '#2563eb',
    accentHover: '#1d4ed8',
    accentFg: '#ffffff',
  },
  dark: {
    id: 'dark',
    label: 'Odysseus Dark',
    isDark: true,
    description: 'Default Odysseus charcoal workspace',
    bg: '#101318',
    surface: '#161b22',
    surfaceMuted: '#1f2631',
    border: '#2b3341',
    fg: '#eef2f6',
    fgMuted: '#94a3b8',
    accent: '#3b82f6',
    accentHover: '#2563eb',
    accentFg: '#ffffff',
  },
  midnight: {
    id: 'midnight',
    label: 'Midnight',
    isDark: true,
    description: 'Deep slate navy tuned for low-glare desktop setups',
    bg: '#090d16',
    surface: '#0f1625',
    surfaceMuted: '#172136',
    border: '#22304a',
    fg: '#f1f5f9',
    fgMuted: '#93a4bd',
    accent: '#3b82f6',
    accentHover: '#2563eb',
    accentFg: '#ffffff',
  },
  claude: {
    id: 'claude',
    label: 'Claude Warm',
    isDark: true,
    description: 'Warm espresso charcoal with muted terracotta accent',
    bg: '#1a1816',
    surface: '#23201d',
    surfaceMuted: '#2e2a26',
    border: '#3b3530',
    fg: '#f5f2ed',
    fgMuted: '#b5aca1',
    accent: '#d97757',
    accentHover: '#c46444',
    accentFg: '#ffffff',
  },
  gpt: {
    id: 'gpt',
    label: 'Graphite (GPT)',
    isDark: true,
    description: 'Neutral matte graphite with emerald controls',
    bg: '#1c1c1c',
    surface: '#242424',
    surfaceMuted: '#2f2f2f',
    border: '#3a3a3a',
    fg: '#f2f2f2',
    fgMuted: '#a6a6a6',
    accent: '#10a37f',
    accentHover: '#0d8a6a',
    accentFg: '#ffffff',
  },
  eclipse: {
    id: 'eclipse',
    label: 'Eclipse',
    isDark: true,
    description: 'Obsidian dark canvas with crisp indigo highlights',
    bg: '#0c0c12',
    surface: '#14141e',
    surfaceMuted: '#1d1d2b',
    border: '#2a2a3e',
    fg: '#f0f0f8',
    fgMuted: '#9b9bb5',
    accent: '#6366f1',
    accentHover: '#4f46e5',
    accentFg: '#ffffff',
  },
  terminal: {
    id: 'terminal',
    label: 'Terminal',
    isDark: true,
    description: 'Carbon console aesthetic with phosphor green accent',
    bg: '#090d0b',
    surface: '#101613',
    surfaceMuted: '#17211c',
    border: '#23332a',
    fg: '#e6f5ea',
    fgMuted: '#8eb09a',
    accent: '#16a34a',
    accentHover: '#15803d',
    accentFg: '#ffffff',
  },
  paper: {
    id: 'paper',
    label: 'Paper',
    isDark: false,
    description: 'Editorial warm paper canvas with muted amber ink',
    bg: '#f5f3ee',
    surface: '#fdfcf9',
    surfaceMuted: '#ebe7de',
    border: '#dfd9cc',
    fg: '#1f1d1a',
    fgMuted: '#635d54',
    accent: '#b45309',
    accentHover: '#92400e',
    accentFg: '#ffffff',
  },
  lavender: {
    id: 'lavender',
    label: 'Lavender',
    isDark: false,
    description: 'Soft cool tint with deep plum-violet controls',
    bg: '#f4f3fa',
    surface: '#ffffff',
    surfaceMuted: '#eae7f5',
    border: '#dcd7ec',
    fg: '#1d192b',
    fgMuted: '#5e5875',
    accent: '#6d28d9',
    accentHover: '#5b21b6',
    accentFg: '#ffffff',
  },
};

export const ACCENT_SWATCHES = [
  { label: 'Odysseus Blue', hex: '#2563eb' },
  { label: 'Cobalt', hex: '#3b82f6' },
  { label: 'Emerald', hex: '#10a37f' },
  { label: 'Terracotta', hex: '#d97757' },
  { label: 'Indigo', hex: '#6366f1' },
  { label: 'Violet', hex: '#6d28d9' },
  { label: 'Amber', hex: '#b45309' },
  { label: 'Crimson', hex: '#dc2626' },
  { label: 'Phosphor Green', hex: '#16a34a' },
];

export const DEFAULT_VISUAL_CONFIG: OdysseusVisualConfig = {
  preset: 'midnight',
  uiScale: 1,
  density: 'standard',
  sourceLabel: 'Default preset',
};

function isValidHexColor(val: unknown): val is string {
  return typeof val === 'string' && /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.test(val.trim());
}

function expandHex(hex: string): string {
  const clean = hex.trim().replace('#', '');
  if (clean.length === 3) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`;
  }
  return `#${clean}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const full = expandHex(hex).slice(1);
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function darkenHex(hex: string, factor = 0.85): string {
  const [r, g, b] = hexToRgb(hex);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n * factor)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function pickContrastingText(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  // Relative luminance heuristic for WCAG AA legibility
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#0f172a' : '#ffffff';
}

function normalizePresetName(raw: unknown): OdysseusThemePresetId | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  const map: Record<string, OdysseusThemePresetId> = {
    light: 'light',
    defaultlight: 'light',
    dark: 'dark',
    defaultdark: 'dark',
    midnight: 'midnight',
    navy: 'midnight',
    claude: 'claude',
    warm: 'claude',
    gpt: 'gpt',
    chatgpt: 'gpt',
    graphite: 'gpt',
    eclipse: 'eclipse',
    obsidian: 'eclipse',
    terminal: 'terminal',
    matrix: 'terminal',
    cyberpunk: 'eclipse',
    paper: 'paper',
    cream: 'paper',
    lavender: 'lavender',
    cute: 'lavender',
    purple: 'lavender',
  };
  return map[cleaned] ?? null;
}

function normalizeScale(raw: unknown): number | null {
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? parseFloat(raw) : NaN;
  if (Number.isNaN(num)) return null;
  // Support both 90..115 percentage scale and 0.9..1.15 decimal scale
  const decimal = num > 10 ? num / 100 : num;
  if (decimal < 0.85 || decimal > 1.2) return null;
  return Math.round(decimal * 100) / 100;
}

function normalizeDensity(raw: unknown): UiDensity | null {
  if (typeof raw !== 'string') return null;
  const lower = raw.trim().toLowerCase();
  if (lower === 'compact' || lower === 'dense') return 'compact';
  if (lower === 'comfortable' || lower === 'spacious') return 'comfortable';
  if (lower === 'standard' || lower === 'normal' || lower === 'default') return 'standard';
  return null;
}

/**
 * Extracts visual theme configuration from an Odysseus instance's
 * `/api/auth/settings` and `/api/prefs` payloads without modifying the remote server.
 */
export function extractRemoteOdysseusTheme(
  settings: Record<string, unknown>,
  prefs: OdysseusPref[]
): OdysseusVisualConfig | null {
  const prefMap: Record<string, unknown> = {};
  for (const p of prefs) {
    prefMap[p.key] = p.value;
  }

  const lookup = (...keys: string[]): unknown => {
    for (const k of keys) {
      if (prefMap[k] !== undefined && prefMap[k] !== null && prefMap[k] !== '') {
        return prefMap[k];
      }
      if (settings[k] !== undefined && settings[k] !== null && settings[k] !== '') {
        return settings[k];
      }
    }
    return undefined;
  };

  const rawTheme = lookup('theme', 'odysseus_theme', 'ui_theme', 'color_theme', 'appearance');
  const rawAccent = lookup('accent_color', 'accent', 'theme_accent', 'primary_color');
  const rawScale = lookup('ui_scale', 'odysseus_ui_scale', 'font_scale', 'scale');
  const rawDensity = lookup('ui_density', 'density', 'layout_density');
  const rawCustomTheme = lookup('custom_theme', 'custom_themes');

  const preset = normalizePresetName(rawTheme);
  const accentHex = isValidHexColor(rawAccent) ? expandHex(rawAccent) : undefined;
  const uiScale = normalizeScale(rawScale);
  const density = normalizeDensity(rawDensity);

  let customVars: OdysseusVisualConfig['customVars'];
  if (rawCustomTheme && typeof rawCustomTheme === 'object' && !Array.isArray(rawCustomTheme)) {
    const obj = rawCustomTheme as Record<string, unknown>;
    const candidateVars: OdysseusVisualConfig['customVars'] = {};
    if (isValidHexColor(obj.bg || obj['--bg'])) candidateVars.bg = expandHex(String(obj.bg || obj['--bg']));
    if (isValidHexColor(obj.surface || obj['--surface']))
      candidateVars.surface = expandHex(String(obj.surface || obj['--surface']));
    if (isValidHexColor(obj.fg || obj['--fg'])) candidateVars.fg = expandHex(String(obj.fg || obj['--fg']));
    if (isValidHexColor(obj.border || obj['--border']))
      candidateVars.border = expandHex(String(obj.border || obj['--border']));
    if (Object.keys(candidateVars).length > 0) {
      customVars = candidateVars;
    }
  }

  if (!preset && !accentHex && !uiScale && !density && !customVars) {
    return null;
  }

  return {
    preset: preset ?? 'dark',
    accentHex,
    uiScale: uiScale ?? 1,
    density: density ?? 'standard',
    sourceLabel:
      typeof rawTheme === 'string' && rawTheme.trim()
        ? `PC Odysseus (${rawTheme.trim()})`
        : 'PC Odysseus config',
    customVars,
  };
}

/**
 * Applies the resolved visual config to document root CSS variables and `.dark` class.
 */
export function applyVisualConfigToDocument(config: OdysseusVisualConfig): void {
  const preset = ODYSSEUS_THEME_PRESETS[config.preset] || ODYSSEUS_THEME_PRESETS.dark;
  const root = document.documentElement;

  if (preset.isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.setAttribute('data-odysseus-theme', preset.id);
  root.setAttribute('data-odysseus-density', config.density);

  const bg = config.customVars?.bg || preset.bg;
  const surface = config.customVars?.surface || preset.surface;
  const surfaceMuted = config.customVars?.surfaceMuted || preset.surfaceMuted;
  const border = config.customVars?.border || preset.border;
  const fg = config.customVars?.fg || preset.fg;
  const fgMuted = config.customVars?.fgMuted || preset.fgMuted;

  const accent = isValidHexColor(config.accentHex) ? expandHex(config.accentHex) : preset.accent;
  const accentHover = isValidHexColor(config.accentHex) ? darkenHex(accent, 0.86) : preset.accentHover;
  const accentFg = isValidHexColor(config.accentHex) ? pickContrastingText(accent) : preset.accentFg;
  const [ar, ag, ab] = hexToRgb(accent);
  const accentSoft = `rgba(${ar}, ${ag}, ${ab}, ${preset.isDark ? 0.16 : 0.1})`;

  root.style.setProperty('--ody-bg', bg);
  root.style.setProperty('--ody-surface', surface);
  root.style.setProperty('--ody-surface-muted', surfaceMuted);
  root.style.setProperty('--ody-border', border);
  root.style.setProperty('--ody-fg', fg);
  root.style.setProperty('--ody-fg-muted', fgMuted);
  root.style.setProperty('--ody-accent', accent);
  root.style.setProperty('--ody-accent-hover', accentHover);
  root.style.setProperty('--ody-accent-fg', accentFg);
  root.style.setProperty('--ody-accent-soft', accentSoft);
  root.style.setProperty('--ody-ui-scale', String(config.uiScale || 1));

  // Keep Android/iOS standalone status bar color synced with active Odysseus theme
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', surface);
  }
}
