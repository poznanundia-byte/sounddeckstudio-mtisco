import { useEffect, useRef, useState } from 'react';
import { Hash, MessageSquare, Send, Trash2, UserCheck, Mic, Globe2, Type, Languages, Phone, Video } from 'lucide-react';
import type { CreatorProfile } from '../../firebase';
import type { SoundDeckSocialMessage } from '../../services/sounddeckSocial';
import { safeApiFetch } from '../../services/apiClient';
import { COMMUNITY_CHAT_ROOMS, formatRelativeTime } from './SoundDeckSocialTypes';
import { SoundDeckEmojiPicker, QUICK_REACTION_EMOJIS } from './SoundDeckEmojiPicker';

interface SoundDeckMessagesViewProps {
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatar?: string;
  creators: CreatorProfile[];
  channelMessages: SoundDeckSocialMessage[];
  dmMessages: SoundDeckSocialMessage[];
  selectedRoomId: string;
  selectedDmTarget: { uid: string; name: string } | null;
  onSelectChannel: (roomId: string) => void;
  onSelectDm: (target: { uid: string; name: string }) => void;
  onSendMessage: (payload: {
    roomId: string;
    roomType: 'channel' | 'dm';
    text: string;
    participants: string[];
    isPublicChannel: boolean;
  }) => Promise<void>;
  onDeleteMessage?: (messageId: string) => Promise<void>;
  onStartCall?: (
    target: { uid: string; name: string; handle?: string; avatar?: string },
    callType: 'audio' | 'video'
  ) => void;
  onRequireAuth: () => void;
}

type ChatFontFamilyId = 'outfit' | 'jakarta' | 'serif' | 'mono';
type ChatFontSizeId = 'md' | 'lg' | 'xl';

const CHAT_FONT_FAMILIES: Array<{
  id: ChatFontFamilyId;
  label: string;
  cssFont: string;
}> = [
  {
    id: 'outfit',
    label: 'Outfit Display',
    cssFont: '"Outfit", "DM Sans", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif',
  },
  {
    id: 'jakarta',
    label: 'Modern Sans',
    cssFont: '"Plus Jakarta Sans", "DM Sans", system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif',
  },
  {
    id: 'serif',
    label: 'Editorial Serif',
    cssFont: 'Georgia, "Source Serif 4", Cambria, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", serif',
  },
  {
    id: 'mono',
    label: 'Studio Mono',
    cssFont: '"JetBrains Mono", ui-monospace, monospace, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"',
  },
];

const CHAT_FONT_SIZE_CLASSES: Record<ChatFontSizeId, { label: string; textClass: string; inputClass: string }> = {
  md: { label: '14px', textClass: 'text-[14px] leading-relaxed', inputClass: 'text-[14px]' },
  lg: { label: '16px', textClass: 'text-[16px] leading-relaxed', inputClass: 'text-[16px]' },
  xl: { label: '18px', textClass: 'text-[18px] leading-relaxed', inputClass: 'text-[18px]' },
};

const GLOBAL_LANGUAGES: Array<{
  code: string;
  label: string;
  flag: string;
  dir: 'ltr' | 'rtl';
  placeholder: string;
  phrases: string[];
}> = [
  {
    code: 'en',
    label: 'English',
    flag: '🌍',
    dir: 'ltr',
    placeholder: 'Type your message in any language...',
    phrases: ['🔥 Fire mix!', 'Respect 🙌', 'Drop the stem! 🎧'],
  },
  {
    code: 'sw',
    label: 'Kiswahili',
    flag: '🇰🇪',
    dir: 'ltr',
    placeholder: 'Andika ujumbe wako hapa...',
    phrases: ['Habari yako! 👋', 'Hii beat ni kali sana 🔥', 'Tuingie studio 🎧'],
  },
  {
    code: 'es',
    label: 'Español',
    flag: '🇪🇸',
    dir: 'ltr',
    placeholder: 'Escribe tu mensaje aquí...',
    phrases: ['¡Qué temazo! 🔥', '¡Saludos desde el estudio! 🙌', '¿Colaboramos? 🎤'],
  },
  {
    code: 'fr',
    label: 'Français',
    flag: '🇫🇷',
    dir: 'ltr',
    placeholder: 'Écrivez votre message ici...',
    phrases: ['Incroyable ce son ! 🔥', 'On collabore ? 🎧', 'Force à toi 💪'],
  },
  {
    code: 'ar',
    label: 'العربية',
    flag: '🇸🇦',
    dir: 'rtl',
    placeholder: 'اكتب رسالتك هنا بأي لغة...',
    phrases: ['مرحباً بالجميع! 👋', 'الإيقاع رهيب جداً 🔥', 'لنتعاون معاً 🎧'],
  },
  {
    code: 'pt',
    label: 'Português',
    flag: '🇧🇷',
    dir: 'ltr',
    placeholder: 'Escreva sua mensagem aqui...',
    phrases: ['Som pesado! 🔥', 'Bora fazer um feat? 🎤', 'Salve! 🙌'],
  },
  {
    code: 'hi',
    label: 'हिन्दी',
    flag: '🇮🇳',
    dir: 'ltr',
    placeholder: 'अपना संदेश यहाँ लिखें...',
    phrases: ['नमस्ते! 👋', 'कमाल की बीट है 🔥', 'चलो साथ में बनाते हैं 🎵'],
  },
  {
    code: 'zh',
    label: '中文',
    flag: '🇨🇳',
    dir: 'ltr',
    placeholder: '在这里输入你的消息...',
    phrases: ['太炸了！🔥', '节奏超稳 🎧', '一起来合作吧 🙌'],
  },
  {
    code: 'ja',
    label: '日本語',
    flag: '🇯🇵',
    dir: 'ltr',
    placeholder: 'ここにメッセージを入力...',
    phrases: ['最高のトラック！🔥', 'コラボしよう！🎧', 'ヤバい！⚡'],
  },
  {
    code: 'ko',
    label: '한국어',
    flag: '🇰🇷',
    dir: 'ltr',
    placeholder: '여기에 메시지를 입력하세요...',
    phrases: ['비트 미쳤다! 🔥', '같이 작업해요 🎧', '대박! 🙌'],
  },
  {
    code: 'de',
    label: 'Deutsch',
    flag: '🇩🇪',
    dir: 'ltr',
    placeholder: 'Schreibe deine Nachricht hier...',
    phrases: ['Krasses Brett! 🔥', 'Lass zusammen produzieren 🎛️', 'Respekt! 🙌'],
  },
  {
    code: 'tr',
    label: 'Türkçe',
    flag: '🇹🇷',
    dir: 'ltr',
    placeholder: 'Mesajını buraya yaz...',
    phrases: ['Efsane beat! 🔥', 'Selamlar herkese 👋', 'Beraber çalışalım mı? 🎧'],
  },
];

export function buildDmRoomId(uidA: string, uidB: string): string {
  const cleanA = uidA.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 50);
  const cleanB = uidB.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 50);
  const sorted = [cleanA, cleanB].sort();
  return `dm_${sorted[0]}_${sorted[1]}`.slice(0, 128);
}

export function SoundDeckMessagesView({
  currentUserId,
  creators,
  channelMessages,
  dmMessages,
  selectedRoomId,
  selectedDmTarget,
  onSelectChannel,
  onSelectDm,
  onSendMessage,
  onDeleteMessage,
  onStartCall,
  onRequireAuth,
}: SoundDeckMessagesViewProps) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const [fontFamilyId, setFontFamilyId] = useState<ChatFontFamilyId>(() => {
    try {
      const saved = window.localStorage.getItem('sounddeck_chat_font_family');
      if (saved && ['outfit', 'jakarta', 'serif', 'mono'].includes(saved)) {
        return saved as ChatFontFamilyId;
      }
    } catch {
      // ignore storage errors
    }
    return 'outfit';
  });

  const [fontSizeId, setFontSizeId] = useState<ChatFontSizeId>(() => {
    try {
      const saved = window.localStorage.getItem('sounddeck_chat_font_size');
      if (saved && ['md', 'lg', 'xl'].includes(saved)) {
        return saved as ChatFontSizeId;
      }
    } catch {
      // ignore storage errors
    }
    return 'lg';
  });

  const [langCode, setLangCode] = useState<string>(() => {
    try {
      return window.localStorage.getItem('sounddeck_chat_lang') || 'en';
    } catch {
      return 'en';
    }
  });

  const [translatedMap, setTranslatedMap] = useState<Record<string, string>>({});
  const [translatingIds, setTranslatingIds] = useState<Record<string, boolean>>({});

  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const activeFont =
    CHAT_FONT_FAMILIES.find((f) => f.id === fontFamilyId) || CHAT_FONT_FAMILIES[0];
  const activeSize = CHAT_FONT_SIZE_CLASSES[fontSizeId] || CHAT_FONT_SIZE_CLASSES.lg;
  const activeLang =
    GLOBAL_LANGUAGES.find((l) => l.code === langCode) || GLOBAL_LANGUAGES[0];

  const activeChannel =
    COMMUNITY_CHAT_ROOMS.find((r) => r.id === selectedRoomId) || COMMUNITY_CHAT_ROOMS[0];
  const activeDmRoomId =
    selectedDmTarget && currentUserId ? buildDmRoomId(currentUserId, selectedDmTarget.uid) : null;

  const visibleMessages = activeDmRoomId
    ? dmMessages.filter((m) => m.roomId === activeDmRoomId)
    : channelMessages.filter((m) => m.roomId === activeChannel.id);

  useEffect(() => {
    if (listScrollRef.current) {
      listScrollRef.current.scrollTop = listScrollRef.current.scrollHeight;
    }
  }, [visibleMessages.length, activeChannel.id, activeDmRoomId]);

  const handleChangeFontFamily = (next: ChatFontFamilyId) => {
    setFontFamilyId(next);
    try {
      window.localStorage.setItem('sounddeck_chat_font_family', next);
    } catch {
      // ignore
    }
  };

  const handleChangeFontSize = (next: ChatFontSizeId) => {
    setFontSizeId(next);
    try {
      window.localStorage.setItem('sounddeck_chat_font_size', next);
    } catch {
      // ignore
    }
  };

  const handleChangeLang = (next: string) => {
    setLangCode(next);
    try {
      window.localStorage.setItem('sounddeck_chat_lang', next);
    } catch {
      // ignore
    }
  };

  const handleTranslateMessage = async (msg: SoundDeckSocialMessage) => {
    if (translatedMap[msg.id]) {
      setTranslatedMap((prev) => {
        const next = { ...prev };
        delete next[msg.id];
        return next;
      });
      return;
    }
    setTranslatingIds((prev) => ({ ...prev, [msg.id]: true }));
    try {
      const res = await safeApiFetch<{ reply?: string; error?: string }>('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [
            {
              role: 'user',
              text: `Translate the following social chat message naturally into ${activeLang.label}. Preserve emojis and slang tone accurately. Reply ONLY with the translated text:\n\n"${msg.text}"`,
            },
          ],
          languagePreference: activeLang.label,
        }),
      });
      const translated = res.data?.reply?.trim();
      setTranslatedMap((prev) => ({
        ...prev,
        [msg.id]:
          translated ||
          `[${activeLang.label}]: ${msg.text}`,
      }));
    } catch {
      setTranslatedMap((prev) => ({
        ...prev,
        [msg.id]: `[${activeLang.label}]: ${msg.text}`,
      }));
    } finally {
      setTranslatingIds((prev) => ({ ...prev, [msg.id]: false }));
    }
  };

  const dmContacts = (() => {
    const base = creators.filter((c) => c.uid !== currentUserId);
    if (
      selectedDmTarget &&
      selectedDmTarget.uid !== currentUserId &&
      !base.some((c) => c.uid === selectedDmTarget.uid)
    ) {
      return [
        {
          uid: selectedDmTarget.uid,
          displayName: selectedDmTarget.name,
          role: 'creator' as const,
        },
        ...base,
      ];
    }
    return base;
  })();

  const handleSend = async (overrideText?: string) => {
    if (!currentUserId) {
      onRequireAuth();
      return;
    }
    const clean = (overrideText ?? draft).trim();
    if (!clean) return;
    setSending(true);
    try {
      if (selectedDmTarget && activeDmRoomId) {
        await onSendMessage({
          roomId: activeDmRoomId,
          roomType: 'dm',
          text: clean,
          participants: [currentUserId, selectedDmTarget.uid],
          isPublicChannel: false,
        });
      } else {
        await onSendMessage({
          roomId: activeChannel.id,
          roomType: 'channel',
          text: clean,
          participants: [],
          isPublicChannel: true,
        });
      }
      if (!overrideText) setDraft('');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#232833] bg-[#13161B] overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[580px]">
      {/* Left Room & DM Sidebar */}
      <aside className="md:col-span-4 border-b md:border-b-0 md:border-r border-[#232833] bg-[#0F1216] p-3.5 space-y-5">
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-slate-400 px-2">Community Channels</div>
          <div className="space-y-1">
            {COMMUNITY_CHAT_ROOMS.map((room) => {
              const active = !selectedDmTarget && activeChannel.id === room.id;
              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => onSelectChannel(room.id)}
                  className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                    active
                      ? 'bg-amber-500/15 text-amber-300 font-semibold'
                      : 'text-slate-300 hover:bg-[#1B2028]'
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Hash className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                    <span className="truncate">{room.name}</span>
                  </span>
                  <span className="text-[11px] text-slate-500 shrink-0">{room.category}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-slate-400 px-2">Direct Messages</div>
          {dmContacts.length === 0 ? (
            <p className="text-xs text-slate-500 px-2">
              Creator profiles appear here once members join SoundDeck Social.
            </p>
          ) : (
            <div className="space-y-1 max-h-60 overflow-y-auto">
              {dmContacts.map((person) => {
                const active = selectedDmTarget?.uid === person.uid;
                return (
                  <button
                    key={person.uid}
                    type="button"
                    onClick={() => {
                      if (!currentUserId) {
                        onRequireAuth();
                        return;
                      }
                      onSelectDm({ uid: person.uid, name: person.displayName });
                    }}
                    className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center gap-2.5 text-xs transition-colors ${
                      active
                        ? 'bg-amber-500/15 text-amber-300 font-semibold'
                        : 'text-slate-300 hover:bg-[#1B2028]'
                    }`}
                  >
                    <div className="w-6 h-6 rounded-full bg-[#1B2028] border border-[#2C3342] overflow-hidden flex items-center justify-center text-[11px] font-semibold text-amber-300 shrink-0">
                      {person.avatarUrl ? (
                        <img
                          src={person.avatarUrl}
                          alt={person.displayName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        person.displayName.slice(0, 1).toUpperCase()
                      )}
                    </div>
                    <span className="truncate flex-1">{person.displayName}</span>
                    <span className="text-[10px] text-slate-500 capitalize shrink-0">
                      {person.role}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Main Chat Pane */}
      <div className="md:col-span-8 flex flex-col justify-between bg-[#13161B]">
        {/* Chat Header + Typography & Global Language Toolbar */}
        <div className="px-4 py-3 border-b border-[#232833] space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                {selectedDmTarget ? (
                  <>
                    <UserCheck className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="truncate">{selectedDmTarget.name}</span>
                  </>
                ) : (
                  <>
                    <Hash className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="truncate">{activeChannel.name}</span>
                  </>
                )}
              </div>
              <p className="text-xs text-slate-400 truncate">
                {selectedDmTarget
                  ? 'Private 1-on-1 chat · Voice & Video Calling ready'
                  : activeChannel.topic}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {selectedDmTarget && onStartCall && (() => {
                const targetProfile = dmContacts.find((c) => c.uid === selectedDmTarget.uid);
                const callTarget = {
                  uid: selectedDmTarget.uid,
                  name: selectedDmTarget.name,
                  handle: targetProfile?.buyMeSodaHandle ? `@${targetProfile.buyMeSodaHandle}` : undefined,
                  avatar: targetProfile?.avatarUrl,
                };
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (!currentUserId) {
                          onRequireAuth();
                          return;
                        }
                        onStartCall(callTarget, 'audio');
                      }}
                      aria-label={`Audio call ${selectedDmTarget.name}`}
                      title={`WhatsApp-style Voice Call with ${selectedDmTarget.name}`}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Call</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!currentUserId) {
                          onRequireAuth();
                          return;
                        }
                        onStartCall(callTarget, 'video');
                      }}
                      aria-label={`Video call ${selectedDmTarget.name}`}
                      title={`WhatsApp-style Video Call with ${selectedDmTarget.name}`}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Video</span>
                    </button>
                  </>
                );
              })()}
              <span className="text-xs text-slate-400 tabular-nums shrink-0 pl-1">
                {visibleMessages.length} msgs
              </span>
            </div>
          </div>

          {/* Font Family, Font Size & Global World Language Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1E232D]">
            <div className="flex items-center gap-1.5 flex-wrap">
              <label className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-[11px] text-slate-300">
                <Globe2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <select
                  value={langCode}
                  onChange={(e) => handleChangeLang(e.target.value)}
                  aria-label="Select chat language"
                  className="emoji-native bg-transparent text-xs text-slate-100 focus:outline-none"
                >
                  {GLOBAL_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code} className="bg-[#13161B] text-slate-100">
                      {l.flag} {l.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#0B0D10] border border-[#232833] text-[11px] text-slate-300">
                <Type className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <select
                  value={fontFamilyId}
                  onChange={(e) => handleChangeFontFamily(e.target.value as ChatFontFamilyId)}
                  aria-label="Select chat font style"
                  className="bg-transparent text-xs text-slate-100 focus:outline-none"
                >
                  {CHAT_FONT_FAMILIES.map((f) => (
                    <option key={f.id} value={f.id} className="bg-[#13161B] text-slate-100">
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center gap-1 bg-[#0B0D10] p-0.5 rounded-lg border border-[#232833]">
              {(['md', 'lg', 'xl'] as ChatFontSizeId[]).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => handleChangeFontSize(sz)}
                  className={`px-2 py-1 rounded text-[11px] font-semibold tabular-nums transition-colors ${
                    fontSizeId === sz
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title={`Font size ${CHAT_FONT_SIZE_CLASSES[sz].label}`}
                >
                  {CHAT_FONT_SIZE_CLASSES[sz].label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Message List */}
        <div
          ref={listScrollRef}
          style={{ fontFamily: activeFont.cssFont }}
          className="flex-1 p-4 space-y-3.5 overflow-y-auto max-h-[410px]"
        >
          {!currentUserId && (
            <div className="rounded-lg border border-[#232833] bg-[#0B0D10] p-3 flex items-center justify-between gap-2 text-xs text-slate-300">
              <span>Sign in with Google to send messages and view private DMs.</span>
              <button
                type="button"
                onClick={onRequireAuth}
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-semibold whitespace-nowrap"
              >
                Sign In
              </button>
            </div>
          )}

          {visibleMessages.length === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center text-center text-slate-500 gap-2">
              <MessageSquare className="w-6 h-6 text-slate-600" />
              <p className="text-sm">
                {selectedDmTarget
                  ? `Start a conversation with ${selectedDmTarget.name}.`
                  : `Be the first to post in #${activeChannel.name}.`}
              </p>
            </div>
          ) : (
            visibleMessages.map((msg) => {
              const isMine = currentUserId === msg.senderId;
              const isSeed = msg.id.startsWith('seed_');
              const translatedText = translatedMap[msg.id];
              const isTranslating = Boolean(translatingIds[msg.id]);

              return (
                <div
                  key={msg.id}
                  className={`flex items-start gap-2.5 ${isMine ? 'justify-end' : 'justify-start'}`}
                >
                  {!isMine && (
                    <div className="w-8 h-8 rounded-full bg-[#0B0D10] border border-[#2C3342] overflow-hidden flex items-center justify-center text-xs font-semibold text-amber-300 shrink-0 mt-0.5">
                      {msg.senderAvatar ? (
                        <img
                          src={msg.senderAvatar}
                          alt={msg.senderName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        msg.senderName.slice(0, 1).toUpperCase()
                      )}
                    </div>
                  )}
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 space-y-1.5 border ${
                      isMine
                        ? 'bg-amber-500/15 border-amber-500/35 text-slate-100'
                        : 'bg-[#0B0D10] border-[#232833] text-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="font-semibold text-slate-200">{msg.senderName}</span>
                      <div className="flex items-center gap-2.5 text-slate-400">
                        <span>{formatRelativeTime(msg.createdAtMs)}</span>
                        <button
                          type="button"
                          disabled={isTranslating}
                          onClick={() => void handleTranslateMessage(msg)}
                          className="hover:text-amber-300 transition-colors flex items-center gap-1"
                          title={`Translate to ${activeLang.label}`}
                        >
                          <Languages className="w-3 h-3" />
                          <span>
                            {isTranslating
                              ? '...'
                              : translatedText
                              ? 'Original'
                              : activeLang.code.toUpperCase()}
                          </span>
                        </button>
                        {!isMine && (
                          <button
                            type="button"
                            onClick={() => {
                              setDraft((prev) => `@${msg.senderName.split(' ')[0]} ${prev}`);
                              inputRef.current?.focus();
                            }}
                            className="hover:text-amber-300 transition-colors"
                            title={`Reply to ${msg.senderName}`}
                          >
                            Reply
                          </button>
                        )}
                        {isMine && !isSeed && onDeleteMessage && (
                          <button
                            type="button"
                            onClick={() => void onDeleteMessage(msg.id)}
                            aria-label="Delete message"
                            className="hover:text-rose-400 transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p
                      dir="auto"
                      className={`emoji-native whitespace-pre-wrap break-words ${activeSize.textClass}`}
                    >
                      {translatedText || msg.text}
                    </p>

                    {!isMine && currentUserId && (
                      <div className="flex items-center gap-1 pt-0.5 flex-wrap">
                        {QUICK_REACTION_EMOJIS.slice(0, 8).map((em) => (
                          <button
                            key={em}
                            type="button"
                            disabled={sending}
                            onClick={() =>
                              void handleSend(`${em} (to ${msg.senderName}: "${msg.text.slice(0, 32)}")`)
                            }
                            className="emoji-native px-1.5 py-0.5 rounded bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs transition-transform active:scale-110"
                            title={`React ${em} to ${msg.senderName}`}
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Global Language Quick Phrases + Rich Emoji Strip + Compose Bar */}
        <div className="p-3 border-t border-[#232833] bg-[#0F1216] space-y-2.5">
          {/* Quick Global Phrases in Selected Language */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <span className="text-[11px] font-medium text-amber-400 shrink-0">
              {activeLang.flag} {activeLang.label}:
            </span>
            {activeLang.phrases.map((phrase) => (
              <button
                key={phrase}
                type="button"
                dir={activeLang.dir}
                onClick={() => {
                  setDraft((prev) => (prev ? `${prev} ${phrase}` : phrase));
                  inputRef.current?.focus();
                }}
                className="emoji-native px-2.5 py-1 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-200 whitespace-nowrap shrink-0 transition-colors"
              >
                {phrase}
              </button>
            ))}
          </div>

          {/* Expressive / Savage / Reaction Quick Emoji Strip */}
          <div className="flex items-center justify-between gap-2 overflow-x-auto pb-0.5 no-scrollbar">
            <div className="flex items-center gap-1">
              {QUICK_REACTION_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    setDraft((prev) => `${prev}${em}`);
                    inputRef.current?.focus();
                  }}
                  className="emoji-native px-2 py-1 rounded-md bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-base transition-transform active:scale-110 shrink-0"
                  title={`Insert ${em}`}
                >
                  {em}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setDraft((prev) =>
                  prev.includes('🎙️ [Voice Check')
                    ? prev
                    : `${prev ? `${prev} ` : ''}🎙️ [Studio Voice Check — Ready to jam!]`
                )
              }
              className="px-2.5 py-1 rounded-md bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-[11px] font-medium text-emerald-300 flex items-center gap-1 shrink-0"
              title="Insert quick studio voice check tag"
            >
              <Mic className="w-3 h-3" />
              <span>Voice Check</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <SoundDeckEmojiPicker
              align="left"
              direction="up"
              buttonLabel="Browse all emojis & reactions"
              onSelectEmoji={(em) => {
                setDraft((prev) => `${prev}${em}`);
                inputRef.current?.focus();
              }}
            />
            <input
              ref={inputRef}
              type="text"
              lang={activeLang.code}
              dir="auto"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSend();
              }}
              maxLength={1200}
              style={{ fontFamily: activeFont.cssFont }}
              placeholder={
                selectedDmTarget
                  ? `${activeLang.flag} Message ${selectedDmTarget.name}...`
                  : `${activeLang.flag} ${activeLang.placeholder}`
              }
              className={`emoji-native flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0B0D10] border border-[#232833] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60 ${activeSize.inputClass}`}
            />
            <button
              type="button"
              disabled={sending || !draft.trim()}
              onClick={() => void handleSend()}
              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              <span>Send</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
