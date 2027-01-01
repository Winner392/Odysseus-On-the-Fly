import {
  DEFAULT_ENDPOINTS,
  InstanceProfile,
  ModelRefreshServiceState,
  OdysseusModel,
  RankedModelPick,
} from '../types/odysseus';
import { normalizeModels, odysseusRequest } from './odysseusClient';

export const DAILY_REFRESH_HOURS = 24;
export const DAILY_REFRESH_MS = DAILY_REFRESH_HOURS * 60 * 60 * 1000;

export interface RefreshIntervalPreset {
  hours: number;
  label: string;
  shortLabel: string;
}

export const MODEL_REFRESH_INTERVAL_PRESETS: RefreshIntervalPreset[] = [
  { hours: 1, label: 'Every hour', shortLabel: '1h' },
  { hours: 3, label: 'Every 3 hours', shortLabel: '3h' },
  { hours: 6, label: 'Every 6 hours', shortLabel: '6h' },
  { hours: 12, label: 'Every 12 hours', shortLabel: '12h' },
  { hours: 24, label: 'Once per day', shortLabel: '24h' },
  { hours: 72, label: 'Every 3 days', shortLabel: '3d' },
  { hours: 168, label: 'Once per week', shortLabel: '7d' },
  { hours: 0, label: 'Never (manual only)', shortLabel: 'Never' },
];

export function formatRefreshIntervalLabel(hours: number): string {
  const match = MODEL_REFRESH_INTERVAL_PRESETS.find((p) => p.hours === hours);
  if (match) return match.label;
  if (hours <= 0) return 'Never (manual only)';
  if (hours === 1) return 'Every hour';
  if (hours < 24) return `Every ${hours} hours`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'Once per day' : `Every ${days} days`;
}

export const INITIAL_MODEL_REFRESH_STATE: ModelRefreshServiceState = {
  enabled: true,
  autoApplyDefaults: true,
  intervalHours: DAILY_REFRESH_HOURS,
  lastRefreshedAt: null,
  nextScheduledAt: null,
  pendingOnNextConnect: true,
  status: 'deferred_until_connect',
  lastError: null,
  bestFreeChat: null,
  bestFreeAgent: null,
  totalModelsScanned: 0,
  freeModelsFound: 0,
};

export function isEmbeddingModel(model: OdysseusModel): boolean {
  if (model.isEmbedding) return true;
  const text = `${model.id} ${model.name} ${model.provider}`.toLowerCase();
  return /\b(embed|embedding|embeddings|bge-|e5-|nomic-embed|mxbai-embed|gte-|rerank|whisper|tts)\b/.test(
    text
  );
}

export function isModelFree(model: OdysseusModel): boolean {
  if (typeof model.isFree === 'boolean') return model.isFree;
  if (model.backend === 'local') return true;
  const combined = `${model.id} ${model.name} ${model.pricingLabel || ''}`.toLowerCase();
  if (
    combined.includes(':free') ||
    /\bfree\b/.test(combined) ||
    combined.includes('$0') ||
    combined.includes('0/m')
  ) {
    return true;
  }
  return false;
}

export function extractParameterBillions(model: OdysseusModel): number {
  if (typeof model.parameterBillions === 'number' && model.parameterBillions > 0) {
    return model.parameterBillions;
  }
  const text = `${model.id} ${model.name}`.toLowerCase();
  // Match MoE notations like 8x22b or 8x7b
  const moeMatch = text.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*b\b/);
  if (moeMatch) {
    const experts = parseFloat(moeMatch[1]);
    const each = parseFloat(moeMatch[2]);
    if (!Number.isNaN(experts) && !Number.isNaN(each)) {
      // Effective strength of MoE is higher than single expert, roughly 0.55 * total
      return Math.round(experts * each * 0.55);
    }
  }
  // Match standard parameter count like 70b, 32b, 14b, 8b, 72b, 235b
  const match = text.match(/(?:^|[\s:/_-])(\d+(?:\.\d+)?)\s*b(?=$|[\s:/_-])/);
  if (match) {
    const val = parseFloat(match[1]);
    if (!Number.isNaN(val) && val > 0 && val < 2000) return val;
  }
  // Known flagship families without explicit size in tag
  if (/deepseek-r1|deepseek-v3/.test(text) && !/\d+b/.test(text)) return 671;
  if (/qwen3-235|qwen-235/.test(text)) return 235;
  return 7;
}

function quantizationBonus(quant?: string): number {
  if (!quant) return 8; // Full-precision cloud or unquantized default
  const q = quant.toUpperCase();
  if (q.includes('FP16') || q.includes('BF16') || q.includes('F16')) return 14;
  if (q.includes('Q8')) return 12;
  if (q.includes('Q6')) return 10;
  if (q.includes('Q5')) return 8;
  if (q.includes('Q4')) return 6;
  if (q.includes('Q3')) return 3;
  if (q.includes('Q2')) return 1;
  return 5;
}

function contextBonus(ctx?: number, agentic = false): number {
  if (!ctx) return 0;
  const multiplier = agentic ? 1.5 : 1;
  if (ctx >= 128000) return Math.round(24 * multiplier);
  if (ctx >= 64000) return Math.round(18 * multiplier);
  if (ctx >= 32000) return Math.round(13 * multiplier);
  if (ctx >= 16000) return Math.round(7 * multiplier);
  return 2;
}

function scoreFreeModel(model: OdysseusModel, task: 'chat' | 'agent'): { score: number; reason: string } {
  const text = `${model.id} ${model.name} ${model.provider}`.toLowerCase();
  const params = extractParameterBillions(model);

  // Logarithmic + linear parameter power curve so 70B > 32B > 14B > 8B cleanly
  let score = Math.round(Math.log2(Math.max(params, 1) + 1) * 18 + Math.min(params, 120) * 0.45);
  score += quantizationBonus(model.quantization);
  score += contextBonus(model.contextLength, task === 'agent');

  const reasons: string[] = [];
  if (params >= 1) reasons.push(`${params}B`);
  if (model.contextLength) reasons.push(`${Math.round(model.contextLength / 1024)}k ctx`);

  if (task === 'chat') {
    if (/\b(instruct|chat)\b/.test(text)) score += 10;
    if (/llama-?3\.3|qwen3|qwen2\.5|gemma-?3|deepseek-v3|mistral-large/.test(text)) {
      score += 14;
    }
    if (/coder|code/.test(text)) {
      // Slight preference for general instruct over pure code-only models in general chat
      score -= 6;
    }
    if (model.status === 'loaded') {
      score += 6;
      reasons.push('loaded');
    }
  } else {
    // Agentic tasks prioritize reasoning, coding, tool-use, and planning strength
    const hasReasoning =
      Boolean(model.supportsReasoning) || /\b(r1|reasoning|think|qwq|o1|o3)\b/.test(text);
    const hasCodingOrTools =
      Boolean(model.supportsTools) ||
      /\b(coder|devstral|qwen3|qwen2\.5|llama-?3\.3|deepseek-v3|mistral|tool)\b/.test(text);

    if (hasReasoning) {
      score += 22;
      reasons.push('reasoning');
    }
    if (hasCodingOrTools) {
      score += 16;
      reasons.push('tool/code');
    }
    if (model.status === 'loaded') {
      score += 4;
    }
  }

  // Slight preference for non-downloading ready models
  if (model.status === 'downloading') {
    score -= 35;
  }

  reasons.push(model.backend === 'local' ? 'free local' : 'free cloud');
  return { score, reason: reasons.join(' · ') };
}

export function rankFreeModels(models: OdysseusModel[]): {
  freeEligible: OdysseusModel[];
  bestFreeChat: RankedModelPick | null;
  bestFreeAgent: RankedModelPick | null;
} {
  const freeEligible = models.filter(
    (m) => isModelFree(m) && !isEmbeddingModel(m) && m.status !== 'downloading'
  );

  if (freeEligible.length === 0) {
    return { freeEligible: [], bestFreeChat: null, bestFreeAgent: null };
  }

  const pickTop = (task: 'chat' | 'agent'): RankedModelPick => {
    const scored = freeEligible
      .map((model) => {
        const { score, reason } = scoreFreeModel(model, task);
        return { model, score, reason };
      })
      .sort((a, b) => b.score - a.score);

    const top = scored[0];
    return {
      modelId: top.model.id,
      modelName: top.model.name,
      score: top.score,
      reason: top.reason,
      costTier: top.model.backend === 'local' ? 'Free (Local)' : 'Free (Cloud)',
    };
  };

  return {
    freeEligible,
    bestFreeChat: pickTop('chat'),
    bestFreeAgent: pickTop('agent'),
  };
}

export function isDailyRefreshDue(
  state: ModelRefreshServiceState,
  nowMs: number = Date.now()
): boolean {
  if (!state.enabled || state.intervalHours <= 0) return false;
  if (state.pendingOnNextConnect) return true;
  if (!state.lastRefreshedAt) return true;
  const lastMs = Date.parse(state.lastRefreshedAt);
  if (Number.isNaN(lastMs)) return true;
  const intervalMs = state.intervalHours * 60 * 60 * 1000;
  return nowMs - lastMs >= intervalMs;
}

export function computeNextRefreshIso(
  fromIso: string,
  intervalHours = DAILY_REFRESH_HOURS
): string | null {
  if (intervalHours <= 0) return null;
  const base = Date.parse(fromIso);
  const start = Number.isNaN(base) ? Date.now() : base;
  return new Date(start + intervalHours * 60 * 60 * 1000).toISOString();
}

export async function runModelDiscoveryRefresh(
  profile: InstanceProfile,
  token: string
): Promise<{
  ok: boolean;
  models: OdysseusModel[];
  bestFreeChat: RankedModelPick | null;
  bestFreeAgent: RankedModelPick | null;
  freeModelsFound: number;
  latencyMs: number;
  error?: string;
}> {
  const ep = { ...DEFAULT_ENDPOINTS, ...profile.endpoints };
  const started = performance.now();

  const [modelsRes, cookbookRes] = await Promise.all([
    odysseusRequest(profile, token, ep.models),
    odysseusRequest(profile, token, ep.cookbook),
  ]);

  const latencyMs = Math.round(performance.now() - started);

  if (!modelsRes.ok && !cookbookRes.ok) {
    return {
      ok: false,
      models: [],
      bestFreeChat: null,
      bestFreeAgent: null,
      freeModelsFound: 0,
      latencyMs,
      error: modelsRes.error || cookbookRes.error || 'Could not reach Odysseus model endpoints.',
    };
  }

  const primary = modelsRes.ok ? normalizeModels(modelsRes.data) : [];
  const cookbook = cookbookRes.ok ? normalizeModels(cookbookRes.data) : [];

  // Merge and deduplicate by model ID (primary /api/models takes precedence for live status)
  const mergedMap = new Map<string, OdysseusModel>();
  for (const m of cookbook) {
    mergedMap.set(m.id, m);
  }
  for (const m of primary) {
    const existing = mergedMap.get(m.id);
    mergedMap.set(m.id, existing ? { ...existing, ...m } : m);
  }

  const merged = Array.from(mergedMap.values());
  const { freeEligible, bestFreeChat, bestFreeAgent } = rankFreeModels(merged);

  return {
    ok: true,
    models: merged,
    bestFreeChat,
    bestFreeAgent,
    freeModelsFound: freeEligible.length,
    latencyMs,
  };
}
