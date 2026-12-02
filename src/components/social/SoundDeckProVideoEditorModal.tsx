import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Scissors,
  Sparkles,
  Type,
  Sliders,
  X,
  Upload,
  Check,
  Volume2,
  VolumeX,
  Layers,
  Plus,
  Play,
  Pause,
  Clock,
  Trash2,
  Wand2,
  RotateCw,
  FlipHorizontal,
  Sticker,
  LayoutTemplate,
  Music2,
  SplitSquareHorizontal,
  Repeat,
  Snowflake,
  Zap,
  RotateCcw,
  Star,
} from 'lucide-react';
import { getAudioContext, getStudioMasterNode, renderGrooveBuffer } from '../../audio/studioAudio';
import { SoundDeckEmojiPicker } from './SoundDeckEmojiPicker';

export type CapCutAspectRatio = '9:16' | '1:1' | '16:9' | '4:5';
export type CapCutFilterId =
  | 'original'
  | 'noir'
  | 'golden'
  | 'vhs'
  | 'cyber'
  | 'vinyl'
  | 'crisp'
  | 'teal_orange';
export type CapCutTextStyle = 'bold_display' | 'clean_sans' | 'mono_timecode' | 'neon_glow';
export type CapCutTextPosition = 'top' | 'center' | 'bottom';
export type VideoTransitionId =
  | 'none'
  | 'cross_dissolve'
  | 'glitch_wipe'
  | 'zoom_in'
  | 'slide_left'
  | 'whip_pan'
  | 'fade_black';

export type CapCutEffectId =
  | 'none'
  | 'glitch_rgb'
  | 'vhs_scanlines'
  | 'neon_edge'
  | 'dream_glow'
  | 'beat_zoom';

export type CapCutSpeedCurve = 'normal' | 'montage' | 'hero' | 'bullet' | 'jump_cut';

export interface SubtitleCue {
  id: string;
  startTimeSec: number;
  endTimeSec: number;
  text: string;
}

export interface StickerOverlayItem {
  id: string;
  content: string;
  xPct: number;
  yPct: number;
  scale?: number;
}

export interface CapCutEditMetadata {
  aspectRatio: CapCutAspectRatio;
  filterId: CapCutFilterId;
  overlayText?: string;
  textStyle: CapCutTextStyle;
  textColor: string;
  textPosition: CapCutTextPosition;
  textBackdrop: boolean;
  playbackSpeed: number;
  trimStartPct: number;
  trimEndPct: number;
  muted: boolean;
  transition: VideoTransitionId;
  subtitles: SubtitleCue[];
  colorBrightness: number; // Lightness 50 to 150
  colorContrast: number; // Contrast 50 to 180
  colorSaturation: number; // Saturation 0 to 200
  audioBgmVolume: number; // 0 to 100
  // Pro Grade & Extended CapCut Studio Controls
  hueRotate?: number; // -180 to 180
  vibrance?: number; // 0 to 200
  filmGrain?: number; // 0 to 100
  warmth?: number; // -50 to 50
  vignette?: number; // 0 to 100
  grayscale?: number; // 0 to 100
  sepia?: number; // 0 to 100
  cinematicPresetId?: string;
  brightness?: number; // Alias convenience
  contrast?: number;
  saturation?: number;
  effectId?: CapCutEffectId;
  speedCurve?: CapCutSpeedCurve;
  reversed?: boolean;
  frozen?: boolean;
  rotationDeg?: number; // 0, 90, 180, 270
  flipHorizontal?: boolean;
  canvasBlurFill?: boolean;
  bgmPreset?: string;
  audioFadeIn?: boolean;
  audioFadeOut?: boolean;
  sfxMarkers?: string[];
  smartTemplateId?: string;
  stickers?: StickerOverlayItem[];
}

export const CAPCUT_FILTER_CSS: Record<CapCutFilterId, { label: string; css: string }> = {
  original: { label: 'Original', css: 'none' },
  noir: { label: 'Noir Cinema', css: 'grayscale(100%) contrast(125%) brightness(92%)' },
  golden: { label: 'Golden Hour', css: 'sepia(35%) saturate(135%) brightness(106%) contrast(105%)' },
  vhs: { label: 'VHS Analog', css: 'contrast(115%) saturate(125%) hue-rotate(-8deg) brightness(96%)' },
  cyber: { label: 'Cyber Neon', css: 'contrast(120%) saturate(160%) hue-rotate(15deg)' },
  vinyl: { label: 'Warm Vinyl', css: 'sepia(22%) contrast(112%) brightness(98%)' },
  crisp: { label: 'Studio Crisp', css: 'contrast(118%) saturate(112%) brightness(104%)' },
  teal_orange: { label: 'Teal & Orange', css: 'contrast(125%) saturate(140%) hue-rotate(20deg) sepia(15%)' },
};

export type CinematicPresetCategory =
  | 'All'
  | 'Starred'
  | 'Blockbuster'
  | 'Vintage Film'
  | 'Monochrome'
  | 'Atmospheric'
  | 'Indie';

export interface CinematicPresetDef {
  id: string;
  name: string;
  category: 'Blockbuster' | 'Vintage Film' | 'Monochrome' | 'Atmospheric' | 'Indie';
  badge: string;
  description: string;
  previewGradient: string;
  grayscale: number; // 0 to 100
  sepia: number; // 0 to 100
  contrast: number; // 50 to 180
  brightness: number; // 50 to 150
  hueRotate: number; // -180 to 180
  saturation: number; // 0 to 200 (HSL Saturation)
  vibrance: number; // 0 to 200
  filmGrain: number; // 0 to 100
  warmth: number; // 0 to 50
  vignette: number; // 0 to 100
}

export const CINEMATIC_PRESETS_LIBRARY: CinematicPresetDef[] = [
  {
    id: 'cyber_teal_amber',
    name: 'Teal & Orange',
    category: 'Blockbuster',
    badge: 'Hollywood',
    description: 'High dynamic contrast with cold teal shadows and saturated amber skin tones.',
    previewGradient: 'from-cyan-600 via-slate-900 to-amber-500',
    grayscale: 0,
    sepia: 18,
    contrast: 135,
    brightness: 104,
    hueRotate: 18,
    saturation: 135,
    vibrance: 130,
    filmGrain: 14,
    warmth: 16,
    vignette: 22,
  },
  {
    id: 'noir_1940',
    name: 'Film Noir 1940s',
    category: 'Monochrome',
    badge: '35mm B&W',
    description: 'Crisp dramatic silver monochrome with deep inky blacks and razor sharp highlights.',
    previewGradient: 'from-zinc-400 via-neutral-900 to-black',
    grayscale: 100,
    sepia: 0,
    contrast: 160,
    brightness: 94,
    hueRotate: 0,
    saturation: 0,
    vibrance: 0,
    filmGrain: 48,
    warmth: 0,
    vignette: 40,
  },
  {
    id: 'golden_hour',
    name: 'Golden Hour Safari',
    category: 'Vintage Film',
    badge: 'Warm Cine',
    description: 'Sun-drenched honey radiance with smooth golden halation and warm organic skin tones.',
    previewGradient: 'from-amber-400 via-orange-800 to-yellow-600',
    grayscale: 0,
    sepia: 40,
    contrast: 112,
    brightness: 108,
    hueRotate: -12,
    saturation: 130,
    vibrance: 140,
    filmGrain: 10,
    warmth: 35,
    vignette: 15,
  },
  {
    id: 'dunkirk_bleach',
    name: 'Bleach Bypass 70mm',
    category: 'Blockbuster',
    badge: '70mm IMAX',
    description: 'Bleached silver grain, cold ocean tones, and deep desaturated metallic shadows.',
    previewGradient: 'from-slate-500 via-slate-900 to-cyan-950',
    grayscale: 40,
    sepia: 12,
    contrast: 145,
    brightness: 96,
    hueRotate: -8,
    saturation: 68,
    vibrance: 75,
    filmGrain: 36,
    warmth: 8,
    vignette: 28,
  },
  {
    id: 'kodachrome_64',
    name: 'Kodachrome 64',
    category: 'Vintage Film',
    badge: 'Analog 1970',
    description: 'Rich retro celluloid magazine hues with saturated primary colors and analog warmth.',
    previewGradient: 'from-rose-600 via-amber-900 to-yellow-500',
    grayscale: 0,
    sepia: 22,
    contrast: 126,
    brightness: 102,
    hueRotate: 10,
    saturation: 132,
    vibrance: 138,
    filmGrain: 24,
    warmth: 20,
    vignette: 18,
  },
  {
    id: 'matrix_phosphor',
    name: 'Matrix Phosphor',
    category: 'Atmospheric',
    badge: 'Sci-Fi Acid',
    description: 'Terminal phosphor greens, dystopian sci-fi tint, and crushed shadow detail.',
    previewGradient: 'from-emerald-500 via-slate-950 to-green-900',
    grayscale: 10,
    sepia: 28,
    contrast: 140,
    brightness: 97,
    hueRotate: 65,
    saturation: 150,
    vibrance: 125,
    filmGrain: 20,
    warmth: 0,
    vignette: 32,
  },
  {
    id: 'tokyo_midnight',
    name: 'Tokyo Midnight',
    category: 'Atmospheric',
    badge: 'Neon Rain',
    description: 'Neon purple rain reflections, deep ultraviolet shadows, and hyper-stylized city night energy.',
    previewGradient: 'from-fuchsia-600 via-indigo-950 to-purple-800',
    grayscale: 0,
    sepia: 14,
    contrast: 138,
    brightness: 95,
    hueRotate: 32,
    saturation: 158,
    vibrance: 150,
    filmGrain: 22,
    warmth: 0,
    vignette: 30,
  },
  {
    id: 'pastel_wes',
    name: 'Pastel Symmetry',
    category: 'Indie',
    badge: 'Whimsical',
    description: 'Low-contrast creamy highlights, symmetrical pastel warmth, and storybook charm.',
    previewGradient: 'from-rose-300 via-amber-900/40 to-teal-700/60',
    grayscale: 0,
    sepia: 16,
    contrast: 96,
    brightness: 112,
    hueRotate: -8,
    saturation: 120,
    vibrance: 112,
    filmGrain: 12,
    warmth: 18,
    vignette: 10,
  },
  {
    id: 'arctic_thriller',
    name: 'Nordic Thriller',
    category: 'Atmospheric',
    badge: 'Cold Glacial',
    description: 'Glacial cyan highlights, desaturated organic foliage, and Scandinavian thriller mood.',
    previewGradient: 'from-cyan-400 via-slate-900 to-blue-900',
    grayscale: 20,
    sepia: 8,
    contrast: 124,
    brightness: 106,
    hueRotate: -24,
    saturation: 90,
    vibrance: 92,
    filmGrain: 16,
    warmth: 0,
    vignette: 25,
  },
  {
    id: 'super_8mm',
    name: 'Super 8mm Vintage',
    category: 'Vintage Film',
    badge: '1965 Cine',
    description: 'Aged celluloid home-movie aesthetic with sepia fade, jittery warm highlights, and grain.',
    previewGradient: 'from-yellow-600 via-stone-900 to-amber-800',
    grayscale: 12,
    sepia: 52,
    contrast: 120,
    brightness: 104,
    hueRotate: -15,
    saturation: 108,
    vibrance: 118,
    filmGrain: 55,
    warmth: 42,
    vignette: 38,
  },
  {
    id: 'silver_gelatin',
    name: 'Silver Gelatin Fine Art',
    category: 'Monochrome',
    badge: 'Fine Art',
    description: 'Subtle warm silver-bromide paper tones, soft micro-contrast, and gallery print richness.',
    previewGradient: 'from-stone-300 via-neutral-900 to-zinc-950',
    grayscale: 92,
    sepia: 18,
    contrast: 118,
    brightness: 102,
    hueRotate: 0,
    saturation: 0,
    vibrance: 0,
    filmGrain: 30,
    warmth: 12,
    vignette: 20,
  },
  {
    id: 'studio_commercial',
    name: 'Studio Clean Polish',
    category: 'Indie',
    badge: 'Commercial',
    description: 'Pristine color calibration, lifted midtone clarity, and crisp commercial finish.',
    previewGradient: 'from-sky-500 via-slate-900 to-emerald-500',
    grayscale: 0,
    sepia: 0,
    contrast: 110,
    brightness: 103,
    hueRotate: 0,
    saturation: 112,
    vibrance: 116,
    filmGrain: 0,
    warmth: 0,
    vignette: 0,
  },
];

interface SmartTemplateDef {
  id: string;
  name: string;
  badge: string;
  clipsLabel: string;
  aspectRatio: CapCutAspectRatio;
  filterId: CapCutFilterId;
  transition: VideoTransitionId;
  effectId: CapCutEffectId;
  speedCurve: CapCutSpeedCurve;
  textStyle: CapCutTextStyle;
  textColor: string;
  overlayText: string;
  hueRotate: number;
  vibrance: number;
  colorContrast: number;
  colorSaturation: number;
  filmGrain: number;
  bgmPreset: string;
  previewGradient: string;
}

const SMART_TEMPLATES_LIBRARY: SmartTemplateDef[] = [
  {
    id: 'beat_sync_flash',
    name: 'Beat Sync Flash',
    badge: '120 BPM',
    clipsLabel: 'Syncs cuts & zoom to kick transients',
    aspectRatio: '9:16',
    filterId: 'crisp',
    transition: 'zoom_in',
    effectId: 'beat_zoom',
    speedCurve: 'montage',
    textStyle: 'bold_display',
    textColor: '#FBBF24',
    overlayText: '🔥 DROP CHECK · 120 BPM',
    hueRotate: 0,
    vibrance: 132,
    colorContrast: 118,
    colorSaturation: 122,
    filmGrain: 12,
    bgmPreset: 'Afrobeats Bounce (112 BPM)',
    previewGradient: 'from-amber-500/35 via-rose-500/25 to-slate-900',
  },
  {
    id: 'lyric_karaoke_pulse',
    name: 'Lyric Karaoke Pulse',
    badge: 'Vocals',
    clipsLabel: 'Auto-captions glow & crisp color pop',
    aspectRatio: '9:16',
    filterId: 'cyber',
    transition: 'cross_dissolve',
    effectId: 'neon_edge',
    speedCurve: 'normal',
    textStyle: 'neon_glow',
    textColor: '#22D3EE',
    overlayText: '🎤 LIVE IN THE BOOTH',
    hueRotate: 6,
    vibrance: 145,
    colorContrast: 124,
    colorSaturation: 135,
    filmGrain: 8,
    bgmPreset: 'Trap 808 Sub (140 BPM)',
    previewGradient: 'from-cyan-500/30 via-fuchsia-500/20 to-slate-900',
  },
  {
    id: 'vhs_throwback_dump',
    name: 'VHS Throwback Dump',
    badge: '90s Analog',
    clipsLabel: 'Scanlines, 35mm grain & warm halation',
    aspectRatio: '4:5',
    filterId: 'vhs',
    transition: 'glitch_wipe',
    effectId: 'vhs_scanlines',
    speedCurve: 'hero',
    textStyle: 'mono_timecode',
    textColor: '#FDE68A',
    overlayText: 'REC ● CAM-01 · STUDIO TAPE',
    hueRotate: -6,
    vibrance: 108,
    colorContrast: 115,
    colorSaturation: 112,
    filmGrain: 58,
    bgmPreset: 'Lo-Fi Dusty Tape (86 BPM)',
    previewGradient: 'from-amber-600/30 via-stone-700/35 to-black',
  },
  {
    id: 'velocity_edit_ramp',
    name: 'Velocity Speed Ramp',
    badge: 'Pro Motion',
    clipsLabel: 'Bullet-time curve + whip pan transitions',
    aspectRatio: '9:16',
    filterId: 'teal_orange',
    transition: 'whip_pan',
    effectId: 'glitch_rgb',
    speedCurve: 'bullet',
    textStyle: 'bold_display',
    textColor: '#FFFFFF',
    overlayText: '⚡ VELOCITY CUT',
    hueRotate: 12,
    vibrance: 140,
    colorContrast: 130,
    colorSaturation: 128,
    filmGrain: 20,
    bgmPreset: 'Amapiano Log Drum (114 BPM)',
    previewGradient: 'from-teal-500/30 via-amber-500/25 to-slate-950',
  },
  {
    id: 'documentary_cinema',
    name: 'Documentary Film Grade',
    badge: '16:9 Cinema',
    clipsLabel: 'Noir-inspired contrast, grain & clean type',
    aspectRatio: '16:9',
    filterId: 'noir',
    transition: 'fade_black',
    effectId: 'dream_glow',
    speedCurve: 'normal',
    textStyle: 'clean_sans',
    textColor: '#F8FAFC',
    overlayText: 'CHAPTER 01 — THE SESSION',
    hueRotate: 0,
    vibrance: 95,
    colorContrast: 136,
    colorSaturation: 85,
    filmGrain: 42,
    bgmPreset: 'Cinematic PadBed (96 BPM)',
    previewGradient: 'from-slate-500/30 via-zinc-700/30 to-black',
  },
  {
    id: 'podcast_hook_split',
    name: 'Creator Hook & Poll',
    badge: 'Social Split',
    clipsLabel: 'Clean slide cut + high-clarity skin tones',
    aspectRatio: '1:1',
    filterId: 'golden',
    transition: 'slide_left',
    effectId: 'none',
    speedCurve: 'jump_cut',
    textStyle: 'bold_display',
    textColor: '#FBBF24',
    overlayText: '🎧 WAIT FOR THE SECOND PART',
    hueRotate: 0,
    vibrance: 125,
    colorContrast: 112,
    colorSaturation: 115,
    filmGrain: 10,
    bgmPreset: 'Afrobeats Bounce (112 BPM)',
    previewGradient: 'from-emerald-500/25 via-amber-500/20 to-slate-950',
  },
];

const CAPCUT_STICKER_STAMPS = [
  '🔥 HOT DROP',
  '🎬 CAPCUT PRO',
  '🎧 STUDIO MIX',
  '💯 NO CAP',
  '⚡ 112 BPM',
  '🤬 SAVAGE',
  '👑 GOAT',
  '💀 DEAD',
  '🚀 TO THE MOON',
  '📍 LIVE STAGE',
];

const SFX_PRESETS = [
  { id: 'whoosh', label: 'Whoosh Transition', freqStart: 900, freqEnd: 180 },
  { id: 'drop', label: '808 Bass Hit', freqStart: 140, freqEnd: 42 },
  { id: 'shutter', label: 'Camera Shutter', freqStart: 2200, freqEnd: 600 },
  { id: 'rise', label: 'Riser Spark', freqStart: 240, freqEnd: 1450 },
];

const BGM_PRESETS = [
  'Afrobeats Bounce (112 BPM)',
  'Amapiano Log Drum (114 BPM)',
  'Trap 808 Sub (140 BPM)',
  'Lo-Fi Dusty Tape (86 BPM)',
  'Cinematic PadBed (96 BPM)',
];

const TEXT_FORMAT_TEMPLATES = [
  {
    id: 'release',
    label: '🎵 New Drop',
    title: 'NEW RELEASE OUT NOW',
    body: '🔥 Fresh from the SoundDeck booth — listen & tell me what you think in the comments!\n\n✅ Mixed at 112 BPM\n🎧 Headphones recommended',
  },
  {
    id: 'bts',
    label: '🎛️ Studio BTS',
    title: 'Behind The Mix Session',
    body: '✨ Quick breakdown of how we layered the drums, vocal harmonies, and sub pocket tonight.\n\nDrop a 🙌 if you want the stems!',
  },
  {
    id: 'collab',
    label: '🤝 Collab Call',
    title: 'Open Verse / Feature Challenge',
    body: '🎤 Looking for vocalists & producers to jump on this beat.\n\n1️⃣ Save the reel\n2️⃣ Record your verse\n3️⃣ Tag @SoundDeck',
  },
];

export function computeProGradeFilterCss(meta: {
  filterId?: CapCutFilterId;
  colorBrightness?: number;
  colorContrast?: number;
  colorSaturation?: number;
  hueRotate?: number;
  vibrance?: number;
  warmth?: number;
  grayscale?: number;
  sepia?: number;
}): string {
  const parts: string[] = [];
  if (meta.filterId && CAPCUT_FILTER_CSS[meta.filterId]?.css && CAPCUT_FILTER_CSS[meta.filterId].css !== 'none') {
    parts.push(CAPCUT_FILTER_CSS[meta.filterId].css);
  }
  const brightness = meta.colorBrightness ?? 100;
  if (brightness !== 100) parts.push(`brightness(${brightness}%)`);
  const contrast = meta.colorContrast ?? 100;
  if (contrast !== 100) parts.push(`contrast(${contrast}%)`);
  const sat = meta.colorSaturation ?? 100;
  const effectiveSat = Math.round((sat * (meta.vibrance ?? 100)) / 100);
  if (effectiveSat !== 100) parts.push(`saturate(${Math.min(280, effectiveSat)}%)`);
  if ((meta.hueRotate ?? 0) !== 0) parts.push(`hue-rotate(${meta.hueRotate}deg)`);
  if ((meta.grayscale ?? 0) > 0) parts.push(`grayscale(${Math.min(100, meta.grayscale!)}%)`);
  const effectiveSepia = Math.max(meta.sepia ?? 0, meta.warmth ?? 0);
  if (effectiveSepia > 0) parts.push(`sepia(${Math.min(100, effectiveSepia)}%)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

interface SoundDeckProVideoEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMediaType?: 'none' | 'image' | 'video' | 'audio';
  initialMediaUrl?: string;
  initialTitle?: string;
  initialBody?: string;
  onApplyEdit: (result: {
    title: string;
    body: string;
    mediaType: 'none' | 'image' | 'video' | 'audio';
    mediaUrl?: string;
    postFormatSuggestion: 'reel' | 'video' | 'photo' | 'post';
    editMetaJson: string;
  }) => void;
}

type EditorToolTab =
  | 'templates'
  | 'prograde'
  | 'edit'
  | 'effects'
  | 'text_stickers'
  | 'audio_captions';

export function SoundDeckProVideoEditorModal({
  isOpen,
  onClose,
  initialMediaType = 'none',
  initialMediaUrl = '',
  initialTitle = '',
  initialBody = '',
  onApplyEdit,
}: SoundDeckProVideoEditorModalProps) {
  const [mediaType, setMediaType] = useState<'none' | 'image' | 'video' | 'audio'>(initialMediaType);
  const [mediaUrl, setMediaUrl] = useState(initialMediaUrl);
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);

  // Core Frame & Transform State
  const [aspectRatio, setAspectRatio] = useState<CapCutAspectRatio>('9:16');
  const [filterId, setFilterId] = useState<CapCutFilterId>('original');
  const [effectId, setEffectId] = useState<CapCutEffectId>('none');
  const [transition, setTransition] = useState<VideoTransitionId>('cross_dissolve');
  const [rotationDeg, setRotationDeg] = useState(0);
  const [flipHorizontal, setFlipHorizontal] = useState(false);
  const [canvasBlurFill, setCanvasBlurFill] = useState(true);

  // Kinetic Text & Sticker Layers
  const [overlayText, setOverlayText] = useState('');
  const [textStyle, setTextStyle] = useState<CapCutTextStyle>('bold_display');
  const [textColor, setTextColor] = useState('#FFFFFF');
  const [textPosition, setTextPosition] = useState<CapCutTextPosition>('bottom');
  const [textBackdrop, setTextBackdrop] = useState(true);
  const [stickers, setStickers] = useState<StickerOverlayItem[]>([]);

  // Speed, Trim, Split, Reverse, Freeze
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [speedCurve, setSpeedCurve] = useState<CapCutSpeedCurve>('normal');
  const [trimStartPct, setTrimStartPct] = useState(0);
  const [trimEndPct, setTrimEndPct] = useState(100);
  const [clipSplits, setClipSplits] = useState<number[]>([35, 72]);
  const [reversed, setReversed] = useState(false);
  const [frozen, setFrozen] = useState(false);

  // Pro Grade Menu Sliders (HSL + Vibrance + Contrast + Film Grain + Warmth + Vignette + Grayscale + Sepia)
  const [hueRotate, setHueRotate] = useState(0);
  const [colorSaturation, setColorSaturation] = useState(100);
  const [colorBrightness, setColorBrightness] = useState(100); // Lightness
  const [vibrance, setVibrance] = useState(100);
  const [colorContrast, setColorContrast] = useState(100);
  const [filmGrain, setFilmGrain] = useState(0);
  const [warmth, setWarmth] = useState(0);
  const [vignette, setVignette] = useState(0);
  const [grayscale, setGrayscale] = useState(0);
  const [sepia, setSepia] = useState(0);
  const [cinematicPresetId, setCinematicPresetId] = useState<string>('');
  const [presetCategoryFilter, setPresetCategoryFilter] = useState<CinematicPresetCategory>('All');
  const [hoveredCinematicPreset, setHoveredCinematicPreset] = useState<CinematicPresetDef | null>(null);
  const [favoritePresetIds, setFavoritePresetIds] = useState<string[]>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem('sounddeck_favorite_cinematic_presets');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
        }
      }
    } catch {
      // ignore storage errors
    }
    return ['cyber_teal_amber', 'noir_1940', 'golden_hour'];
  });

  // Audio, BGM, SFX & Auto-Captions
  const [muted, setMuted] = useState(false);
  const [audioBgmVolume, setAudioBgmVolume] = useState(80);
  const [bgmPreset, setBgmPreset] = useState(BGM_PRESETS[0]);
  const [audioFadeIn, setAudioFadeIn] = useState(true);
  const [audioFadeOut, setAudioFadeOut] = useState(true);
  const [sfxMarkers, setSfxMarkers] = useState<string[]>([]);
  const [playingBgmPreview, setPlayingBgmPreview] = useState(false);

  // Smart Template selection
  const [smartTemplateId, setSmartTemplateId] = useState<string>('');

  // Subtitles & Multi-Layer Timeline
  const [subtitles, setSubtitles] = useState<SubtitleCue[]>([
    { id: 'sub_1', startTimeSec: 0, endTimeSec: 3, text: '✨ Produced with SoundDeck CapCut Studio' },
    { id: 'sub_2', startTimeSec: 3, endTimeSec: 7, text: '🎧 Turn up the volume & follow for more!' },
  ]);
  const [activeLayerTrack, setActiveLayerTrack] = useState<
    'video' | 'audio' | 'subtitles' | 'effects'
  >('video');
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);

  const [activeToolTab, setActiveToolTab] = useState<EditorToolTab>('templates');
  const [exporting, setExporting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const bgmSourceRef = useRef<AudioBufferSourceNode | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (initialMediaUrl) setMediaUrl(initialMediaUrl);
    if (initialMediaType) setMediaType(initialMediaType);
    if (initialTitle) setTitle(initialTitle);
    if (initialBody) setBody(initialBody);
  }, [isOpen, initialMediaUrl, initialMediaType, initialTitle, initialBody]);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(
          'sounddeck_favorite_cinematic_presets',
          JSON.stringify(favoritePresetIds)
        );
      }
    } catch {
      // ignore storage errors
    }
  }, [favoritePresetIds]);

  useEffect(() => {
    return () => {
      try {
        bgmSourceRef.current?.stop();
      } catch {
        // ignore stop errors
      }
    };
  }, []);

  const computedCssFilter = useMemo(
    () =>
      computeProGradeFilterCss({
        filterId,
        colorBrightness,
        colorContrast,
        colorSaturation,
        hueRotate,
        vibrance,
        warmth,
        grayscale,
        sepia,
      }),
    [filterId, colorBrightness, colorContrast, colorSaturation, hueRotate, vibrance, warmth, grayscale, sepia]
  );

  // Live hover preview overrides main canvas preview until mouse leaves
  const effectivePreviewFilter = useMemo(() => {
    if (!hoveredCinematicPreset) return computedCssFilter;
    return computeProGradeFilterCss({
      filterId: 'original',
      colorBrightness: hoveredCinematicPreset.brightness,
      colorContrast: hoveredCinematicPreset.contrast,
      colorSaturation: hoveredCinematicPreset.saturation,
      hueRotate: hoveredCinematicPreset.hueRotate,
      vibrance: hoveredCinematicPreset.vibrance,
      warmth: hoveredCinematicPreset.warmth,
      grayscale: hoveredCinematicPreset.grayscale,
      sepia: hoveredCinematicPreset.sepia,
    });
  }, [hoveredCinematicPreset, computedCssFilter]);

  const effectivePreviewFilmGrain = hoveredCinematicPreset
    ? hoveredCinematicPreset.filmGrain
    : filmGrain;

  const effectivePreviewVignette = hoveredCinematicPreset
    ? hoveredCinematicPreset.vignette
    : vignette;

  const activeCinematicPreset = useMemo(
    () => CINEMATIC_PRESETS_LIBRARY.find((p) => p.id === cinematicPresetId) || null,
    [cinematicPresetId]
  );

  const toggleFavoritePreset = (presetId: string) => {
    setFavoritePresetIds((prev) =>
      prev.includes(presetId) ? prev.filter((id) => id !== presetId) : [...prev, presetId]
    );
  };

  const applyCinematicPreset = (preset: CinematicPresetDef) => {
    setCinematicPresetId(preset.id);
    setGrayscale(preset.grayscale);
    setSepia(preset.sepia);
    setColorContrast(preset.contrast);
    setColorBrightness(preset.brightness);
    setHueRotate(preset.hueRotate);
    setColorSaturation(preset.saturation);
    setVibrance(preset.vibrance);
    setFilmGrain(preset.filmGrain);
    setWarmth(preset.warmth);
    setVignette(preset.vignette);
    setFilterId('original');
    setHoveredCinematicPreset(null);
  };

  if (!isOpen) return null;

  const stopBgmAudio = () => {
    try {
      bgmSourceRef.current?.stop();
    } catch {
      // ignore
    }
    bgmSourceRef.current = null;
    setPlayingBgmPreview(false);
  };

  const handleToggleBgmPreview = async () => {
    if (playingBgmPreview) {
      stopBgmAudio();
      return;
    }
    try {
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') await ctx.resume();
      const bpmMatch = bgmPreset.match(/(\d+)\s*BPM/i);
      const bpm = bpmMatch ? Number(bpmMatch[1]) : 112;
      const style = bgmPreset.toLowerCase().includes('trap')
        ? 'trap'
        : bgmPreset.toLowerCase().includes('lofi')
        ? 'lofi'
        : 'afro';
      const buf = await renderGrooveBuffer(style, bpm, 4);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(getStudioMasterNode(ctx));
      src.onended = () => {
        if (bgmSourceRef.current === src) {
          bgmSourceRef.current = null;
          setPlayingBgmPreview(false);
        }
      };
      bgmSourceRef.current = src;
      src.start();
      setPlayingBgmPreview(true);
    } catch {
      setPlayingBgmPreview(false);
    }
  };

  const playSfxTone = async (preset: (typeof SFX_PRESETS)[number]) => {
    setSfxMarkers((prev) => [...prev.slice(-4), preset.label]);
    try {
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') await ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = preset.id === 'drop' ? 'sine' : 'triangle';
      const now = ctx.currentTime;
      osc.frequency.setValueAtTime(preset.freqStart, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, preset.freqEnd), now + 0.25);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(getStudioMasterNode(ctx));
      osc.start(now);
      osc.stop(now + 0.3);
    } catch {
      // ignore WebAudio blocked
    }
  };

  const handleUploadMedia = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type.startsWith('video/')) {
      setMediaType('video');
      setMediaUrl(URL.createObjectURL(file));
    } else if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => {
        setMediaType('image');
        setMediaUrl(String(reader.result || ''));
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const applySmartTemplate = (tmpl: SmartTemplateDef) => {
    setSmartTemplateId(tmpl.id);
    setAspectRatio(tmpl.aspectRatio);
    setFilterId(tmpl.filterId);
    setTransition(tmpl.transition);
    setEffectId(tmpl.effectId);
    setSpeedCurve(tmpl.speedCurve);
    setTextStyle(tmpl.textStyle);
    setTextColor(tmpl.textColor);
    setOverlayText(tmpl.overlayText);
    setHueRotate(tmpl.hueRotate);
    setVibrance(tmpl.vibrance);
    setColorContrast(tmpl.colorContrast);
    setColorSaturation(tmpl.colorSaturation);
    setFilmGrain(tmpl.filmGrain);
    setBgmPreset(tmpl.bgmPreset);
    if (!title.trim()) setTitle(`${tmpl.name} — SoundDeck Drop`);
  };

  const resetProGrade = () => {
    setCinematicPresetId('');
    setHueRotate(0);
    setColorSaturation(100);
    setColorBrightness(100);
    setVibrance(100);
    setColorContrast(100);
    setFilmGrain(0);
    setWarmth(0);
    setVignette(0);
    setGrayscale(0);
    setSepia(0);
    setFilterId('original');
    setEffectId('none');
  };

  const addStickerOverlay = (content: string) => {
    const idx = stickers.length;
    setStickers((prev) => [
      ...prev.slice(-7),
      {
        id: `stk_${Date.now()}_${idx}`,
        content,
        xPct: 20 + ((idx * 17) % 60),
        yPct: 18 + ((idx * 19) % 55),
        scale: 1,
      },
    ]);
  };

  const handleFreezeFrame = () => {
    setFrozen((f) => !f);
    if (videoPreviewRef.current && !frozen) {
      videoPreviewRef.current.pause();
      setIsPlayingPreview(false);
    }
  };

  const generateAiSubtitles = () => {
    const autoCues: SubtitleCue[] = [
      { id: `sub_${Date.now()}_1`, startTimeSec: 0, endTimeSec: 2.5, text: '🎙️ Auto-Captions Locked:' },
      { id: `sub_${Date.now()}_2`, startTimeSec: 2.5, endTimeSec: 5.5, text: `🚀 Synced to ${bgmPreset}` },
      { id: `sub_${Date.now()}_3`, startTimeSec: 5.5, endTimeSec: 9, text: '🎧 Save, Remix & Follow!' },
    ];
    setSubtitles(autoCues);
  };

  const renderBakedPhotoDataUrl = async (srcUrl: string): Promise<string> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const maxDim = 1080;
          const rotated = rotationDeg % 180 !== 0;
          const srcW = rotated ? img.height : img.width;
          const srcH = rotated ? img.width : img.height;
          const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(srcW * scale));
          canvas.height = Math.max(1, Math.round(srcH * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(srcUrl);
            return;
          }
          ctx.save();
          ctx.filter = computedCssFilter;
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate((rotationDeg * Math.PI) / 180);
          ctx.scale(flipHorizontal ? -1 : 1, 1);
          const drawW = (rotated ? canvas.height : canvas.width);
          const drawH = (rotated ? canvas.width : canvas.height);
          ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
          ctx.restore();

          if (vignette > 0) {
            const grad = ctx.createRadialGradient(
              canvas.width / 2,
              canvas.height / 2,
              canvas.width * 0.25,
              canvas.width / 2,
              canvas.height / 2,
              canvas.width * 0.72
            );
            grad.addColorStop(0, 'rgba(0,0,0,0)');
            grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, vignette / 100)})`);
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }

          if (filmGrain > 0) {
            const grainAlpha = Math.min(0.24, (filmGrain / 100) * 0.24);
            for (let i = 0; i < Math.round((canvas.width * canvas.height) / 180); i++) {
              const gx = Math.random() * canvas.width;
              const gy = Math.random() * canvas.height;
              ctx.fillStyle =
                Math.random() > 0.5
                  ? `rgba(255,255,255,${grainAlpha})`
                  : `rgba(0,0,0,${grainAlpha})`;
              ctx.fillRect(gx, gy, 1.5, 1.5);
            }
          }

          if (overlayText.trim()) {
            ctx.font = 'bold 28px Outfit, sans-serif';
            ctx.textAlign = 'center';
            const y =
              textPosition === 'top'
                ? 56
                : textPosition === 'center'
                ? canvas.height / 2
                : canvas.height - 42;
            if (textBackdrop) {
              const metrics = ctx.measureText(overlayText);
              ctx.fillStyle = 'rgba(0,0,0,0.72)';
              ctx.fillRect(
                canvas.width / 2 - metrics.width / 2 - 18,
                y - 30,
                metrics.width + 36,
                42
              );
            }
            ctx.fillStyle = textColor || '#FFFFFF';
            ctx.fillText(overlayText, canvas.width / 2, y);
          }

          const baked = canvas.toDataURL('image/jpeg', 0.86);
          resolve(baked.length <= 440000 ? baked : srcUrl);
        } catch {
          resolve(srcUrl);
        }
      };
      img.onerror = () => resolve(srcUrl);
      img.src = srcUrl;
    });
  };

  const handleExport = async () => {
    setExporting(true);
    stopBgmAudio();

    let finalMediaUrl = mediaUrl;
    if (mediaType === 'image' && mediaUrl) {
      finalMediaUrl = await renderBakedPhotoDataUrl(mediaUrl);
    }

    const editMeta: CapCutEditMetadata = {
      aspectRatio,
      filterId,
      overlayText,
      textStyle,
      textColor,
      textPosition,
      textBackdrop,
      playbackSpeed,
      trimStartPct,
      trimEndPct,
      muted,
      transition,
      subtitles,
      colorBrightness,
      colorContrast,
      colorSaturation,
      audioBgmVolume,
      hueRotate,
      vibrance,
      filmGrain,
      warmth,
      vignette,
      grayscale,
      sepia,
      cinematicPresetId: cinematicPresetId || undefined,
      brightness: colorBrightness,
      contrast: colorContrast,
      saturation: colorSaturation,
      effectId,
      speedCurve,
      reversed,
      frozen,
      rotationDeg,
      flipHorizontal,
      canvasBlurFill,
      bgmPreset,
      audioFadeIn,
      audioFadeOut,
      sfxMarkers,
      smartTemplateId: smartTemplateId || undefined,
      stickers,
    };

    onApplyEdit({
      title: title || (mediaType === 'image' ? 'Pro Grade Photo Edit' : 'CapCut Studio Reel'),
      body:
        body ||
        `Edited with SoundDeck CapCut Studio${smartTemplateId ? ' Smart Template' : ''} & Pro Color Grade ✨🎬`,
      mediaType,
      mediaUrl: finalMediaUrl,
      postFormatSuggestion:
        mediaType === 'image' ? 'photo' : mediaType === 'video' ? 'reel' : 'post',
      editMetaJson: JSON.stringify(editMeta),
    });

    setExporting(false);
    onClose();
  };

  const aspectCanvasClass =
    aspectRatio === '9:16'
      ? 'aspect-[9/16] max-h-[370px]'
      : aspectRatio === '1:1'
      ? 'aspect-square max-h-[360px]'
      : aspectRatio === '4:5'
      ? 'aspect-[4/5] max-h-[365px]'
      : 'aspect-video w-full max-h-[360px]';

  const textStyleClass =
    textStyle === 'mono_timecode'
      ? 'font-mono tracking-wider uppercase text-xs sm:text-sm'
      : textStyle === 'neon_glow'
      ? 'font-display font-extrabold tracking-tight drop-shadow-[0_0_10px_rgba(34,211,238,0.85)]'
      : textStyle === 'clean_sans'
      ? 'font-sans font-semibold text-sm'
      : 'font-display font-black tracking-tight text-base';

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-6xl rounded-2xl bg-[#0B0D10] border border-[#232833] shadow-2xl flex flex-col max-h-[96vh] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#232833] flex items-center justify-between gap-3 bg-[#13161B]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <Scissors className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-100 truncate">
                CapCut Studio — Photo &amp; Reels Multi-Layer Editor
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Smart Templates · Pro Grade HSL, Vibrance &amp; Film Grain · Effects, Keyframes, Audio SFX &amp; Auto-Captions
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs font-medium text-slate-200 flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Load Media</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*,image/*"
              className="hidden"
              onChange={handleUploadMedia}
            />
            <button
              type="button"
              onClick={() => {
                stopBgmAudio();
                onClose();
              }}
              aria-label="Close CapCut editor"
              className="p-2 rounded-xl bg-[#1B2028] hover:bg-[#252B36] text-slate-400 hover:text-slate-200 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main Editor Body */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* Left / Center Canvas Preview & Multi-Layer Timeline (7 Cols) */}
          <div className="lg:col-span-7 flex flex-col border-b lg:border-b-0 lg:border-r border-[#232833] bg-[#07090C] overflow-y-auto">
            {/* Stage Canvas */}
            <div className="relative min-h-[320px] max-h-[395px] p-4 bg-[#050608] flex items-center justify-center overflow-hidden border-b border-[#232833]">
              <div
                className={`relative rounded-xl overflow-hidden border border-[#2C3342] bg-black flex items-center justify-center mx-auto ${aspectCanvasClass}`}
              >
                {/* Optional Canvas Blur Backdrop behind letterboxed frame */}
                {canvasBlurFill && mediaUrl && mediaType === 'image' && (
                  <img
                    src={mediaUrl}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover blur-2xl opacity-45 scale-110 pointer-events-none"
                  />
                )}

                {mediaUrl ? (
                  mediaType === 'video' ? (
                    <video
                      ref={(el) => {
                        videoPreviewRef.current = el;
                        if (el) el.playbackRate = playbackSpeed;
                      }}
                      src={mediaUrl}
                      className={`relative z-0 w-full h-full ${
                        canvasBlurFill ? 'object-contain' : 'object-cover'
                      } ${effectId === 'beat_zoom' ? 'animate-pulse' : ''}`}
                      style={{
                        filter: effectivePreviewFilter,
                        transform: `rotate(${rotationDeg}deg) scaleX(${flipHorizontal ? -1 : 1})`,
                      }}
                      muted={muted}
                      loop
                      playsInline
                    />
                  ) : (
                    <img
                      src={mediaUrl}
                      alt="Edited studio preview"
                      className={`relative z-0 w-full h-full ${
                        canvasBlurFill ? 'object-contain' : 'object-cover'
                      }`}
                      style={{
                        filter: effectivePreviewFilter,
                        transform: `rotate(${rotationDeg}deg) scaleX(${flipHorizontal ? -1 : 1})`,
                      }}
                    />
                  )
                ) : (
                  <div className="text-center p-6 space-y-3 relative z-10">
                    <div className="w-14 h-14 rounded-2xl bg-[#1B2028] border border-[#2A313E] flex items-center justify-center mx-auto text-amber-400">
                      <Upload className="w-7 h-7" />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-slate-200">
                        Import Photo or Video Clip
                      </h4>
                      <p className="text-xs text-slate-400 mt-1">
                        Or pick a Smart Template &amp; Pro Color Grade first
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-2"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Upload Photo / Video</span>
                    </button>
                  </div>
                )}

                {/* Visual Body / Screen Effects Layer */}
                {effectId === 'vhs_scanlines' && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-none opacity-35"
                    style={{
                      backgroundImage:
                        'repeating-linear-gradient(0deg, rgba(0,0,0,0.65) 0px, rgba(0,0,0,0.65) 1px, transparent 1px, transparent 3px)',
                    }}
                  />
                )}
                {effectId === 'glitch_rgb' && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-none mix-blend-screen opacity-25"
                    style={{
                      backgroundImage:
                        'linear-gradient(90deg, rgba(255,0,80,0.35), transparent 20%, transparent 80%, rgba(0,245,212,0.35))',
                    }}
                  />
                )}
                {effectId === 'neon_edge' && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-none ring-2 ring-inset ring-cyan-400/50 shadow-[inset_0_0_24px_rgba(34,211,238,0.35)]"
                  />
                )}
                {effectId === 'dream_glow' && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-none bg-gradient-to-tr from-amber-300/10 via-transparent to-rose-300/15"
                  />
                )}

                {/* Live Film Grain Overlay (Pro Grade) */}
                {effectivePreviewFilmGrain > 0 && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-none mix-blend-overlay"
                    style={{
                      opacity: Math.min(0.75, (effectivePreviewFilmGrain / 100) * 0.78),
                      backgroundImage:
                        'radial-gradient(rgba(255,255,255,0.4) 1px, transparent 0), radial-gradient(rgba(0,0,0,0.45) 1px, transparent 0)',
                      backgroundSize: '3px 3px, 4px 4px',
                      backgroundPosition: '0 0, 1.5px 1.5px',
                    }}
                  />
                )}

                {/* Vignette Overlay */}
                {effectivePreviewVignette > 0 && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background: `radial-gradient(circle, transparent 42%, rgba(0,0,0,${Math.min(
                        0.9,
                        effectivePreviewVignette / 100
                      )}) 100%)`,
                    }}
                  />
                )}

                {/* Sticker / Emoji Overlay Badges */}
                {stickers.map((stk) => (
                  <button
                    key={stk.id}
                    type="button"
                    onClick={() =>
                      setStickers((prev) => prev.filter((item) => item.id !== stk.id))
                    }
                    title="Click sticker to remove"
                    style={{ left: `${stk.xPct}%`, top: `${stk.yPct}%` }}
                    className="emoji-native absolute -translate-x-1/2 -translate-y-1/2 z-20 px-2 py-1 rounded-lg bg-black/70 border border-white/25 text-xs font-bold text-white shadow-lg hover:bg-rose-600/80 transition-colors"
                  >
                    {stk.content}
                  </button>
                ))}

                {/* Kinetic Overlay Text Preview */}
                {overlayText.trim() && (
                  <div
                    className={`absolute inset-x-3 pointer-events-none flex justify-center z-10 ${
                      textPosition === 'top'
                        ? 'top-10'
                        : textPosition === 'center'
                        ? 'top-1/2 -translate-y-1/2'
                        : 'bottom-12'
                    }`}
                  >
                    <span
                      style={{ color: textColor }}
                      className={`emoji-native px-3 py-1 rounded-lg text-center ${textStyleClass} ${
                        textBackdrop ? 'bg-black/75 backdrop-blur-sm border border-white/10' : ''
                      }`}
                    >
                      {overlayText}
                    </span>
                  </div>
                )}

                {/* Subtitle Cue Preview */}
                {subtitles.length > 0 && (
                  <div className="absolute bottom-3 inset-x-3 text-center pointer-events-none z-10">
                    <span className="emoji-native px-2.5 py-1 rounded-md bg-black/80 text-amber-300 text-[11px] font-semibold border border-amber-500/30 inline-block">
                      {subtitles[0].text}
                    </span>
                  </div>
                )}

                {/* Canvas Status Indicator */}
                <div className="absolute top-2.5 left-2.5 z-20 flex items-center gap-1.5 bg-black/75 backdrop-blur-md px-2.5 py-1 rounded-lg border border-white/10 text-[11px] text-slate-200">
                  {mediaType === 'video' && mediaUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsPlayingPreview((p) => !p);
                        if (videoPreviewRef.current) {
                          if (isPlayingPreview) videoPreviewRef.current.pause();
                          else void videoPreviewRef.current.play().catch(() => {});
                        }
                      }}
                      className="text-amber-400 hover:text-amber-300"
                    >
                      {isPlayingPreview ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                  <span className="font-mono">{aspectRatio}</span>
                  <span className="text-slate-500">·</span>
                  {hoveredCinematicPreset ? (
                    <span className="text-cyan-300 font-semibold">
                      Hover Preview: {hoveredCinematicPreset.name}
                    </span>
                  ) : (
                    <span className="text-amber-300 font-semibold">
                      {activeCinematicPreset ? activeCinematicPreset.name : CAPCUT_FILTER_CSS[filterId].label}
                    </span>
                  )}
                  {(hoveredCinematicPreset ? hoveredCinematicPreset.grayscale : grayscale) > 0 && (
                    <>
                      <span className="text-slate-500">·</span>
                      <span className="text-slate-300 font-mono">
                        B&amp;W {hoveredCinematicPreset ? hoveredCinematicPreset.grayscale : grayscale}%
                      </span>
                    </>
                  )}
                  {(hoveredCinematicPreset ? hoveredCinematicPreset.sepia : sepia) > 0 && (
                    <>
                      <span className="text-slate-500">·</span>
                      <span className="text-amber-300 font-mono">
                        Sepia {hoveredCinematicPreset ? hoveredCinematicPreset.sepia : sepia}%
                      </span>
                    </>
                  )}
                  {effectivePreviewFilmGrain > 0 && (
                    <>
                      <span className="text-slate-500">·</span>
                      <span className="text-emerald-300 font-mono">Grain {effectivePreviewFilmGrain}%</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* 1-Tap Cinematic Preset Quick Strip below player */}
            <div className="px-3.5 py-2 bg-[#0C0F14] border-b border-[#232833] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <span className="text-[10px] font-mono font-bold text-amber-400 uppercase tracking-wider shrink-0 flex items-center gap-1 mr-1">
                <Sparkles className="w-3 h-3" />
                <span>Cinematic:</span>
              </span>
              <button
                type="button"
                onClick={resetProGrade}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border shrink-0 transition-all ${
                  !cinematicPresetId && filterId === 'original' && grayscale === 0 && sepia === 0
                    ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                    : 'bg-[#14171E] text-slate-400 border-[#232833] hover:text-slate-200'
                }`}
              >
                Natural Clean
              </button>
              {[...CINEMATIC_PRESETS_LIBRARY]
                .sort((a, b) => {
                  const aFav = favoritePresetIds.includes(a.id) ? 1 : 0;
                  const bFav = favoritePresetIds.includes(b.id) ? 1 : 0;
                  return bFav - aFav;
                })
                .map((preset) => {
                  const isSelected = cinematicPresetId === preset.id;
                  const isFav = favoritePresetIds.includes(preset.id);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyCinematicPreset(preset)}
                      onMouseEnter={() => setHoveredCinematicPreset(preset)}
                      onMouseLeave={() => setHoveredCinematicPreset(null)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium border shrink-0 transition-all flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold shadow-sm'
                          : 'bg-[#14171E] text-slate-300 border-[#232833] hover:bg-[#1C2028] hover:border-amber-500/50 hover:text-white'
                      }`}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded-sm shrink-0 bg-gradient-to-br ${preset.previewGradient} border border-white/20`}
                      />
                      {isFav && (
                        <Star
                          className={`w-2.5 h-2.5 shrink-0 ${
                            isSelected ? 'text-slate-950 fill-slate-950' : 'text-amber-400 fill-amber-400'
                          }`}
                        />
                      )}
                      <span>{preset.name}</span>
                    </button>
                  );
                })}
            </div>

            {/* Multi-Layer Timeline Tracks (Video / Effects / Audio / Subtitles) */}
            <div className="p-4 bg-[#13161B] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-bold text-slate-200">
                    Multi-Layer CapCut Timeline
                  </span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono">
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    {playbackSpeed}x ({speedCurve}) · {reversed ? 'REV' : 'FWD'}
                    {frozen ? ' · FROZEN' : ''}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                {/* Main Media Track */}
                <div
                  onClick={() => setActiveLayerTrack('video')}
                  className={`p-2 rounded-xl border cursor-pointer flex items-center justify-between gap-2 ${
                    activeLayerTrack === 'video'
                      ? 'bg-amber-500/10 border-amber-500/50'
                      : 'bg-[#0B0D10] border-[#232833]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[10px] font-mono text-amber-400 font-bold w-14 shrink-0">
                      CLIP
                    </span>
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                      <div className="h-7 px-2.5 rounded bg-[#1B2028] border border-[#2C3342] flex items-center text-[11px] text-slate-200 whitespace-nowrap">
                        {mediaType === 'image' ? '🖼️ Photo Layer' : '🎬 Video Clip'} ({trimStartPct}%–{trimEndPct}%)
                      </div>
                      {clipSplits.map((pct, i) => (
                        <span
                          key={`${pct}_${i}`}
                          className="h-7 px-2 rounded bg-amber-500/15 border border-amber-500/35 flex items-center text-[10px] font-mono text-amber-300 shrink-0"
                        >
                          ✂ {pct}%
                        </span>
                      ))}
                    </div>
                  </div>
                  <span className="text-[10px] text-slate-400 shrink-0">{transition}</span>
                </div>

                {/* Audio + Beat Markers Track */}
                <div
                  onClick={() => setActiveLayerTrack('audio')}
                  className={`p-2 rounded-xl border cursor-pointer flex items-center justify-between gap-2 ${
                    activeLayerTrack === 'audio'
                      ? 'bg-amber-500/10 border-amber-500/50'
                      : 'bg-[#0B0D10] border-[#232833]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[10px] font-mono text-emerald-400 font-bold w-14 shrink-0">
                      AUDIO
                    </span>
                    <div className="h-7 px-2.5 rounded bg-[#1B2028] border border-[#2C3342] flex items-center gap-2 text-[11px] text-emerald-300 truncate">
                      <Music2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {bgmPreset} ({audioBgmVolume}%)
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggleBgmPreview();
                      }}
                      className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-semibold"
                    >
                      {playingBgmPreview ? 'Stop' : 'Audition'}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMuted((m) => !m);
                      }}
                      className="text-slate-400 hover:text-slate-100"
                    >
                      {muted ? (
                        <VolumeX className="w-4 h-4 text-rose-400" />
                      ) : (
                        <Volume2 className="w-4 h-4 text-emerald-400" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Effects & Pro Grade Track */}
                <div
                  onClick={() => setActiveLayerTrack('effects')}
                  className={`p-2 rounded-xl border cursor-pointer flex items-center justify-between gap-2 ${
                    activeLayerTrack === 'effects'
                      ? 'bg-amber-500/10 border-amber-500/50'
                      : 'bg-[#0B0D10] border-[#232833]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[10px] font-mono text-fuchsia-400 font-bold w-14 shrink-0">
                      GRADE
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px] text-fuchsia-200 truncate">
                      <span>HSL {hueRotate}°</span>
                      <span>·</span>
                      <span>Vib {vibrance}%</span>
                      <span>·</span>
                      <span>Con {colorContrast}%</span>
                      <span>·</span>
                      <span>Grain {filmGrain}%</span>
                    </div>
                  </div>
                  {effectId !== 'none' && (
                    <span className="text-[10px] font-mono text-amber-300 shrink-0">
                      FX: {effectId}
                    </span>
                  )}
                </div>

                {/* Captions & Stickers Track */}
                <div
                  onClick={() => setActiveLayerTrack('subtitles')}
                  className={`p-2 rounded-xl border cursor-pointer flex items-center justify-between gap-2 ${
                    activeLayerTrack === 'subtitles'
                      ? 'bg-amber-500/10 border-amber-500/50'
                      : 'bg-[#0B0D10] border-[#232833]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-[10px] font-mono text-cyan-400 font-bold w-14 shrink-0">
                      TEXT
                    </span>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      {subtitles.map((sub, i) => (
                        <span
                          key={sub.id}
                          className="emoji-native h-7 px-2 rounded bg-cyan-950/40 border border-cyan-800/50 flex items-center text-[11px] text-cyan-200 whitespace-nowrap"
                        >
                          #{i + 1} {sub.text}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      generateAiSubtitles();
                    }}
                    className="px-2 py-1 rounded bg-cyan-500/20 text-cyan-300 text-[10px] font-semibold flex items-center gap-1 shrink-0"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>Auto-Cap</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right Inspector & CapCut Tools Drawer (5 Cols) */}
          <div className="lg:col-span-5 flex flex-col bg-[#13161B] overflow-hidden">
            {/* 6-Tab CapCut Toolbar */}
            <div className="grid grid-cols-3 sm:grid-cols-6 p-2 bg-[#0B0D10] border-b border-[#232833] gap-1">
              {(
                [
                  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
                  { id: 'prograde', label: 'Pro Grade', icon: Sliders },
                  { id: 'edit', label: 'Edit / Cut', icon: Scissors },
                  { id: 'effects', label: 'FX / LUT', icon: Sparkles },
                  { id: 'text_stickers', label: 'Text/Emoji', icon: Type },
                  { id: 'audio_captions', label: 'Audio/Cap', icon: Music2 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeToolTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveToolTab(tab.id)}
                    className={`py-2 px-1 rounded-lg text-[11px] font-semibold flex flex-col items-center gap-1 transition-colors ${
                      active
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-[#1B2028]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="truncate max-w-full">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tool Content */}
            <div className="p-4 space-y-4 flex-1 overflow-y-auto">
              {/* TAB 1: SMART TEMPLATES LIBRARY */}
              {activeToolTab === 'templates' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-100">
                      Smart Templates Library (CapCut-Style)
                    </h3>
                    <span className="text-[11px] text-amber-400">1-Tap Beat &amp; Grade Sync</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SMART_TEMPLATES_LIBRARY.map((tmpl) => {
                      const active = smartTemplateId === tmpl.id;
                      return (
                        <button
                          key={tmpl.id}
                          type="button"
                          onClick={() => applySmartTemplate(tmpl)}
                          className={`p-3 rounded-xl border text-left transition-all space-y-2 bg-gradient-to-br ${tmpl.previewGradient} ${
                            active
                              ? 'border-amber-400 ring-1 ring-amber-400/50'
                              : 'border-[#232833] hover:border-amber-500/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white truncate">
                              {tmpl.name}
                            </span>
                            <span className="text-[10px] font-mono text-amber-300 shrink-0">
                              {tmpl.badge}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-snug">
                            {tmpl.clipsLabel}
                          </p>
                          <div className="text-[10px] font-mono text-slate-400">
                            {tmpl.aspectRatio} · {tmpl.transition} · Grain {tmpl.filmGrain}%
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 2: PRO GRADE MENU & CINEMATIC PRESETS (1-Tap Looks + HSL Sliders + CSS Filters) */}
              {activeToolTab === 'prograde' && (
                <div className="space-y-4">
                  {/* Header & Reset Button */}
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        <span>Cinematic Presets &amp; Pro-Grade HSL</span>
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        1-tap CSS looks (grayscale, sepia, contrast, brightness, hue-rotate) synced with HSL color wheels
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={resetProGrade}
                      className="text-[11px] px-2.5 py-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-amber-400 hover:text-amber-300 hover:bg-[#1B2028] flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset Filters</span>
                    </button>
                  </div>

                  {/* SECTION 1: CINEMATIC PRESET LIBRARY */}
                  <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="text-[11px] font-semibold text-amber-400 flex items-center gap-1.5">
                        <span>Cinematic Preset Library</span>
                        <span className="text-[10px] font-mono text-slate-400">
                          ({CINEMATIC_PRESETS_LIBRARY.length} Looks)
                        </span>
                      </div>
                      {hoveredCinematicPreset ? (
                        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                          Previewing: {hoveredCinematicPreset.name}
                        </span>
                      ) : activeCinematicPreset ? (
                        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          Active: {activeCinematicPreset.name}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-500 font-mono">Hover to preview</span>
                      )}
                    </div>

                    {/* Category & Starred Filter Tabs */}
                    <div className="flex items-center gap-1 p-1 bg-[#13161B] rounded-lg overflow-x-auto no-scrollbar">
                      {(
                        [
                          'All',
                          'Starred',
                          'Blockbuster',
                          'Vintage Film',
                          'Monochrome',
                          'Atmospheric',
                          'Indie',
                        ] as const
                      ).map((cat) => {
                        const active = presetCategoryFilter === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setPresetCategoryFilter(cat)}
                            className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap shrink-0 transition-colors flex items-center gap-1 ${
                              active
                                ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {cat === 'Starred' && (
                              <Star
                                className={`w-3 h-3 ${
                                  active ? 'text-slate-950 fill-slate-950' : 'text-amber-400 fill-amber-400'
                                }`}
                              />
                            )}
                            <span>
                              {cat === 'Starred' ? `Starred (${favoritePresetIds.length})` : cat}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Presets Cards Grid */}
                    {(() => {
                      const filteredPresets = CINEMATIC_PRESETS_LIBRARY.filter((p) => {
                        if (presetCategoryFilter === 'All') return true;
                        if (presetCategoryFilter === 'Starred') return favoritePresetIds.includes(p.id);
                        return p.category === presetCategoryFilter;
                      });

                      if (filteredPresets.length === 0) {
                        return (
                          <div className="p-6 rounded-xl border border-dashed border-[#232833] text-center space-y-2 bg-[#11141A]">
                            <Star className="w-6 h-6 text-amber-400/50 mx-auto" />
                            <p className="text-xs font-medium text-slate-300">
                              No starred presets yet
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Click the star icon on any preset in the library to pin it here for quick access.
                            </p>
                            <button
                              type="button"
                              onClick={() => setPresetCategoryFilter('All')}
                              className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-[11px] font-semibold border border-amber-500/30 transition-colors"
                            >
                              Browse All Presets
                            </button>
                          </div>
                        );
                      }

                      return (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto pr-1">
                          {filteredPresets.map((preset) => {
                            const isSelected = cinematicPresetId === preset.id;
                            const isHovered = hoveredCinematicPreset?.id === preset.id;
                            const isFav = favoritePresetIds.includes(preset.id);
                            const presetFilterCss = computeProGradeFilterCss({
                              filterId: 'original',
                              colorBrightness: preset.brightness,
                              colorContrast: preset.contrast,
                              colorSaturation: preset.saturation,
                              hueRotate: preset.hueRotate,
                              vibrance: preset.vibrance,
                              warmth: preset.warmth,
                              grayscale: preset.grayscale,
                              sepia: preset.sepia,
                            });

                            return (
                              <div
                                key={preset.id}
                                className="relative group"
                                onMouseEnter={() => setHoveredCinematicPreset(preset)}
                                onMouseLeave={() => setHoveredCinematicPreset(null)}
                              >
                                <button
                                  type="button"
                                  onClick={() => applyCinematicPreset(preset)}
                                  className={`w-full p-2.5 rounded-xl border text-left transition-all space-y-2 relative overflow-hidden bg-[#14171E] ${
                                    isSelected
                                      ? 'border-amber-400 ring-1 ring-amber-400/50 bg-[#181D26]'
                                      : isHovered
                                      ? 'border-cyan-400/70 bg-[#171C25] shadow-md'
                                      : 'border-[#232833] hover:border-amber-500/40'
                                  }`}
                                >
                                  {/* Live CSS-Filtered Thumbnail Preview */}
                                  <div className="relative h-14 w-full rounded-lg overflow-hidden border border-white/10 bg-[#0A0D12]">
                                    {mediaUrl && mediaType === 'image' ? (
                                      <img
                                        src={mediaUrl}
                                        alt={`${preset.name} live preview`}
                                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                        style={{ filter: presetFilterCss }}
                                      />
                                    ) : (
                                      /* Rich multi-tone studio sample scene with preset CSS filter applied live */
                                      <div
                                        className="w-full h-full relative flex items-center justify-between px-3 transition-transform duration-300 group-hover:scale-105"
                                        style={{
                                          filter: presetFilterCss,
                                          background:
                                            'linear-gradient(120deg, #0ea5e9 0%, #7c3aed 42%, #f59e0b 80%, #ef4444 100%)',
                                        }}
                                      >
                                        <div className="flex items-center gap-2">
                                          <img
                                            src="/app-logo.png"
                                            alt=""
                                            className="w-8 h-8 rounded-md object-contain bg-black/50 p-0.5"
                                          />
                                          <div className="space-y-0.5">
                                            <div className="w-12 h-1.5 rounded-full bg-white/90" />
                                            <div className="w-8 h-1 rounded-full bg-amber-300/80" />
                                          </div>
                                        </div>
                                        <div className="flex items-end gap-0.5 h-6">
                                          <span className="w-1 h-3 bg-white/80 rounded-t" />
                                          <span className="w-1 h-5 bg-cyan-200 rounded-t" />
                                          <span className="w-1 h-4 bg-amber-200 rounded-t" />
                                          <span className="w-1 h-6 bg-white rounded-t" />
                                        </div>
                                      </div>
                                    )}

                                    {/* Subtle Film Grain overlay inside thumbnail when preset has grain */}
                                    {preset.filmGrain > 0 && (
                                      <div
                                        aria-hidden="true"
                                        className="absolute inset-0 pointer-events-none mix-blend-overlay"
                                        style={{
                                          opacity: Math.min(0.65, (preset.filmGrain / 100) * 0.7),
                                          backgroundImage:
                                            'radial-gradient(rgba(255,255,255,0.45) 1px, transparent 0)',
                                          backgroundSize: '3px 3px',
                                        }}
                                      />
                                    )}

                                    {/* Bottom scrim with badge & hover indicator */}
                                    <div className="absolute inset-x-0 bottom-0 px-2 py-1 bg-gradient-to-t from-black/85 via-black/40 to-transparent flex items-center justify-between">
                                      <span className="text-[9px] font-mono font-bold text-white tracking-wide">
                                        {preset.badge}
                                      </span>
                                      {isHovered && !isSelected && (
                                        <span className="text-[9px] font-mono font-bold text-cyan-300 bg-black/75 px-1.5 py-0.5 rounded">
                                          LIVE PREVIEW
                                        </span>
                                      )}
                                      {isSelected && (
                                        <span className="text-[9px] font-mono font-bold text-amber-300 bg-black/75 px-1.5 py-0.5 rounded">
                                          ✓ APPLIED
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center justify-between gap-2 pr-6">
                                    <span className="text-xs font-bold text-slate-100 truncate">
                                      {preset.name}
                                    </span>
                                  </div>

                                  <p className="text-[11px] text-slate-400 leading-snug line-clamp-2">
                                    {preset.description}
                                  </p>

                                  {/* Unboxed CSS filter recipe */}
                                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-400 pt-0.5">
                                    {preset.grayscale > 0 && <span>grayscale({preset.grayscale}%)</span>}
                                    {preset.sepia > 0 && <span>sepia({preset.sepia}%)</span>}
                                    <span>contrast({preset.contrast}%)</span>
                                    <span>brightness({preset.brightness}%)</span>
                                    {preset.hueRotate !== 0 && <span>hue({preset.hueRotate}°)</span>}
                                  </div>
                                </button>

                                {/* Star / Favorite Toggle Button (top-right corner) */}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleFavoritePreset(preset.id);
                                  }}
                                  aria-label={isFav ? `Unstar ${preset.name}` : `Star ${preset.name}`}
                                  title={isFav ? 'Remove from Starred Presets' : 'Star preset for fast access'}
                                  className={`absolute top-3.5 right-3.5 z-20 p-1.5 rounded-lg border backdrop-blur-md transition-all ${
                                    isFav
                                      ? 'bg-amber-500/25 border-amber-400/60 text-amber-300 shadow-sm'
                                      : 'bg-black/60 border-white/15 text-slate-400 hover:text-amber-300 hover:border-amber-400/50'
                                  }`}
                                >
                                  <Star
                                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                                      isFav ? 'fill-amber-400 text-amber-400 scale-110' : ''
                                    }`}
                                  />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>

                  {/* SECTION 2: PRO GRADE HSL COLOR WHEELS */}
                  <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="text-[11px] font-semibold text-amber-400">
                        Pro Grade HSL Color Wheels
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono">Fine-tunes any preset</span>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>Hue (H)</span>
                        <span className="font-mono text-amber-300">{hueRotate}°</span>
                      </div>
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        value={hueRotate}
                        onChange={(e) => setHueRotate(Number(e.target.value))}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>Saturation (S)</span>
                        <span className="font-mono text-amber-300">{colorSaturation}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={200}
                        value={colorSaturation}
                        onChange={(e) => setColorSaturation(Number(e.target.value))}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>Lightness / Brightness (L)</span>
                        <span className="font-mono text-amber-300">{colorBrightness}%</span>
                      </div>
                      <input
                        type="range"
                        min={50}
                        max={150}
                        value={colorBrightness}
                        onChange={(e) => setColorBrightness(Number(e.target.value))}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* SECTION 3: CINEMA CSS FILTERS (Contrast, Grayscale & Sepia) */}
                  <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3 space-y-3">
                    <div className="text-[11px] font-semibold text-cyan-400">
                      Cinema CSS Filters (Contrast, Grayscale &amp; Sepia)
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>Contrast</span>
                        <span className="font-mono text-cyan-300">{colorContrast}%</span>
                      </div>
                      <input
                        type="range"
                        min={50}
                        max={180}
                        value={colorContrast}
                        onChange={(e) => setColorContrast(Number(e.target.value))}
                        className="w-full accent-cyan-500 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>Grayscale (Monochrome B&amp;W)</span>
                        <span className="font-mono text-cyan-300">{grayscale}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={grayscale}
                        onChange={(e) => setGrayscale(Number(e.target.value))}
                        className="w-full accent-cyan-500 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>Sepia (Celluloid Warmth)</span>
                        <span className="font-mono text-cyan-300">{sepia}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={sepia}
                        onChange={(e) => setSepia(Number(e.target.value))}
                        className="w-full accent-cyan-500 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* SECTION 4: TEXTURE, VIBRANCE & FILM GRAIN */}
                  <div className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3 space-y-3">
                    <div className="text-[11px] font-semibold text-emerald-400">
                      Texture, Vibrance &amp; Film Grain
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>Vibrance</span>
                        <span className="font-mono text-emerald-300">{vibrance}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={200}
                        value={vibrance}
                        onChange={(e) => setVibrance(Number(e.target.value))}
                        className="w-full accent-emerald-500 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>35mm Film Grain</span>
                        <span className="font-mono text-amber-300">{filmGrain}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={filmGrain}
                        onChange={(e) => setFilmGrain(Number(e.target.value))}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>Amber Warmth</span>
                        <span className="font-mono text-amber-300">{warmth}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={50}
                        value={warmth}
                        onChange={(e) => setWarmth(Number(e.target.value))}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-xs text-slate-300">
                        <span>Cinema Vignette</span>
                        <span className="font-mono text-amber-300">{vignette}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={vignette}
                        onChange={(e) => setVignette(Number(e.target.value))}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: EDIT, SPLIT, SPEED CURVES, REVERSE, FREEZE, TRANSFORM & CANVAS */}
              {activeToolTab === 'edit' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-slate-100">Clip Actions (CapCut Core)</h3>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setClipSplits((prev) => [
                            ...prev.slice(-4),
                            Math.min(95, Math.max(5, Math.round((trimStartPct + trimEndPct) / 2))),
                          ])
                        }
                        className="p-2.5 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-200 flex flex-col items-center gap-1"
                      >
                        <SplitSquareHorizontal className="w-4 h-4 text-amber-400" />
                        <span>Split</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReversed((r) => !r)}
                        className={`p-2.5 rounded-xl border text-xs flex flex-col items-center gap-1 ${
                          reversed
                            ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                            : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-200'
                        }`}
                      >
                        <Repeat className="w-4 h-4 text-amber-400" />
                        <span>Reverse</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleFreezeFrame}
                        className={`p-2.5 rounded-xl border text-xs flex flex-col items-center gap-1 ${
                          frozen
                            ? 'bg-cyan-500/20 border-cyan-500 text-cyan-300'
                            : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-200'
                        }`}
                      >
                        <Snowflake className="w-4 h-4 text-cyan-400" />
                        <span>Freeze</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRotationDeg((d) => (d + 90) % 360)}
                        className="p-2.5 rounded-xl bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-200 flex flex-col items-center gap-1"
                      >
                        <RotateCw className="w-4 h-4 text-emerald-400" />
                        <span>Rotate {rotationDeg}°</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setFlipHorizontal((f) => !f)}
                        className={`p-2.5 rounded-xl border text-xs flex flex-col items-center gap-1 ${
                          flipHorizontal
                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                            : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-200'
                        }`}
                      >
                        <FlipHorizontal className="w-4 h-4 text-emerald-400" />
                        <span>Flip H</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setCanvasBlurFill((b) => !b)}
                        className={`p-2.5 rounded-xl border text-xs flex flex-col items-center gap-1 ${
                          canvasBlurFill
                            ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                            : 'bg-[#0B0D10] hover:bg-[#1B2028] border-[#232833] text-slate-200'
                        }`}
                      >
                        <Layers className="w-4 h-4 text-amber-400" />
                        <span>Blur Fill</span>
                      </button>
                    </div>
                  </div>

                  {/* Speed & Curves */}
                  <div className="space-y-2 pt-2 border-t border-[#232833]">
                    <div className="flex justify-between text-xs text-slate-300">
                      <span className="font-semibold">Speed &amp; Velocity Curves</span>
                      <span className="font-mono text-amber-400">{playbackSpeed}x</span>
                    </div>
                    <div className="grid grid-cols-6 gap-1.5">
                      {[0.25, 0.5, 1, 1.5, 2, 4].map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => setPlaybackSpeed(spd)}
                          className={`py-1.5 rounded-lg text-xs font-semibold border ${
                            playbackSpeed === spd
                              ? 'bg-amber-500 text-slate-950 border-amber-400'
                              : 'bg-[#0B0D10] border-[#232833] text-slate-300'
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {(
                        [
                          { id: 'normal', label: 'Linear' },
                          { id: 'montage', label: 'Montage' },
                          { id: 'hero', label: 'Hero' },
                          { id: 'bullet', label: 'Bullet' },
                          { id: 'jump_cut', label: 'Jump' },
                        ] as const
                      ).map((curve) => (
                        <button
                          key={curve.id}
                          type="button"
                          onClick={() => setSpeedCurve(curve.id)}
                          className={`py-1.5 rounded-lg text-[11px] font-medium border ${
                            speedCurve === curve.id
                              ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                              : 'bg-[#0B0D10] border-[#232833] text-slate-400'
                          }`}
                        >
                          {curve.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Trim Sliders */}
                  <div className="space-y-1.5 pt-2 border-t border-[#232833]">
                    <div className="flex justify-between text-xs text-slate-300">
                      <span>Trim Start ({trimStartPct}%)</span>
                      <span>Trim End ({trimEndPct}%)</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={trimStartPct}
                      onChange={(e) => setTrimStartPct(Number(e.target.value))}
                      className="w-full accent-amber-500"
                    />
                    <input
                      type="range"
                      min={55}
                      max={100}
                      value={trimEndPct}
                      onChange={(e) => setTrimEndPct(Number(e.target.value))}
                      className="w-full accent-amber-500"
                    />
                  </div>

                  {/* Canvas Aspect Ratio */}
                  <div className="space-y-2 pt-2 border-t border-[#232833]">
                    <div className="text-xs font-semibold text-slate-300">Canvas Aspect Ratio</div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(['9:16', '1:1', '4:5', '16:9'] as CapCutAspectRatio[]).map((ratio) => (
                        <button
                          key={ratio}
                          type="button"
                          onClick={() => setAspectRatio(ratio)}
                          className={`py-2 rounded-lg text-xs font-semibold border ${
                            aspectRatio === ratio
                              ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                              : 'bg-[#0B0D10] border-[#232833] text-slate-400'
                          }`}
                        >
                          {ratio}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: FILTERS, VISUAL VIDEO EFFECTS & TRANSITIONS */}
              {activeToolTab === 'effects' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-slate-100">Visual Effects (Screen &amp; Body)</h3>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { id: 'none', label: 'Clean Frame' },
                          { id: 'glitch_rgb', label: 'Glitch RGB Split' },
                          { id: 'vhs_scanlines', label: 'VHS Scanlines' },
                          { id: 'neon_edge', label: 'Neon Glow Edge' },
                          { id: 'dream_glow', label: 'Soft Dream Bloom' },
                          { id: 'beat_zoom', label: 'Beat Zoom Pulse' },
                        ] as const
                      ).map((fx) => (
                        <button
                          key={fx.id}
                          type="button"
                          onClick={() => setEffectId(fx.id)}
                          className={`p-2.5 rounded-xl border text-left text-xs font-medium transition-colors ${
                            effectId === fx.id
                              ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                              : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:bg-[#1B2028]'
                          }`}
                        >
                          {fx.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#232833]">
                    <h3 className="text-xs font-bold text-slate-100">Cinematic LUT Filters</h3>
                    <div className="grid grid-cols-2 gap-2">
                      {(Object.keys(CAPCUT_FILTER_CSS) as CapCutFilterId[]).map((fKey) => (
                        <button
                          key={fKey}
                          type="button"
                          onClick={() => setFilterId(fKey)}
                          className={`p-2.5 rounded-xl border text-left text-xs transition-all ${
                            filterId === fKey
                              ? 'bg-amber-500/15 border-amber-500 text-amber-300 font-semibold'
                              : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:bg-[#1B2028]'
                          }`}
                        >
                          {CAPCUT_FILTER_CSS[fKey].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#232833]">
                    <h3 className="text-xs font-bold text-slate-100">Clip Transitions</h3>
                    <select
                      value={transition}
                      onChange={(e) => setTransition(e.target.value as VideoTransitionId)}
                      className="w-full px-3 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-slate-200 text-xs focus:outline-none focus:border-amber-500"
                    >
                      <option value="none">None (Hard Cut)</option>
                      <option value="cross_dissolve">Cross Dissolve</option>
                      <option value="glitch_wipe">Glitch Wipe</option>
                      <option value="zoom_in">Smooth Zoom In</option>
                      <option value="slide_left">Slide Left</option>
                      <option value="whip_pan">Whip Pan</option>
                      <option value="fade_black">Fade to Black</option>
                    </select>
                  </div>
                </div>
              )}

              {/* TAB 5: KINETIC TEXT OVERLAYS + STICKERS & EMOJIS */}
              {activeToolTab === 'text_stickers' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-slate-100">Kinetic Text Overlay</h3>
                    <input
                      type="text"
                      value={overlayText}
                      onChange={(e) => setOverlayText(e.target.value)}
                      maxLength={80}
                      placeholder="Add bold title, hook, or timecode overlay..."
                      className="emoji-native w-full px-3 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={textStyle}
                        onChange={(e) => setTextStyle(e.target.value as CapCutTextStyle)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-200"
                      >
                        <option value="bold_display">Bold Display</option>
                        <option value="clean_sans">Clean Sans</option>
                        <option value="mono_timecode">Timecode Mono</option>
                        <option value="neon_glow">Neon Glow</option>
                      </select>
                      <select
                        value={textPosition}
                        onChange={(e) => setTextPosition(e.target.value as CapCutTextPosition)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-200"
                      >
                        <option value="top">Top</option>
                        <option value="center">Center</option>
                        <option value="bottom">Bottom</option>
                      </select>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-1.5">
                        {['#FFFFFF', '#FBBF24', '#22D3EE', '#FB7185', '#34D399'].map((col) => (
                          <button
                            key={col}
                            type="button"
                            onClick={() => setTextColor(col)}
                            style={{ backgroundColor: col }}
                            aria-label={`Text color ${col}`}
                            className={`w-6 h-6 rounded-full border-2 ${
                              textColor === col ? 'border-white scale-110' : 'border-transparent'
                            }`}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setTextBackdrop((b) => !b)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                          textBackdrop
                            ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                            : 'bg-[#0B0D10] border-[#232833] text-slate-400'
                        }`}
                      >
                        Backdrop: {textBackdrop ? 'On' : 'Off'}
                      </button>
                    </div>
                  </div>

                  {/* Stickers & Emoji Overlay Drawer */}
                  <div className="space-y-2 pt-3 border-t border-[#232833]">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-slate-100 flex items-center gap-1.5">
                        <Sticker className="w-3.5 h-3.5 text-amber-400" />
                        <span>Stickers &amp; Emoji Stamps</span>
                      </h3>
                      <SoundDeckEmojiPicker
                        compact
                        align="right"
                        direction="down"
                        buttonLabel="Add emoji sticker to video or photo"
                        onSelectEmoji={(em) => addStickerOverlay(em)}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {CAPCUT_STICKER_STAMPS.map((stamp) => (
                        <button
                          key={stamp}
                          type="button"
                          onClick={() => addStickerOverlay(stamp)}
                          className="emoji-native px-2.5 py-1 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-[11px] text-slate-200 transition-colors"
                        >
                          {stamp}
                        </button>
                      ))}
                    </div>
                    {stickers.length > 0 && (
                      <div className="text-[11px] text-slate-400">
                        {stickers.length} active sticker(s) on canvas (tap any sticker on canvas to remove).
                      </div>
                    )}
                  </div>

                  {/* Caption / Post Details */}
                  <div className="space-y-2 pt-3 border-t border-[#232833]">
                    <div className="flex flex-wrap gap-1.5">
                      {TEXT_FORMAT_TEMPLATES.map((tmpl) => (
                        <button
                          key={tmpl.id}
                          type="button"
                          onClick={() => {
                            setTitle(tmpl.title);
                            setBody(tmpl.body);
                          }}
                          className="emoji-native px-2.5 py-1 rounded-lg bg-[#0B0D10] border border-[#232833] hover:border-amber-500/50 text-[11px] text-amber-300"
                        >
                          {tmpl.label}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Post / Reel Title..."
                      className="w-full px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100"
                    />
                    <textarea
                      rows={2}
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      placeholder="Write caption for feed..."
                      className="emoji-native w-full px-3 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 resize-none"
                    />
                  </div>
                </div>
              )}

              {/* TAB 6: AUDIO, SFX & AI AUTO-CAPTIONS */}
              {activeToolTab === 'audio_captions' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-slate-100">Audio Sync &amp; Sound Effects</h3>
                    <select
                      value={bgmPreset}
                      onChange={(e) => setBgmPreset(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#0B0D10] border border-[#232833] text-xs text-slate-100"
                    >
                      {BGM_PRESETS.map((bgm) => (
                        <option key={bgm} value={bgm}>
                          {bgm}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center justify-between text-xs text-slate-300 pt-1">
                      <span>BGM Mix Volume</span>
                      <span className="font-mono text-emerald-400">{audioBgmVolume}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={audioBgmVolume}
                      onChange={(e) => setAudioBgmVolume(Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setAudioFadeIn((v) => !v)}
                        className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold border ${
                          audioFadeIn
                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                            : 'bg-[#0B0D10] border-[#232833] text-slate-400'
                        }`}
                      >
                        Fade In
                      </button>
                      <button
                        type="button"
                        onClick={() => setAudioFadeOut((v) => !v)}
                        className={`flex-1 py-1.5 rounded-lg text-[11px] font-semibold border ${
                          audioFadeOut
                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                            : 'bg-[#0B0D10] border-[#232833] text-slate-400'
                        }`}
                      >
                        Fade Out
                      </button>
                    </div>
                  </div>

                  {/* Sound Effects Pad */}
                  <div className="space-y-2 pt-2 border-t border-[#232833]">
                    <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-amber-400" />
                      <span>Tap SFX Triggers</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SFX_PRESETS.map((sfx) => (
                        <button
                          key={sfx.id}
                          type="button"
                          onClick={() => void playSfxTone(sfx)}
                          className="px-2.5 py-2 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-200 text-left transition-colors"
                        >
                          🔊 {sfx.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Auto-Captions Cue Editor */}
                  <div className="space-y-2 pt-2 border-t border-[#232833]">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-slate-100">Auto-Captions / Lyrics</h3>
                      <button
                        type="button"
                        onClick={generateAiSubtitles}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-300 text-[11px] font-semibold flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Auto-Generate</span>
                      </button>
                    </div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {subtitles.map((sub, idx) => (
                        <div
                          key={sub.id}
                          className="p-2 rounded-lg bg-[#0B0D10] border border-[#232833] flex items-center gap-2"
                        >
                          <span className="text-[10px] font-mono text-cyan-400 shrink-0">
                            #{idx + 1}
                          </span>
                          <input
                            type="text"
                            value={sub.text}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSubtitles((prev) =>
                                prev.map((s) => (s.id === sub.id ? { ...s, text: val } : s))
                              );
                            }}
                            className="emoji-native flex-1 bg-transparent text-xs text-slate-100 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setSubtitles((prev) => prev.filter((s) => s.id !== sub.id))
                            }
                            className="text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSubtitles((prev) => [
                          ...prev,
                          {
                            id: `sub_${Date.now()}`,
                            startTimeSec: 8,
                            endTimeSec: 12,
                            text: 'New lyric / caption line',
                          },
                        ])
                      }
                      className="w-full py-1.5 rounded-lg bg-[#1B2028] hover:bg-[#252B36] text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5 text-amber-400" />
                      <span>Add Caption Line</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Footer Export Action */}
            <div className="p-4 bg-[#0B0D10] border-t border-[#232833]">
              <button
                type="button"
                onClick={() => void handleExport()}
                disabled={exporting}
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 shadow-lg transition-colors disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>
                  {exporting
                    ? 'Applying Studio Edits...'
                    : mediaType === 'image'
                    ? 'Apply Photo Edits & Load to Post'
                    : 'Export CapCut Reel & Load to Post'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
