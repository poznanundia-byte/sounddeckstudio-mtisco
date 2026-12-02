import { useEffect, useRef, useState } from 'react';
import { Volume2, Radio, Sparkles, Wifi } from 'lucide-react';
import { getAudioContext, getStudioMasterNode } from '../../audio/studioAudio';

export interface SoundboardPad {
  id: string;
  label: string;
  emoji: string;
  tag: string;
  colorClass: string;
}

export const GLOBAL_SOUNDBOARD_PADS: SoundboardPad[] = [
  { id: 'airhorn', label: 'Airhorn', emoji: '📣', tag: 'Hype', colorClass: 'border-amber-500/40 hover:bg-amber-500/15 text-amber-300' },
  { id: '808_drop', label: '808 Drop', emoji: '🔥', tag: 'Bass', colorClass: 'border-rose-500/40 hover:bg-rose-500/15 text-rose-300' },
  { id: 'rimshot', label: 'Rimshot', emoji: '🥁', tag: 'Sting', colorClass: 'border-cyan-500/40 hover:bg-cyan-500/15 text-cyan-300' },
  { id: 'vinyl_scratch', label: 'Scratch', emoji: '💿', tag: 'DJ Cue', colorClass: 'border-purple-500/40 hover:bg-purple-500/15 text-purple-300' },
  { id: 'crowd_cheer', label: 'Applause', emoji: '👏', tag: 'Crowd', colorClass: 'border-emerald-500/40 hover:bg-emerald-500/15 text-emerald-300' },
  { id: 'dub_siren', label: 'Dub Siren', emoji: '🚨', tag: 'Alert', colorClass: 'border-orange-500/40 hover:bg-orange-500/15 text-orange-300' },
  { id: 'trap_riser', label: 'Riser FX', emoji: '⚡', tag: 'Drop Cue', colorClass: 'border-sky-500/40 hover:bg-sky-500/15 text-sky-300' },
  { id: 'cowbell', label: 'Cowbell', emoji: '🔔', tag: 'Groove', colorClass: 'border-yellow-500/40 hover:bg-yellow-500/15 text-yellow-300' },
  { id: 'chord_yeah', label: 'Chord Hit', emoji: '🎹', tag: 'Accent', colorClass: 'border-indigo-500/40 hover:bg-indigo-500/15 text-indigo-300' },
  { id: 'chime', label: 'Sparkle', emoji: '✨', tag: 'Outro', colorClass: 'border-teal-500/40 hover:bg-teal-500/15 text-teal-300' },
];

export async function playSynthesizedSoundboardSfx(sfxId: string): Promise<void> {
  try {
    const ctx = getAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const master = getStudioMasterNode(ctx);
    const now = ctx.currentTime;

    if (sfxId === 'airhorn') {
      [440, 554.37, 659.25].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.03, now + 0.12);
        osc.frequency.setValueAtTime(freq, now + 0.35);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.14 / (idx + 1), now + 0.03);
        gain.gain.setValueAtTime(0.12 / (idx + 1), now + 0.38);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
        osc.connect(gain).connect(master);
        osc.start(now);
        osc.stop(now + 0.58);
      });
      return;
    }

    if (sfxId === '808_drop') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.25);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.9);
      gain.gain.setValueAtTime(0.55, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      osc.connect(gain).connect(master);
      osc.start(now);
      osc.stop(now + 1.0);
      return;
    }

    if (sfxId === 'rimshot') {
      // Snare hit 1, snare hit 2, hi-hat/cymbal crash
      [0, 0.16].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(220, now + offset);
        osc.frequency.exponentialRampToValueAtTime(110, now + offset + 0.09);
        gain.gain.setValueAtTime(0.32, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.12);
        osc.connect(gain).connect(master);
        osc.start(now + offset);
        osc.stop(now + offset + 0.13);
      });
      const bufSize = Math.floor(ctx.sampleRate * 0.35);
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.3));
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3500;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.25, now + 0.3);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      noise.connect(hp).connect(ng).connect(master);
      noise.start(now + 0.3);
      return;
    }

    if (sfxId === 'vinyl_scratch') {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.linearRampToValueAtTime(520, now + 0.08);
      osc.frequency.linearRampToValueAtTime(130, now + 0.18);
      osc.frequency.linearRampToValueAtTime(480, now + 0.28);
      osc.frequency.linearRampToValueAtTime(95, now + 0.4);
      filter.type = 'bandpass';
      filter.frequency.value = 1400;
      filter.Q.value = 3;
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(filter).connect(gain).connect(master);
      osc.start(now);
      osc.stop(now + 0.44);
      return;
    }

    if (sfxId === 'crowd_cheer') {
      const bufSize = Math.floor(ctx.sampleRate * 1.1);
      const noiseBuf = ctx.createBuffer(2, bufSize, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = noiseBuf.getChannelData(ch);
        for (let i = 0; i < bufSize; i++) {
          const env = Math.sin((i / bufSize) * Math.PI);
          d[i] = (Math.random() * 2 - 1) * env * 0.45;
        }
      }
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800;
      bp.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.01, now + 1.05);
      src.connect(bp).connect(g).connect(master);
      src.start(now);
      return;
    }

    if (sfxId === 'dub_siren') {
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(780, now);
      lfo.frequency.value = 6;
      lfoGain.gain.value = 260;
      lfo.connect(lfoGain).connect(osc.frequency);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
      osc.connect(gain).connect(master);
      lfo.start(now);
      osc.start(now);
      lfo.stop(now + 0.82);
      osc.stop(now + 0.82);
      return;
    }

    if (sfxId === 'trap_riser') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(1650, now + 0.72);
      gain.gain.setValueAtTime(0.02, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.65);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
      osc.connect(gain).connect(master);
      osc.start(now);
      osc.stop(now + 0.8);
      return;
    }

    if (sfxId === 'cowbell') {
      [540, 800].forEach((freq) => {
        const osc = ctx.createOscillator();
        const bp = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = freq;
        bp.type = 'bandpass';
        bp.frequency.value = 720;
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(bp).connect(gain).connect(master);
        osc.start(now);
        osc.stop(now + 0.25);
      });
      return;
    }

    if (sfxId === 'chord_yeah') {
      [261.63, 329.63, 392.0, 493.88].forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.connect(gain).connect(master);
        osc.start(now);
        osc.stop(now + 0.48);
      });
      return;
    }

    // Sparkle chime
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
      const t = now + idx * 0.06;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.15, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain).connect(master);
      osc.start(t);
      osc.stop(t + 0.48);
    });
  } catch {
    // ignore Web Audio autoplay restrictions
  }
}

export interface SoundboardCueEvent {
  id: string;
  sfxId: string;
  sfxLabel: string;
  sfxEmoji: string;
  senderName: string;
  ts: number;
}

interface SoundDeckGlobalSoundboardProps {
  spaceId: string;
  currentUserName: string;
  disabled?: boolean;
}

export function SoundDeckGlobalSoundboard({
  spaceId,
  currentUserName,
  disabled = false,
}: SoundDeckGlobalSoundboardProps) {
  const [wsOnline, setWsOnline] = useState(false);
  const [muted, setMuted] = useState(false);
  const [activePadId, setActivePadId] = useState<string | null>(null);
  const [recentCue, setRecentCue] = useState<SoundboardCueEvent | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    let closed = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/live`;

    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (closed) return;
        setWsOnline(true);
        ws.send(JSON.stringify({ type: 'space-join', spaceId }));
      };

      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(String(evt.data || '{}')) as {
            event?: string;
            spaceId?: string;
            sfxId?: string;
            sfxLabel?: string;
            sfxEmoji?: string;
            senderName?: string;
            ts?: number;
          };
          if (data.event === 'space-sfx' && data.spaceId === spaceId && data.sfxId) {
            if (!mutedRef.current) {
              void playSynthesizedSoundboardSfx(data.sfxId);
            }
            setActivePadId(data.sfxId);
            setRecentCue({
              id: `${data.ts || Date.now()}_${data.sfxId}`,
              sfxId: data.sfxId,
              sfxLabel: data.sfxLabel || data.sfxId,
              sfxEmoji: data.sfxEmoji || '🔊',
              senderName: data.senderName || 'Collaborator',
              ts: data.ts || Date.now(),
            });
            window.setTimeout(() => setActivePadId((prev) => (prev === data.sfxId ? null : prev)), 450);
          }
        } catch {
          // ignore malformed ws payload
        }
      };

      ws.onclose = () => {
        if (!closed) setWsOnline(false);
      };
      ws.onerror = () => {
        if (!closed) setWsOnline(false);
      };
    } catch {
      setWsOnline(false);
    }

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const bc = new BroadcastChannel(`sounddeck_space_sfx_${spaceId}`);
        bcRef.current = bc;
        bc.onmessage = (evt) => {
          const d = evt.data as SoundboardCueEvent;
          if (d?.sfxId) {
            if (!mutedRef.current) void playSynthesizedSoundboardSfx(d.sfxId);
            setRecentCue(d);
          }
        };
      } catch {
        // ignore
      }
    }

    return () => {
      closed = true;
      try {
        wsRef.current?.close();
      } catch {}
      try {
        bcRef.current?.close();
      } catch {}
    };
  }, [spaceId]);

  const handleTriggerPad = (pad: SoundboardPad) => {
    if (disabled) return;
    if (!muted) {
      void playSynthesizedSoundboardSfx(pad.id);
    }
    setActivePadId(pad.id);
    window.setTimeout(() => setActivePadId((prev) => (prev === pad.id ? null : prev)), 450);

    const cue: SoundboardCueEvent = {
      id: `${Date.now()}_${pad.id}`,
      sfxId: pad.id,
      sfxLabel: pad.label,
      sfxEmoji: pad.emoji,
      senderName: currentUserName,
      ts: Date.now(),
    };
    setRecentCue(cue);

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'space-sfx',
          spaceId,
          sfxId: pad.id,
          sfxLabel: pad.label,
          sfxEmoji: pad.emoji,
          senderName: currentUserName,
        })
      );
    }
    bcRef.current?.postMessage(cue);
  };

  return (
    <div className="rounded-xl border border-[#232833] bg-[#141820] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-center text-amber-400">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-white flex items-center gap-2">
              <span>Global Soundboard</span>
              <span
                className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border ${
                  wsOnline
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                <Wifi className="w-2.5 h-2.5" />
                {wsOnline ? 'Shared Room Sync' : 'Local Audio'}
              </span>
            </div>
            <p className="text-[11px] text-neutral-400">
              Trigger shared sound cues &amp; transitions heard live by collaborators in this Space
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMuted((prev) => !prev)}
          className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
            muted
              ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
              : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:text-white'
          }`}
        >
          <Volume2 className="w-3.5 h-3.5" />
          <span>{muted ? 'SFX Muted' : 'SFX Active'}</span>
        </button>
      </div>

      {recentCue && (
        <div className="px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-center justify-between gap-2 animate-fade-in">
          <span className="flex items-center gap-1.5 truncate">
            <Radio className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              <strong>{recentCue.senderName}</strong> triggered {recentCue.sfxEmoji}{' '}
              <strong>{recentCue.sfxLabel}</strong>
            </span>
          </span>
          <span className="text-[10px] text-amber-400/80 font-mono shrink-0">LIVE CUE</span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {GLOBAL_SOUNDBOARD_PADS.map((pad) => {
          const isFiring = activePadId === pad.id;
          return (
            <button
              key={pad.id}
              type="button"
              disabled={disabled}
              onClick={() => handleTriggerPad(pad)}
              className={`min-h-[48px] px-2.5 py-2 rounded-xl border bg-[#0B0D10] text-left transition-all active:scale-95 ${
                pad.colorClass
              } ${isFiring ? 'ring-2 ring-amber-400 scale-[1.03]' : ''}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-base leading-none">{pad.emoji}</span>
                <span className="text-[9px] uppercase font-mono opacity-75">{pad.tag}</span>
              </div>
              <div className="text-xs font-semibold text-white mt-1 truncate">{pad.label}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
