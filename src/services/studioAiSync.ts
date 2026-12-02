import { createElement, type ReactNode } from 'react';
import {
  getAuthBearerHeaders,
  getCachedBackendAvailability,
  resolveApiUrl,
  safeApiFetch,
} from './apiClient';
import { getBotProtectionHeaders } from './recaptchaSecurity';

export type ChatPersona = 'general' | 'producer' | 'mixing' | 'dj' | 'songwriter' | 'growth';
export type ChatModelTier = 'general' | 'fast' | 'complex' | 'deep';
export type ThinkingMode = 'auto' | 'low' | 'high';
export type StudioTabId = 'social' | 'creation' | 'daw' | 'vdj' | 'discover' | 'offline';

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataBase64: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: number;
  modelUsed?: string;
  fallbackNote?: string;
  attachments?: ChatAttachment[];
  sources?: GroundingSource[];
}

export interface ChatThread {
  id: string;
  title: string;
  persona: ChatPersona;
  updatedAt: number;
  messages: ChatMessage[];
}

export interface ChatPrefs {
  persona: ChatPersona;
  modelTier: ChatModelTier;
  thinkingMode: ThinkingMode;
  languagePreference: string;
  enableWebSearch: boolean;
  includeStudioContext: boolean;
  customSystemInstruction: string;
}

export interface StudioAiContextPayload {
  activeTab: StudioTabId;
  bpm: number;
  beatSignature: string;
  activeTrackTitle: string;
  projectCount?: number;
  creatorName?: string;
  creatorRole?: string;
  nowPlayingTitle?: string;
}

export const AI_THREADS_STORAGE_KEY = 'sounddeck_studio_ai_threads_v2';
export const AI_PREFS_STORAGE_KEY = 'sounddeck_studio_ai_prefs_v2';
export const AI_ACTIVE_THREAD_KEY = 'sounddeck_studio_ai_active_thread_v2';
export const AI_SYNC_EVENT = 'sounddeck:ai-sync';
export const AI_OPEN_DRAWER_EVENT = 'sounddeck:ai-open-drawer';
export const MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024;

export const DEFAULT_CHAT_PREFS: ChatPrefs = {
  persona: 'general',
  modelTier: 'general',
  thinkingMode: 'auto',
  languagePreference: 'auto',
  enableWebSearch: false,
  includeStudioContext: true,
  customSystemInstruction: '',
};

export const PERSONA_OPTIONS: {
  id: ChatPersona;
  label: string;
  shortDesc: string;
  starters: string[];
}[] = [
  {
    id: 'general',
    label: 'Global AI Assistant',
    shortDesc: 'Anything globally: daily tasks, Reels guides, video games, coding & music',
    starters: [
      'Give me a step-by-step guide to shoot, edit & post a viral Reel.',
      'Coach me on winning strategies, settings & tips for my favorite video game.',
      'Help me plan my daily tasks, study schedule, or debug a coding project.',
      'Give me a production & mix rollout plan for my active SoundDeck session.',
    ],
  },
  {
    id: 'producer',
    label: 'Producer AI',
    shortDesc: 'Beats, chords, arrangement & Lyria prompts',
    starters: [
      'Suggest an Afrobeats chord progression & Lyria prompt for this BPM.',
      'Design a 16-bar beat arrangement with drop tension cues.',
      'What bassline rhythm locks best with syncopated shakers?',
    ],
  },
  {
    id: 'mixing',
    label: 'Mix Engineer',
    shortDesc: 'EQ, compression, vocal pocket & mastering',
    starters: [
      'How should I EQ and compress vocals over a heavy 808 sub bass?',
      'Give me mastering targets (LUFS, true peak, stereo width) for streaming.',
      'Fix muddy low-mids between my synth pad and snare.',
    ],
  },
  {
    id: 'dj',
    label: 'DJ Selector',
    shortDesc: 'Virtual DJ transitions, Camelot keys & FX',
    starters: [
      'How do I smoothly transition from 112 BPM Afrobeats into 124 BPM House?',
      'Suggest Filter, Flanger & Reverb phrasing for a high-energy drop.',
      'Explain Camelot wheel harmonic mixing for a 45-minute club set.',
    ],
  },
  {
    id: 'songwriter',
    label: 'Songwriter',
    shortDesc: 'Hooks, rhyme schemes, English / Kiswahili / Sheng',
    starters: [
      'Write a catchy 8-bar chorus hook matching my active BPM.',
      'Blend English and Sheng lines smoothly for an East African club anthem.',
      'Improve the rhythm and syllable count of a verse I paste here.',
    ],
  },
  {
    id: 'growth',
    label: 'Creator Growth',
    shortDesc: 'TikTok, IG Reels, YouTube & BuymeSoda',
    starters: [
      'Build a 3-day TikTok, IG Reels & BuymeSoda teaser rollout for my new drop.',
      'Write 5 short-form video hook captions for a studio clip.',
      'Plan a fan-club premiere message for WhatsApp & Instagram.',
    ],
  },
];

export const MODEL_OPTIONS: { id: ChatModelTier; label: string }[] = [
  { id: 'general', label: 'ChatGPT 4o (Reliable Default)' },
  { id: 'fast', label: 'ChatGPT 4o-mini (Ultra Fast)' },
  { id: 'complex', label: 'ChatGPT 4o Advanced (Auto-Fallback)' },
  { id: 'deep', label: 'ChatGPT o3-mini (Deep / Reasoning)' },
];

export const LANGUAGE_OPTIONS = [
  { id: 'auto', label: 'Auto Match' },
  { id: 'english', label: 'English' },
  { id: 'kiswahili', label: 'Kiswahili' },
  { id: 'sheng', label: 'Sheng' },
  { id: 'french', label: 'Français' },
  { id: 'spanish', label: 'Español' },
];

export function createWelcomeMessage(persona: ChatPersona, bpm: number, trackTitle: string): ChatMessage {
  const personaInfo = PERSONA_OPTIONS.find((p) => p.id === persona) || PERSONA_OPTIONS[0];
  return {
    id: `welcome_${Date.now()}`,
    role: 'model',
    text: `Ready in **${personaInfo.label}** mode powered by **ChatGPT** (synced across SoundDeck Studio, active track **"${trackTitle}"** · ${bpm} BPM). Ask me **anything globally** — daily tasks, how to shoot & edit Reels, video game guides & pro tips, coding help, or studio production.`,
    createdAt: Date.now(),
    modelUsed: 'gpt-4o',
  };
}

export function createFreshThread(persona: ChatPersona, bpm: number, trackTitle: string): ChatThread {
  return {
    id: `thr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: 'Global & Studio Session',
    persona,
    updatedAt: Date.now(),
    messages: [createWelcomeMessage(persona, bpm, trackTitle)],
  };
}

export function readStoredThreads(bpm: number, activeTrackTitle: string): ChatThread[] {
  try {
    const raw = localStorage.getItem(AI_THREADS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ChatThread[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage read error
  }
  return [createFreshThread('general', bpm, activeTrackTitle)];
}

export function persistStoredThreads(threads: ChatThread[]): void {
  try {
    const slim = threads.slice(0, 15).map((t) => ({
      ...t,
      messages: t.messages.slice(-40).map((m) => ({
        ...m,
        attachments: m.attachments?.map((a) => ({ ...a, dataBase64: '' })),
      })),
    }));
    localStorage.setItem(AI_THREADS_STORAGE_KEY, JSON.stringify(slim));
  } catch {
    // ignore quota errors
  }
}

export function readStoredPrefs(): ChatPrefs {
  try {
    const raw = localStorage.getItem(AI_PREFS_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<ChatPrefs>;
      return {
        persona: p.persona || 'general',
        modelTier: p.modelTier || 'general',
        thinkingMode: p.thinkingMode || 'auto',
        languagePreference: p.languagePreference || 'auto',
        enableWebSearch: Boolean(p.enableWebSearch),
        includeStudioContext: p.includeStudioContext !== false,
        customSystemInstruction: typeof p.customSystemInstruction === 'string' ? p.customSystemInstruction : '',
      };
    }
  } catch {
    // ignore storage read error
  }
  return { ...DEFAULT_CHAT_PREFS };
}

export function persistStoredPrefs(prefs: ChatPrefs): void {
  try {
    localStorage.setItem(AI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

export function readStoredActiveThreadId(fallbackId: string): string {
  try {
    const saved = localStorage.getItem(AI_ACTIVE_THREAD_KEY);
    if (saved) return saved;
  } catch {
    // ignore
  }
  return fallbackId;
}

export function persistActiveThreadId(threadId: string): void {
  try {
    localStorage.setItem(AI_ACTIVE_THREAD_KEY, threadId);
  } catch {
    // ignore
  }
}

export interface AiSyncEventDetail {
  sourceId: string;
  threads: ChatThread[];
  activeThreadId: string;
  prefs: ChatPrefs;
}

export function emitAiSync(detail: AiSyncEventDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<AiSyncEventDetail>(AI_SYNC_EVENT, { detail }));
}

export function requestOpenStudioAiDrawer(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(AI_OPEN_DRAWER_EVENT));
}

export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Unable to read file.'));
    reader.readAsDataURL(file);
  });
}

export function buildLocalStudioChatReply(params: {
  prompt: string;
  persona: ChatPersona;
  bpm: number;
  beatSignature: string;
  activeTab: StudioTabId;
  activeTrackTitle: string;
}): string {
  const { prompt, persona, bpm, beatSignature, activeTab, activeTrackTitle } = params;
  const lower = prompt.toLowerCase();
  const halfBpm = Math.max(50, Math.round(bpm / 2));
  const beatMs = Math.round(60000 / Math.max(40, bpm));
  const eighthDelay = Math.round(beatMs / 2);

  if (lower.includes('reel') || lower.includes('capcut') || lower.includes('tiktok') || lower.includes('short')) {
    return [
      `**Step-by-Step Guide: How to Make High-Retention Reels**`,
      `1. **Hook in the First 1.5s**: Start mid-action or drop a bold text overlay in SoundDeck's **CapCut-style Editor** (e.g., *"Wait for the transition..."*).`,
      `2. **Aspect Ratio & Framing**: Shoot in **9:16 Vertical** inside **Watch & Reels → Record**. Keep bright eye-level lighting.`,
      `3. **Tight Trim & Pacing**: Cut pauses using the Trim Slider, boost punch with **1.1x–1.25x** speed or filter grade (**Cyber Neon** / **Cinematic Warm**).`,
      `4. **Collab Growth**: Invite creators to **Duet / Remix** your reel and reply to comments with emoji highlights.`,
    ].join('\n');
  }

  if (
    lower.includes('game') ||
    lower.includes('gaming') ||
    lower.includes('fps') ||
    lower.includes('fifa') ||
    lower.includes('fc') ||
    lower.includes('minecraft') ||
    lower.includes('fortnite') ||
    lower.includes('valorant') ||
    lower.includes('play')
  ) {
    return [
      `**Video Game Strategy & Pro Improvement Guide**`,
      `1. **Core Controls & Sensitivity**: Warm up 5 minutes before ranked matches. Lower aim sensitivity slightly for consistent crosshair precision, and bind key actions to comfortable thumb/finger keys.`,
      `2. **Frame Rate & Input Latency**: Cap framerate smoothly to match your screen refresh rate, disable heavy motion blur, and prioritize wired or low-latency audio cues.`,
      `3. **Game Sense Loop**: Track objective timers, manage resources/stamina before pushing, and review 1 mistake after every round.`,
      `4. **Tell me the exact game title** (e.g., *EA FC, Fortnite, GTA, Valorant, Call of Duty, Minecraft, Chess*) and I will break down exact mechanics, builds, and controls!`,
    ].join('\n');
  }

  if (
    lower.includes('task') ||
    lower.includes('plan') ||
    lower.includes('schedule') ||
    lower.includes('todo') ||
    lower.includes('study') ||
    lower.includes('code')
  ) {
    return [
      `**Global Task & Action Planner**`,
      `- **Top Priority (Next 25 mins)**: Pick the single highest-impact deliverable and finish an unpolished first draft without context switching.`,
      `- **Break Down Big Goals**: Split complex tasks into 3 concrete 15-minute checkboxes.`,
      `- **Share Specifics**: Paste your exact to-do list, homework topic, or code snippet here for tailored step-by-step execution.`,
    ].join('\n');
  }

  if (persona === 'dj') {
    return [
      `**Local DJ Booth Cheat Sheet** (${bpm} BPM · ${beatSignature})`,
      `- **Harmonic Blend**: Keep phrasing locked on 16-bar boundaries (~${Math.round((64 * 60) / Math.max(40, bpm))}s at ${bpm} BPM).`,
      `- **EQ Swap**: Roll Deck B low EQ down -9 dB before raising the crossfader, then swap lows cleanly on bar 1.`,
      `- **Half-Time Drop**: Drop from ${bpm} BPM into a ${halfBpm} BPM breakdown using 1/8 delay (${eighthDelay} ms) + high-pass filter sweep.`,
    ].join('\n');
  }

  if (persona === 'mixing') {
    return [
      `**Local Mixing & Mastering Pocket** for **"${activeTrackTitle}"** (${bpm} BPM)`,
      `- **Low-End Headroom**: High-pass instruments above 90 Hz so sub-bass & kick stay clean.`,
      `- **Reverb / Delay Math**: Quarter-note delay = \`${beatMs} ms\`, dotted 1/8th = \`${Math.round(beatMs * 0.75)} ms\`.`,
      `- **Master Limiter**: Target \`-14 LUFS\` integrated with ceiling at \`-1.0 dBTP\`.`,
    ].join('\n');
  }

  if (persona === 'songwriter') {
    return [
      `**Songwriting Scaffold** (${bpm} BPM · ${beatSignature})`,
      `- **Prompt Focus**: "${prompt.slice(0, 100)}"`,
      `- **Hook Rhythm**: Try a 2-bar call-and-response phrase starting on beat 1 and answering on the '&' of beat 3.`,
      `- **Structure**: 8-bar Intro → 16-bar Verse → 8-bar Hook → 4-bar Drop.`,
    ].join('\n');
  }

  if (persona === 'growth') {
    return [
      `**Release Rollout Plan** for **"${activeTrackTitle}"**`,
      `- **Teaser Clip**: Export a crisp 15-second chorus hook from the **DAW** or **Offline Library** tab.`,
      `- **Social Hub Post**: Publish your track preview + link your **BuymeSoda** handle so fans can tip directly.`,
    ].join('\n');
  }

  return [
    `**SoundDeck Global AI Helper (Offline Fallback)** · Tab: \`${activeTab.toUpperCase()}\` · **${bpm} BPM** (${beatSignature})`,
    `- Ask me about **any task globally**: making & editing Reels, video game guides & pro controls, daily productivity/coding, or music creation ("${activeTrackTitle}", 1 beat = \`${beatMs} ms\`).`,
    `- Connect your live backend (\`GEMINI_API_KEY\`) for full real-time cloud Gemini streaming & Web Search grounding.`,
  ].join('\n');
}

export function detectStudioActions(
  text: string,
  currentBpm: number,
  activeTab: StudioTabId
): { bpms: number[]; tabs: { id: StudioTabId; label: string }[] } {
  const bpms: number[] = [];
  const bpmMatches = text.matchAll(/\b(\d{2,3})\s*BPM\b/gi);
  for (const m of bpmMatches) {
    const val = Number(m[1]);
    if (val >= 55 && val <= 200 && val !== currentBpm && !bpms.includes(val)) {
      bpms.push(val);
    }
  }

  const tabs: { id: StudioTabId; label: string }[] = [];
  const lower = text.toLowerCase();
  if ((lower.includes('virtual dj') || lower.includes('virtualdj') || lower.includes('camelot')) && activeTab !== 'vdj') {
    tabs.push({ id: 'vdj', label: 'Open Virtual DJ' });
  }
  if ((lower.includes('daw') || lower.includes('mastering') || lower.includes('vocal pocket')) && activeTab !== 'daw') {
    tabs.push({ id: 'daw', label: 'Open DAW' });
  }
  if ((lower.includes('lyria') || lower.includes('beat pad') || lower.includes('lyrics')) && activeTab !== 'creation') {
    tabs.push({ id: 'creation', label: 'Open Music Creation' });
  }
  if ((lower.includes('tiktok') || lower.includes('instagram') || lower.includes('reel') || lower.includes('buymesoda')) && activeTab !== 'social') {
    tabs.push({ id: 'social', label: 'Open Social Hub' });
  }

  return { bpms: bpms.slice(0, 2), tabs: tabs.slice(0, 2) };
}

export function formatInlineMarkdown(line: string, keyPrefix: string): ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return createElement(
        'strong',
        { key: `${keyPrefix}_b_${i}`, className: 'font-semibold text-slate-100' },
        tok.slice(2, -2)
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return createElement(
        'code',
        {
          key: `${keyPrefix}_c_${i}`,
          className:
            'px-1.5 py-0.5 rounded bg-[#0B0D10] border border-[#2A313E] font-mono text-[11px] text-amber-300',
        },
        tok.slice(1, -1)
      );
    }
    return createElement('span', { key: `${keyPrefix}_t_${i}` }, tok);
  });
}

export async function streamSyncedAiReply(params: {
  threadMessages: ChatMessage[];
  prefs: ChatPrefs;
  studioContext: StudioAiContextPayload;
  signal: AbortSignal;
  onMeta: (meta: { modelUsed?: string; fallbackUsed?: boolean; fallbackFrom?: string }) => void;
  onChunk: (deltaText: string) => void;
  onDone: (done: {
    modelUsed?: string;
    sources?: GroundingSource[];
    fallbackUsed?: boolean;
    fallbackFrom?: string;
  }) => void;
  onConfigIssue: (info: { keyMissingOrInvalid?: boolean; freeKeyGuideUrl?: string }) => void;
}): Promise<
  | { kind: 'streamed' }
  | {
      kind: 'fallback';
      reply: string;
      modelUsed?: string;
      sources?: GroundingSource[];
      fallbackNote?: string;
    }
> {
  const { threadMessages, prefs, studioContext, signal, onMeta, onChunk, onDone, onConfigIssue } =
    params;

  const apiMessages = threadMessages
    .filter((m) => !m.id.startsWith('welcome_'))
    .map((m) => ({
      role: m.role,
      text: m.text,
      attachments: m.attachments
        ?.filter((a) => Boolean(a.dataBase64))
        .map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          dataBase64: a.dataBase64,
        })),
    }));

  const payload = {
    messages: apiMessages,
    persona: prefs.persona,
    modelTier: prefs.modelTier,
    thinkingMode: prefs.thinkingMode,
    languagePreference: prefs.languagePreference,
    enableWebSearch: prefs.enableWebSearch,
    customSystemInstruction: prefs.customSystemInstruction,
    studioContext: prefs.includeStudioContext ? studioContext : undefined,
  };

  let receivedAnyChunk = false;

  try {
    if (getCachedBackendAvailability() === false) {
      throw new Error('Static host mode');
    }

    const [shieldHeaders, authHeaders] = await Promise.all([
      getBotProtectionHeaders('gemini_chat_stream').catch(() => ({})),
      getAuthBearerHeaders(),
    ]);

    const res = await fetch(resolveApiUrl('/api/gemini/chat/stream'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...shieldHeaders, ...authHeaders },
      body: JSON.stringify(payload),
      signal,
    });

    const streamContentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok) {
      if (streamContentType.includes('application/json')) {
        const errJson = (await res.json().catch(() => null)) as {
          error?: string;
          keyMissingOrInvalid?: boolean;
          billingRequired?: boolean;
          freeKeyGuideUrl?: string;
        } | null;
        if (errJson?.keyMissingOrInvalid || errJson?.billingRequired) {
          onConfigIssue({
            keyMissingOrInvalid: Boolean(errJson.keyMissingOrInvalid),
            freeKeyGuideUrl: errJson.freeKeyGuideUrl || 'https://aistudio.google.com/apikey',
          });
          throw Object.assign(new Error(errJson.error || `Gemini unavailable (HTTP ${res.status})`), {
            skipChatFallback: true,
          });
        }
        if (errJson?.error) {
          throw new Error(errJson.error);
        }
      }
      throw new Error(`Stream unavailable (HTTP ${res.status})`);
    }

    if (!res.body || streamContentType.includes('text/html')) {
      throw new Error(`Stream unavailable (HTTP ${res.status})`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let currentEvent = 'chunk';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const rawJson = line.slice(5).trim();
          try {
            const parsed = JSON.parse(rawJson) as {
              text?: string;
              modelUsed?: string;
              fallbackUsed?: boolean;
              fallbackFrom?: string;
              sources?: GroundingSource[];
              error?: string;
              keyMissingOrInvalid?: boolean;
              billingRequired?: boolean;
              freeKeyGuideUrl?: string;
            };

            if (currentEvent === 'meta') {
              onMeta(parsed);
            } else if (currentEvent === 'chunk' && parsed.text) {
              receivedAnyChunk = true;
              onChunk(parsed.text);
            } else if (currentEvent === 'done') {
              onDone(parsed);
            } else if (currentEvent === 'error') {
              if (parsed.keyMissingOrInvalid || parsed.billingRequired) {
                onConfigIssue({
                  keyMissingOrInvalid: Boolean(parsed.keyMissingOrInvalid),
                  freeKeyGuideUrl: parsed.freeKeyGuideUrl || 'https://aistudio.google.com/apikey',
                });
              }
              throw Object.assign(new Error(parsed.error || 'Streaming error occurred.'), {
                skipChatFallback: Boolean(parsed.keyMissingOrInvalid || parsed.billingRequired),
              });
            }
          } catch (parseErr) {
            if (currentEvent === 'error' && parseErr instanceof Error) {
              throw parseErr;
            }
          }
        }
      }
    }

    return { kind: 'streamed' };
  } catch (streamErr) {
    if ((streamErr as { name?: string })?.name === 'AbortError') {
      throw streamErr;
    }
    if ((streamErr as { skipChatFallback?: boolean })?.skipChatFallback) {
      throw streamErr;
    }

    if (!receivedAnyChunk) {
      const fallbackRes = await safeApiFetch<{
        reply?: string;
        modelUsed?: string;
        fallbackUsed?: boolean;
        fallbackFrom?: string;
        sources?: GroundingSource[];
        error?: string;
      }>('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal,
      });

      if (fallbackRes.isStaticFallback) {
        const latestUserText =
          [...threadMessages].reverse().find((m) => m.role === 'user')?.text || '';
        return {
          kind: 'fallback',
          reply: buildLocalStudioChatReply({
            prompt: latestUserText,
            persona: prefs.persona,
            bpm: studioContext.bpm,
            beatSignature: studioContext.beatSignature,
            activeTab: studioContext.activeTab,
            activeTrackTitle: studioContext.activeTrackTitle,
          }),
          modelUsed: 'sounddeck-local-guide',
          fallbackNote: 'Offline / Static Assistant',
        };
      }

      if (!fallbackRes.ok || !fallbackRes.data) {
        if (fallbackRes.keyMissingOrInvalid || fallbackRes.billingRequired) {
          onConfigIssue({
            keyMissingOrInvalid: Boolean(fallbackRes.keyMissingOrInvalid),
            freeKeyGuideUrl: fallbackRes.freeKeyGuideUrl || 'https://aistudio.google.com/apikey',
          });
        }
        throw new Error(fallbackRes.error || 'Unable to reach Gemini assistant.');
      }

      const data = fallbackRes.data;
      return {
        kind: 'fallback',
        reply: data.reply || 'No response returned.',
        modelUsed: data.modelUsed,
        sources: data.sources || [],
        fallbackNote: data.fallbackUsed
          ? `Auto-switched from ${data.fallbackFrom} to ${data.modelUsed}`
          : undefined,
      };
    }

    throw streamErr;
  }
}
