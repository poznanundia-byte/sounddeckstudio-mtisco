export type LyricsLanguageCode =
  | 'auto'
  | 'en'
  | 'sw'
  | 'lg'
  | 'yo'
  | 'pcm'
  | 'zu'
  | 'am'
  | 'fr'
  | 'es'
  | 'pt'
  | 'ar'
  | 'hi'
  | 'ko'
  | 'ja';

export interface LyricsLanguageOption {
  code: LyricsLanguageCode;
  label: string;
  nativeLabel: string;
  regionHint: string;
  rtl?: boolean;
  searchKeywords: string[];
}

export const LYRICS_LANGUAGE_OPTIONS: LyricsLanguageOption[] = [
  {
    code: 'auto',
    label: 'Auto (Original Language)',
    nativeLabel: 'Original',
    regionHint: 'Global',
    searchKeywords: [],
  },
  {
    code: 'en',
    label: 'English',
    nativeLabel: 'English',
    regionHint: 'International',
    searchKeywords: ['the', 'and', 'you', 'love', 'time', 'night', 'heart', 'baby', 'know', 'feel'],
  },
  {
    code: 'sw',
    label: 'Swahili / Sheng',
    nativeLabel: 'Kiswahili / Sheng',
    regionHint: 'East Africa',
    searchKeywords: [
      'unadai',
      'tuko',
      'hakuna',
      'kwa',
      'sana',
      'ndio',
      'yangu',
      'wangu',
      'mimi',
      'wewe',
      'mbele',
      'kazi',
      'ukweli',
      'nakupenda',
      'roho',
      'maisha',
    ],
  },
  {
    code: 'lg',
    label: 'Luganda',
    nativeLabel: 'Oluganda',
    regionHint: 'Uganda',
    searchKeywords: ['omukwano', 'nkwagala', 'buli', 'nze', 'ggwe', 'mukama', 'essanyu', 'obulamu', 'kati', 'wano'],
  },
  {
    code: 'yo',
    label: 'Yoruba',
    nativeLabel: 'Èdè Yorùbá',
    regionHint: 'West Africa',
    searchKeywords: ['ife', 'olowo', 'oluwa', 'omo', 'aje', 'ori', 'okan', 'ewa', 'bawo', 'jowo', 'emi'],
  },
  {
    code: 'pcm',
    label: 'Nigerian Pidgin',
    nativeLabel: 'Naija Pidgin',
    regionHint: 'West Africa',
    searchKeywords: ['abeg', 'wahala', 'wetin', 'dey', 'don', 'sabi', 'pikin', 'yawa', 'chale', 'omo'],
  },
  {
    code: 'zu',
    label: 'isiZulu',
    nativeLabel: 'isiZulu',
    regionHint: 'South Africa',
    searchKeywords: ['ngiyakuthanda', 'inhliziyo', 'uthando', 'mina', 'wena', 'khona', 'manje', 'yebo', 'impilo'],
  },
  {
    code: 'am',
    label: 'Amharic',
    nativeLabel: 'አማርኛ',
    regionHint: 'Ethiopia',
    searchKeywords: ['ፍቅር', 'አንተ', 'አንቺ', 'ልቤ', 'ነው'],
  },
  {
    code: 'fr',
    label: 'French',
    nativeLabel: 'Français',
    regionHint: 'Francophone',
    searchKeywords: ['je', 'tu', 'dans', 'avec', 'pour', 'mon', 'amour', 'coeur', 'toujours', 'nous', 'vous', 'est'],
  },
  {
    code: 'es',
    label: 'Spanish',
    nativeLabel: 'Español',
    regionHint: 'Latin / Spain',
    searchKeywords: ['que', 'con', 'para', 'amor', 'corazón', 'corazon', 'quiero', 'siempre', 'vida', 'noche', 'eres'],
  },
  {
    code: 'pt',
    label: 'Portuguese',
    nativeLabel: 'Português',
    regionHint: 'Brazil / Lusophone',
    searchKeywords: ['você', 'voce', 'não', 'nao', 'com', 'meu', 'amor', 'coração', 'coracao', 'sempre', 'vida', 'pra'],
  },
  {
    code: 'ar',
    label: 'Arabic',
    nativeLabel: 'العربية',
    regionHint: 'MENA',
    rtl: true,
    searchKeywords: ['حب', 'قلبي', 'انت', 'انا', 'ليلة'],
  },
  {
    code: 'hi',
    label: 'Hindi',
    nativeLabel: 'हिन्दी',
    regionHint: 'India',
    searchKeywords: ['दिल', 'प्यार', 'तुम', 'मैं', 'तेरे', 'dil', 'pyaar', 'tum', 'ishq', 'mera'],
  },
  {
    code: 'ko',
    label: 'Korean',
    nativeLabel: '한국어',
    regionHint: 'Korea',
    searchKeywords: ['사랑', '너', '나', '마음', '시간'],
  },
  {
    code: 'ja',
    label: 'Japanese',
    nativeLabel: '日本語',
    regionHint: 'Japan',
    searchKeywords: ['愛', '君', '心', '夜', '夢'],
  },
];

export function getLyricsLanguageOption(code?: string | null): LyricsLanguageOption {
  const normalized = (code || 'auto').trim().toLowerCase();
  return (
    LYRICS_LANGUAGE_OPTIONS.find((opt) => opt.code === normalized) || LYRICS_LANGUAGE_OPTIONS[0]
  );
}

export function getLyricsLanguageLabel(code?: string | null): string {
  return getLyricsLanguageOption(code).label;
}

/**
 * Lightweight deterministic script & lexical regional language detector
 * used both on client LRCLIB fallback and server candidate ranking.
 */
export function detectLyricsLanguage(text: string): LyricsLanguageCode {
  const sample = (text || '').trim();
  if (!sample) return 'auto';

  if (/[\u0600-\u06FF]/.test(sample)) return 'ar';
  if (/[\u0900-\u097F]/.test(sample)) return 'hi';
  if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(sample)) return 'ko';
  if (/[\u3040-\u30FF]/.test(sample)) return 'ja';
  if (/[\u1200-\u137F]/.test(sample)) return 'am';

  const lower = sample.toLowerCase();
  const words = lower.split(/[^a-z\u00c0-\u024f]+/i).filter(Boolean);
  if (words.length === 0) return 'auto';
  const wordSet = new Set(words);

  const latinCandidates: LyricsLanguageCode[] = ['sw', 'lg', 'yo', 'pcm', 'zu', 'es', 'pt', 'fr', 'en'];
  let bestCode: LyricsLanguageCode = 'en';
  let bestScore = 0;

  for (const code of latinCandidates) {
    const opt = getLyricsLanguageOption(code);
    let hits = 0;
    for (const kw of opt.searchKeywords) {
      if (wordSet.has(kw)) {
        hits += 2;
      } else if (lower.includes(kw) && kw.length >= 4) {
        hits += 1;
      }
    }
    if (code === 'sw' && /\b(unadai|tuko|hakuna|mbele|kazi|ukweli|nakupenda|mziki)\b/.test(lower)) {
      hits += 4;
    }
    if (code === 'es' && /[ñ¿¡áéíóú]/.test(lower)) hits += 2;
    if (code === 'pt' && /[ãõçêô]/.test(lower)) hits += 3;
    if (code === 'fr' && /\b(c'est|j'ai|t'aime|qu'|l')\b|[àâçéèêëîïôùûü]/.test(lower)) hits += 2;

    if (hits > bestScore) {
      bestScore = hits;
      bestCode = code;
    }
  }

  return bestScore > 0 ? bestCode : 'en';
}

export function scoreLyricsLanguageMatch(text: string, targetCode: LyricsLanguageCode): number {
  if (!targetCode || targetCode === 'auto' || !text.trim()) return 0;
  const detected = detectLyricsLanguage(text);
  if (detected === targetCode) return 180;

  const opt = getLyricsLanguageOption(targetCode);
  const lower = text.toLowerCase();
  let keywordHits = 0;
  for (const kw of opt.searchKeywords) {
    if (lower.includes(kw)) keywordHits += 1;
  }
  return keywordHits >= 3 ? 90 : -40;
}
