import { useEffect, useMemo, useRef, useState } from 'react';
import { Smile, Search, X, Keyboard } from 'lucide-react';

export interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
  emojis: Array<{ char: string; keywords: string }>;
}

export const NATIVE_EMOJI_FONT_STYLE = {
  fontFamily:
    '"Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji", "Twemoji Mozilla", sans-serif',
} as const;

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    label: 'Faces',
    icon: '😀',
    emojis: [
      { char: '😀', keywords: 'grin happy smile' },
      { char: '😃', keywords: 'happy joy smile' },
      { char: '😄', keywords: 'laugh happy smile' },
      { char: '😁', keywords: 'beam grin excited' },
      { char: '😆', keywords: 'laughing lol haha' },
      { char: '😅', keywords: 'sweat laugh relief' },
      { char: '🤣', keywords: 'rofl laughing tears' },
      { char: '😂', keywords: 'joy lol crying laugh' },
      { char: '🙂', keywords: 'smile polite okay' },
      { char: '🙃', keywords: 'upside down silly' },
      { char: '😉', keywords: 'wink flirt' },
      { char: '😊', keywords: 'blush warm smile' },
      { char: '😇', keywords: 'angel halo innocent' },
      { char: '🥰', keywords: 'love hearts adore' },
      { char: '😍', keywords: 'heart eyes crush love' },
      { char: '🤩', keywords: 'star struck amazed' },
      { char: '😘', keywords: 'kiss love' },
      { char: '😋', keywords: 'yum delicious tasty' },
      { char: '😛', keywords: 'tongue playful' },
      { char: '😜', keywords: 'crazy wink playful' },
      { char: '🤪', keywords: 'zany wild goofy' },
      { char: '🤨', keywords: 'raised eyebrow sus' },
      { char: '🧐', keywords: 'monocle inspect curious' },
      { char: '🤓', keywords: 'nerd smart geek' },
      { char: '😎', keywords: 'cool sunglasses vibe' },
      { char: '🥳', keywords: 'party celebrate birthday' },
      { char: '😏', keywords: 'smirk sly confident' },
      { char: '🥺', keywords: 'pleading puppy eyes' },
      { char: '🥹', keywords: 'holding back tears proud' },
      { char: '😭', keywords: 'crying sobbing sad' },
      { char: '😱', keywords: 'shocked scream omg' },
      { char: '🤯', keywords: 'mind blown explode' },
      { char: '😳', keywords: 'flushed shocked embarrassed' },
      { char: '🫠', keywords: 'melting awkward hot' },
      { char: '🫡', keywords: 'salute respect yes sir' },
      { char: '🫢', keywords: 'gasp oops shocked' },
      { char: '🫣', keywords: 'peeking shy scared' },
      { char: '🤫', keywords: 'shh secret quiet' },
      { char: '🤔', keywords: 'thinking hmm ponder' },
      { char: '😴', keywords: 'sleep tired zzz' },
      { char: '🤤', keywords: 'drool want crave' },
      { char: '🥶', keywords: 'cold freezing ice' },
      { char: '🥵', keywords: 'hot spicy fire' },
    ],
  },
  {
    id: 'edgy',
    label: 'Savage & Moody',
    icon: '🤬',
    emojis: [
      { char: '🤬', keywords: 'cursing swearing furious mad abusive angry' },
      { char: '😡', keywords: 'angry rage mad red furious' },
      { char: '😠', keywords: 'angry mad annoyed frown' },
      { char: '😤', keywords: 'huff steam nose pissed off mad' },
      { char: '💢', keywords: 'anger vein rage conflict' },
      { char: '🖕', keywords: 'middle finger rude flip off' },
      { char: '🖕🏽', keywords: 'middle finger medium rude flip' },
      { char: '🖕🏾', keywords: 'middle finger dark rude flip' },
      { char: '😒', keywords: 'unamused side eye annoyed meh' },
      { char: '🙄', keywords: 'eye roll whatever cringe annoyed' },
      { char: '🤦', keywords: 'facepalm idiot duh smh' },
      { char: '🤦‍♂️', keywords: 'facepalm man smh' },
      { char: '🤦‍♀️', keywords: 'facepalm woman smh' },
      { char: '🤡', keywords: 'clown joke fool roast' },
      { char: '💩', keywords: 'poop trash crap shit garbage' },
      { char: '💀', keywords: 'skull dead dying lmao roast' },
      { char: '☠️', keywords: 'skull crossbones toxic danger' },
      { char: '🤮', keywords: 'vomit puke gross disgusted' },
      { char: '🤢', keywords: 'sick nauseated gross' },
      { char: '🤧', keywords: 'sneeze allergy tissue' },
      { char: '🤥', keywords: 'liar pinocchio cap' },
      { char: '🤐', keywords: 'zipper mouth shut up quiet' },
      { char: '🥴', keywords: 'woozy drunk dizzy messed up' },
      { char: '😵‍💫', keywords: 'dizzy confused spiral' },
      { char: '😈', keywords: 'devil evil mischievous horn' },
      { char: '👿', keywords: 'angry devil imp mad evil' },
      { char: '👹', keywords: 'ogre monster demon' },
      { char: '👺', keywords: 'goblin angry mask' },
      { char: '👎', keywords: 'thumbs down boo dislike hate' },
      { char: '🗣️', keywords: 'shouting yelling rant speak loud' },
      { char: '💣', keywords: 'bomb blast roast explode' },
      { char: '🧨', keywords: 'firecracker boom explosive' },
      { char: '🔪', keywords: 'knife cut savage sharp' },
      { char: '⚔️', keywords: 'crossed swords fight battle beef' },
      { char: '🪓', keywords: 'axe chop savage' },
      { char: '💥', keywords: 'boom collision punch crash' },
      { char: '🚩', keywords: 'red flag toxic warning' },
      { char: '🚫', keywords: 'banned no prohibited block' },
      { char: '⚠️', keywords: 'warning caution alert' },
      { char: '🔇', keywords: 'mute silence shut up' },
      { char: '🗑️', keywords: 'trash bin garbage delete' },
      { char: '📉', keywords: 'downfall flop L chart' },
    ],
  },
  {
    id: 'gestures',
    label: 'Gestures',
    icon: '🙌',
    emojis: [
      { char: '👍', keywords: 'thumbs up yes approve' },
      { char: '👏', keywords: 'clap applause bravo' },
      { char: '🙌', keywords: 'raise hands praise celebrate' },
      { char: '🙏', keywords: 'pray please thank you' },
      { char: '🤝', keywords: 'handshake deal collab' },
      { char: '💪', keywords: 'muscle strong flex gym' },
      { char: '✌️', keywords: 'peace victory two' },
      { char: '🤞', keywords: 'fingers crossed luck hope' },
      { char: '🤟', keywords: 'love you sign rock' },
      { char: '🤘', keywords: 'rock on metal' },
      { char: '🤙', keywords: 'call me shaka chill' },
      { char: '🫶', keywords: 'heart hands love appreciate' },
      { char: '👌', keywords: 'ok perfect chef' },
      { char: '🤌', keywords: 'pinched fingers italian perfection' },
      { char: '👉', keywords: 'point right look' },
      { char: '👆', keywords: 'point up above agree' },
      { char: '👇', keywords: 'point down below link' },
      { char: '🫵', keywords: 'pointing at you callout' },
      { char: '✊', keywords: 'fist power solidarity' },
      { char: '👊', keywords: 'fist bump punch' },
      { char: '🫡', keywords: 'salute respect' },
      { char: '👋', keywords: 'wave hello hi bye' },
      { char: '🫶🏾', keywords: 'heart hands love' },
      { char: '💅', keywords: 'nails slay unbothered' },
      { char: '👀', keywords: 'eyes looking watching tea' },
      { char: '🧠', keywords: 'brain smart genius' },
      { char: '👑', keywords: 'crown king queen royalty' },
      { char: '🐐', keywords: 'goat greatest all time' },
    ],
  },
  {
    id: 'hearts',
    label: 'Hearts & Love',
    icon: '❤️',
    emojis: [
      { char: '❤️', keywords: 'red heart love' },
      { char: '🧡', keywords: 'orange heart' },
      { char: '💛', keywords: 'yellow gold heart' },
      { char: '💚', keywords: 'green heart' },
      { char: '💙', keywords: 'blue heart' },
      { char: '💜', keywords: 'purple heart' },
      { char: '🖤', keywords: 'black heart dark' },
      { char: '🤍', keywords: 'white heart pure' },
      { char: '🤎', keywords: 'brown heart' },
      { char: '💔', keywords: 'broken heart sad breakup' },
      { char: '❤️‍🔥', keywords: 'heart on fire passion' },
      { char: '❤️‍🩹', keywords: 'mending heart healing' },
      { char: '❣️', keywords: 'heart exclamation' },
      { char: '💕', keywords: 'two hearts love' },
      { char: '💞', keywords: 'revolving hearts' },
      { char: '💓', keywords: 'beating heart' },
      { char: '💗', keywords: 'growing heart' },
      { char: '💖', keywords: 'sparkling heart' },
      { char: '💘', keywords: 'cupid arrow heart' },
      { char: '💝', keywords: 'gift ribbon heart' },
      { char: '🫂', keywords: 'hug embrace support' },
      { char: '💋', keywords: 'kiss lips love' },
      { char: '💯', keywords: '100 hundred percent real' },
      { char: '✨', keywords: 'sparkles magic shine' },
      { char: '🌟', keywords: 'glowing star shine' },
      { char: '⚡', keywords: 'lightning bolt energy' },
      { char: '💫', keywords: 'dizzy star magic' },
    ],
  },
  {
    id: 'music',
    label: 'Music & Studio',
    icon: '🎵',
    emojis: [
      { char: '🎵', keywords: 'music note song' },
      { char: '🎶', keywords: 'music notes melody' },
      { char: '🎤', keywords: 'microphone sing vocal rap' },
      { char: '🎧', keywords: 'headphones listen dj' },
      { char: '🎸', keywords: 'guitar rock solo' },
      { char: '🎹', keywords: 'piano keyboard synth' },
      { char: '🥁', keywords: 'drum beat rhythm' },
      { char: '🎺', keywords: 'trumpet brass horn' },
      { char: '🎷', keywords: 'sax saxophone jazz' },
      { char: '🎻', keywords: 'violin strings' },
      { char: '🪕', keywords: 'banjo folk' },
      { char: '📻', keywords: 'radio broadcast fm' },
      { char: '🎙️', keywords: 'studio mic podcast' },
      { char: '🎛️', keywords: 'control knobs mix master' },
      { char: '🎚️', keywords: 'level slider eq volume' },
      { char: '🔊', keywords: 'speaker loud bass' },
      { char: '🔉', keywords: 'speaker sound' },
      { char: '💿', keywords: 'cd album disc' },
      { char: '📀', keywords: 'dvd gold album' },
      { char: '📼', keywords: 'vhs retro tape' },
      { char: '🎬', keywords: 'clapper board film reel' },
      { char: '🎥', keywords: 'movie camera video' },
      { char: '📸', keywords: 'camera photo flash' },
      { char: '🎞️', keywords: 'film frames cinema' },
      { char: '🕺', keywords: 'dancer groove disco' },
      { char: '💃', keywords: 'dancing woman salsa' },
      { char: '🧑‍🎤', keywords: 'singer rockstar artist' },
    ],
  },
  {
    id: 'flags',
    label: 'World Flags',
    icon: '🌍',
    emojis: [
      { char: '🌍', keywords: 'africa europe globe world' },
      { char: '🌎', keywords: 'americas globe world' },
      { char: '🌏', keywords: 'asia oceania globe world' },
      { char: '🇰🇪', keywords: 'kenya nairobi 254' },
      { char: '🇳🇬', keywords: 'nigeria lagos naija' },
      { char: '🇿🇦', keywords: 'south africa mzansi' },
      { char: '🇬🇭', keywords: 'ghana accra' },
      { char: '🇹🇿', keywords: 'tanzania bongo' },
      { char: '🇺🇬', keywords: 'uganda kampala' },
      { char: '🇪🇹', keywords: 'ethiopia addis' },
      { char: '🇪🇬', keywords: 'egypt cairo' },
      { char: '🇲🇦', keywords: 'morocco' },
      { char: '🇺🇸', keywords: 'usa united states america' },
      { char: '🇬🇧', keywords: 'uk britain london' },
      { char: '🇨🇦', keywords: 'canada toronto' },
      { char: '🇧🇷', keywords: 'brazil rio' },
      { char: '🇯🇲', keywords: 'jamaica reggae dancehall' },
      { char: '🇫🇷', keywords: 'france paris' },
      { char: '🇩🇪', keywords: 'germany berlin' },
      { char: '🇪🇸', keywords: 'spain madrid' },
      { char: '🇮🇹', keywords: 'italy rome' },
      { char: '🇵🇹', keywords: 'portugal lisbon' },
      { char: '🇸🇦', keywords: 'saudi arabia' },
      { char: '🇦🇪', keywords: 'uae dubai' },
      { char: '🇮🇳', keywords: 'india mumbai delhi' },
      { char: '🇵🇰', keywords: 'pakistan lahore' },
      { char: '🇨🇳', keywords: 'china beijing' },
      { char: '🇯🇵', keywords: 'japan tokyo' },
      { char: '🇰🇷', keywords: 'korea seoul kpop' },
      { char: '🇦🇺', keywords: 'australia sydney' },
      { char: '🇹🇷', keywords: 'turkey istanbul' },
      { char: '🇲🇽', keywords: 'mexico' },
    ],
  },
  {
    id: 'vibes',
    label: 'Hype & Vibes',
    icon: '🔥',
    emojis: [
      { char: '🔥', keywords: 'fire lit hot flame' },
      { char: '🚀', keywords: 'rocket launch moon boost' },
      { char: '🏆', keywords: 'trophy winner champion' },
      { char: '🥇', keywords: 'gold medal first place' },
      { char: '💎', keywords: 'diamond gem rare' },
      { char: '💰', keywords: 'money bag cash rich' },
      { char: '💸', keywords: 'money wings spend' },
      { char: '🪩', keywords: 'disco ball party club' },
      { char: '🎉', keywords: 'confetti party celebration' },
      { char: '🎊', keywords: 'party ball celebration' },
      { char: '🎈', keywords: 'balloon birthday' },
      { char: '🥤', keywords: 'soda cup drink support' },
      { char: '🍾', keywords: 'champagne pop celebrate' },
      { char: '🥂', keywords: 'cheers toast drinks' },
      { char: '☕', keywords: 'coffee espresso morning' },
      { char: '🍕', keywords: 'pizza food slice' },
      { char: '🍔', keywords: 'burger food' },
      { char: '🎮', keywords: 'gaming controller video game' },
      { char: '🕹️', keywords: 'joystick arcade retro' },
      { char: '👾', keywords: 'alien pixel space invader' },
      { char: '🌞', keywords: 'sun bright sunny' },
      { char: '🌙', keywords: 'moon night late' },
      { char: '🌈', keywords: 'rainbow colors pride' },
      { char: '🌊', keywords: 'wave ocean vibe' },
      { char: '🦋', keywords: 'butterfly glow up' },
      { char: '🦁', keywords: 'lion king brave' },
      { char: '🐍', keywords: 'snake sneaky' },
      { char: '✅', keywords: 'check done verified yes' },
      { char: '❌', keywords: 'cross x no wrong' },
      { char: '📢', keywords: 'loudspeaker announcement' },
      { char: '💬', keywords: 'speech bubble chat' },
      { char: '🔔', keywords: 'bell notification alert' },
    ],
  },
];

export const QUICK_REACTION_EMOJIS = [
  '🔥',
  '❤️',
  '😂',
  '😮',
  '🤬',
  '💀',
  '🤡',
  '💯',
  '🎧',
  '👏',
  '🖕',
  '🚀',
];

interface SoundDeckEmojiPickerProps {
  onSelectEmoji: (emoji: string) => void;
  buttonLabel?: string;
  align?: 'left' | 'right';
  direction?: 'up' | 'down';
  compact?: boolean;
}

export function SoundDeckEmojiPicker({
  onSelectEmoji,
  buttonLabel = 'Emoji',
  align = 'left',
  direction = 'up',
  compact = false,
}: SoundDeckEmojiPickerProps) {
  const [open, setOpen] = useState(false);
  const [activeCategoryId, setActiveCategoryId] = useState<string>('smileys');
  const [searchTerm, setSearchTerm] = useState('');
  const [nativeDraft, setNativeDraft] = useState('');
  const [showNativeBox, setShowNativeBox] = useState(false);
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => {
    try {
      const saved = window.localStorage.getItem('sounddeck_recent_emojis');
      if (saved) {
        const parsed = JSON.parse(saved) as unknown;
        if (Array.isArray(parsed)) return parsed.slice(0, 14).map(String);
      }
    } catch {
      // ignore storage errors
    }
    return ['🔥', '❤️', '😂', '🤬', '💀', '🤡', '💯', '🎧', '👏', '🖕'];
  });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const nativeInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const filteredEmojis = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) {
      const cat = EMOJI_CATEGORIES.find((c) => c.id === activeCategoryId) || EMOJI_CATEGORIES[0];
      return cat.emojis;
    }
    return EMOJI_CATEGORIES.flatMap((c) => c.emojis).filter(
      (item) => item.keywords.includes(q) || item.char === q
    );
  }, [activeCategoryId, searchTerm]);

  const handlePick = (emoji: string) => {
    onSelectEmoji(emoji);
    setRecentEmojis((prev) => {
      const next = [emoji, ...prev.filter((e) => e !== emoji)].slice(0, 14);
      try {
        window.localStorage.setItem('sounddeck_recent_emojis', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleNativeInput = (val: string) => {
    setNativeDraft(val);
    if (!val) return;
    // Split grapheme-like emoji clusters safely and pass each character/sequence
    const segmenter =
      typeof Intl !== 'undefined' && 'Segmenter' in Intl
        ? new (Intl as unknown as {
            Segmenter: new (locale: string, opts: { granularity: string }) => {
              segment: (input: string) => Iterable<{ segment: string }>;
            };
          }).Segmenter('en', { granularity: 'grapheme' })
        : null;
    const segments = segmenter ? Array.from(segmenter.segment(val)).map((s) => s.segment) : Array.from(val);
    const lastSeg = segments[segments.length - 1];
    if (lastSeg && lastSeg.trim()) {
      handlePick(lastSeg);
      setNativeDraft('');
    }
  };

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title={buttonLabel}
        aria-label={buttonLabel}
        className={`rounded-lg border border-[#232833] bg-[#0B0D10] hover:bg-[#1B2028] text-slate-300 hover:text-amber-300 transition-colors flex items-center justify-center gap-1 ${
          compact ? 'p-1.5 text-xs' : 'px-2.5 py-1.5 text-xs'
        }`}
      >
        <Smile className="w-3.5 h-3.5 text-amber-400" />
        {!compact && <span className="hidden sm:inline">Emoji</span>}
      </button>

      {open && (
        <div
          style={NATIVE_EMOJI_FONT_STYLE}
          className={`absolute z-50 w-72 sm:w-80 rounded-xl border border-[#2C3342] bg-[#13161B] shadow-2xl p-2.5 space-y-2 ${
            direction === 'up' ? 'bottom-full mb-2' : 'top-full mt-2'
          } ${align === 'right' ? 'right-0' : 'left-0'}`}
        >
          {/* Search + Close + Native OS Keyboard Toggle */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search (fire, mad, skull, love, flags...)"
                className="w-full pl-8 pr-2 py-1.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setShowNativeBox((v) => !v);
                window.setTimeout(() => nativeInputRef.current?.focus(), 20);
              }}
              title="Use Device / OS Native Emoji Keyboard"
              aria-label="Use Device Native Emoji Keyboard"
              className={`p-1.5 rounded-lg border transition-colors ${
                showNativeBox
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'bg-[#0B0D10] border-[#232833] text-slate-300 hover:text-amber-300'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close emoji picker"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {showNativeBox && (
            <div className="rounded-lg bg-[#0B0D10] border border-amber-500/35 p-2 space-y-1">
              <div className="flex items-center justify-between text-[10px] text-amber-300">
                <span>OS Native Emoji Input</span>
                <span className="text-slate-400 font-mono">Win+. / Ctrl+Cmd+Space</span>
              </div>
              <input
                ref={nativeInputRef}
                type="text"
                value={nativeDraft}
                onChange={(e) => handleNativeInput(e.target.value)}
                placeholder="Tap OS emoji key here to insert any native emoji..."
                className="emoji-native w-full px-2.5 py-1.5 rounded bg-[#13161B] border border-[#232833] text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>
          )}

          {/* Category Tabs */}
          {!searchTerm.trim() && (
            <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-[#232833]">
              {EMOJI_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategoryId(cat.id)}
                  title={cat.label}
                  className={`emoji-native px-2 py-1 rounded-lg text-sm transition-colors shrink-0 ${
                    activeCategoryId === cat.id
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'text-slate-300 hover:bg-[#1B2028]'
                  }`}
                >
                  {cat.icon}
                </button>
              ))}
            </div>
          )}

          {/* Recent Row */}
          {!searchTerm.trim() && recentEmojis.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] text-slate-400 px-1">Frequently Used</div>
              <div className="flex items-center gap-1 flex-wrap">
                {recentEmojis.map((em) => (
                  <button
                    key={`recent_${em}`}
                    type="button"
                    onClick={() => handlePick(em)}
                    className="emoji-native w-7 h-7 rounded hover:bg-[#1B2028] flex items-center justify-center text-base transition-transform hover:scale-110"
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Emoji Grid */}
          <div className="max-h-52 overflow-y-auto grid grid-cols-8 gap-1 pt-1">
            {filteredEmojis.length === 0 ? (
              <div className="col-span-8 text-center py-4 text-xs text-slate-400">
                No matching emojis.
              </div>
            ) : (
              filteredEmojis.map((item, idx) => (
                <button
                  key={`${item.char}_${idx}`}
                  type="button"
                  onClick={() => handlePick(item.char)}
                  title={item.keywords}
                  className="emoji-native w-8 h-8 rounded hover:bg-[#1B2028] flex items-center justify-center text-lg transition-transform hover:scale-110"
                >
                  {item.char}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
