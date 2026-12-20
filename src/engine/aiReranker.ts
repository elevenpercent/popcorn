/**
 * Optional AI "vibe" reranker (Gemini REST API).
 *
 * Kept strictly separate from the local math in ./algo.ts. Every function
 * here is best-effort: on any failure (no key, network, quota, bad JSON,
 * timeout) callers get `null` and continue with the algorithmic order.
 */
import type { Candidate, Movie } from '../types';
import { genreName } from '../data/genres';

export const GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite · fast' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen · deep' },
];

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
const TIMEOUT_MS = 15000;

const SYSTEM = `You are a film curator with impeccable taste. You rerank movie candidates for one viewer (or a group) by deep "vibe" fit: pacing, cinematography, tone, emotional temperature, humour style, twist style, era texture — the things metadata keywords miss.
Rules:
- Use the LOVED list as the strongest signal and the HATED list as things to steer away from.
- Return EVERY candidate id exactly once, best fit first.
- For each, write a punchy reason of AT MOST 6 words, lowercase-friendly, no emojis, no quotes. Reference a loved film when it sharpens the point, e.g. "Cold dread, slow-burn paranoia like Prisoners".`;

interface Slim {
  id: number;
  title: string;
  year: number;
  genres: string[];
  director?: string | null;
  overview?: string;
}

const slim = (m: Movie, withOverview = false): Slim => ({
  id: m.id,
  title: m.title,
  year: m.year,
  genres: m.genres.map(genreName),
  director: m.director,
  ...(withOverview ? { overview: m.overview.slice(0, 220) } : {}),
});

export interface RerankInput {
  apiKey: string;
  model: string;
  loved: Movie[]; // top 15 used
  hated: Movie[]; // top 10 used
  candidates: Candidate[]; // next batch, max 25 used
  groupNote?: string;
}

export interface RerankOutput {
  order: { id: number; reason: string }[];
}

const sixWords = (s: string) => s.replace(/["“”]/g, '').trim().split(/\s+/).slice(0, 6).join(' ');

async function callGemini(apiKey: string, model: string, payload: unknown): Promise<RerankOutput | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(payload) }] }],
        generationConfig: {
          temperature: 0.6,
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              order: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: { id: { type: 'INTEGER' }, reason: { type: 'STRING' } },
                  required: ['id', 'reason'],
                },
              },
            },
            required: ['order'],
          },
        },
      }),
    });
    if (!res.ok) throw new Error(`Gemini ${res.status}`);
    const data = await res.json();
    const text: string | undefined = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('');
    if (!text) return null;
    const parsed = JSON.parse(text) as RerankOutput;
    if (!Array.isArray(parsed.order)) return null;
    return parsed;
  } catch (e) {
    console.warn('[aiReranker] falling back to local algo:', e);
    return null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Rerank a candidate batch by vibe. Returns a NEW array (AI order + aiReason),
 * or null so the caller keeps the local order.
 */
export async function rerankByVibe(input: RerankInput): Promise<Candidate[] | null> {
  if (!input.apiKey) return null;
  const batch = input.candidates.slice(0, 25);
  if (batch.length < 2) return null;

  const out = await callGemini(input.apiKey, input.model, {
    task: input.groupNote ? 'Curate a shared stack for a group movie night.' : 'Rerank for this viewer.',
    group: input.groupNote,
    loved: input.loved.slice(0, 15).map((m) => slim(m)),
    hated: input.hated.slice(0, 10).map((m) => slim(m)),
    candidates: batch.map((c) => slim(c.movie, true)),
  });
  if (!out) return null;

  const byId = new Map(batch.map((c) => [c.movie.id, c]));
  const ranked: Candidate[] = [];
  for (const { id, reason } of out.order) {
    const c = byId.get(id);
    if (!c) continue;
    byId.delete(id);
    ranked.push({ ...c, aiReason: sixWords(reason) });
  }
  // anything the model dropped keeps its local order at the end
  ranked.push(...byId.values());
  return [...ranked, ...input.candidates.slice(25)];
}

export async function testGeminiKey(apiKey: string, model: string) {
  try {
    const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with OK' }] }] }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
