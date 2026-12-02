import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileAudio,
  FileText,
  Gamepad2,
  Globe,
  Image as ImageIcon,
  ListTodo,
  Maximize2,
  Music2,
  Paperclip,
  Plus,
  Send,
  Sparkles,
  Square,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AI_SYNC_EVENT,
  MAX_ATTACHMENT_BYTES,
  PERSONA_OPTIONS,
  createFreshThread,
  detectStudioActions,
  emitAiSync,
  fileToBase64,
  formatInlineMarkdown,
  persistActiveThreadId,
  persistStoredPrefs,
  persistStoredThreads,
  readStoredActiveThreadId,
  readStoredPrefs,
  readStoredThreads,
  requestOpenStudioAiDrawer,
  streamSyncedAiReply,
  type AiSyncEventDetail,
  type ChatAttachment,
  type ChatMessage,
  type ChatPersona,
  type ChatPrefs,
  type ChatThread,
  type StudioTabId,
} from '../services/studioAiSync';

interface GlobalAiChatBoxProps {
  activeTab: StudioTabId;
  bpm: number;
  beatSignature?: string;
  activeTrackTitle: string;
  projectCount?: number;
  creatorName?: string;
  creatorRole?: string;
  nowPlayingTitle?: string;
  onApplyBpm?: (nextBpm: number) => void;
  onNavigateTab?: (tab: StudioTabId) => void;
}

const COMPONENT_SOURCE_ID = 'global_inline_ai_chatbox';

function InlineFormattedMessage({
  text,
  onCopyBlock,
}: {
  text: string;
  onCopyBlock: (codeText: string) => void;
}) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const segments = text.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-slate-200 break-words">
      {segments.map((seg, segIdx) => {
        if (seg.startsWith('```') && seg.endsWith('```')) {
          const inner = seg.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, '').trim();
          return (
            <div
              key={`code_${segIdx}`}
              className="rounded-lg bg-[#0B0D10] border border-[#2A313E] overflow-hidden my-1.5"
            >
              <div className="px-2.5 py-1 bg-[#161A22] border-b border-[#232833] flex items-center justify-between">
                <span className="text-[10px] font-mono text-slate-400">Snippet</span>
                <button
                  type="button"
                  onClick={() => {
                    onCopyBlock(inner);
                    setCopiedIdx(segIdx);
                    window.setTimeout(() => setCopiedIdx(null), 1500);
                  }}
                  className="inline-flex items-center gap-1 text-[10px] text-amber-300 hover:text-amber-200"
                >
                  {copiedIdx === segIdx ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="p-2.5 overflow-x-auto font-mono text-[11px] text-slate-200 whitespace-pre-wrap">
                {inner}
              </pre>
            </div>
          );
        }

        const lines = seg.split('\n');
        return (
          <div key={`txt_${segIdx}`} className="space-y-1">
            {lines.map((rawLine, lineIdx) => {
              const trimmed = rawLine.trim();
              if (!trimmed) return <div key={`sp_${lineIdx}`} className="h-0.5" />;

              if (/^#{1,3}\s+/.test(trimmed)) {
                return (
                  <h4 key={`h_${lineIdx}`} className="font-semibold text-amber-300 text-[13px] pt-1">
                    {formatInlineMarkdown(trimmed.replace(/^#{1,3}\s+/, ''), `h_${segIdx}_${lineIdx}`)}
                  </h4>
                );
              }
              if (/^[-*]\s+/.test(trimmed)) {
                return (
                  <div key={`li_${lineIdx}`} className="flex items-start gap-2 pl-1">
                    <span className="text-amber-400 select-none mt-0.5">•</span>
                    <div className="flex-1">
                      {formatInlineMarkdown(trimmed.replace(/^[-*]\s+/, ''), `li_${segIdx}_${lineIdx}`)}
                    </div>
                  </div>
                );
              }
              const numMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
              if (numMatch) {
                return (
                  <div key={`ol_${lineIdx}`} className="flex items-start gap-2 pl-1">
                    <span className="font-mono text-amber-400 tabular-nums shrink-0">
                      {numMatch[1]}
                    </span>
                    <div className="flex-1">
                      {formatInlineMarkdown(numMatch[2], `ol_${segIdx}_${lineIdx}`)}
                    </div>
                  </div>
                );
              }
              return <p key={`p_${lineIdx}`}>{formatInlineMarkdown(rawLine, `p_${segIdx}_${lineIdx}`)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
}

export function GlobalAiChatBox({
  activeTab,
  bpm,
  beatSignature = '4/4',
  activeTrackTitle,
  projectCount = 0,
  creatorName,
  creatorRole,
  nowPlayingTitle,
  onApplyBpm,
  onNavigateTab,
}: GlobalAiChatBoxProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [prefs, setPrefs] = useState<ChatPrefs>(() => readStoredPrefs());
  const [threads, setThreads] = useState<ChatThread[]>(() =>
    readStoredThreads(bpm, activeTrackTitle)
  );
  const [activeThreadId, setActiveThreadId] = useState<string>(() =>
    readStoredActiveThreadId(readStoredThreads(bpm, activeTrackTitle)[0]?.id || '')
  );

  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [keyGuideUrl, setKeyGuideUrl] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const skipNextBroadcastRef = useRef(false);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || threads[0],
    [threads, activeThreadId]
  );

  useEffect(() => {
    if (activeThread && activeThread.id !== activeThreadId) {
      setActiveThreadId(activeThread.id);
    }
  }, [activeThread, activeThreadId]);

  // Listen for live sync updates from StudioChatBot floating drawer
  useEffect(() => {
    const handleSync = (ev: Event) => {
      const custom = ev as CustomEvent<AiSyncEventDetail>;
      if (!custom.detail || custom.detail.sourceId === COMPONENT_SOURCE_ID) return;
      skipNextBroadcastRef.current = true;
      setThreads(custom.detail.threads);
      setActiveThreadId(custom.detail.activeThreadId);
      setPrefs(custom.detail.prefs);
    };
    window.addEventListener(AI_SYNC_EVENT, handleSync);
    return () => window.removeEventListener(AI_SYNC_EVENT, handleSync);
  }, []);

  // Persist & broadcast changes to StudioChatBot
  useEffect(() => {
    persistStoredThreads(threads);
    persistStoredPrefs(prefs);
    persistActiveThreadId(activeThreadId);

    if (skipNextBroadcastRef.current) {
      skipNextBroadcastRef.current = false;
      return;
    }
    emitAiSync({
      sourceId: COMPONENT_SOURCE_ID,
      threads,
      activeThreadId,
      prefs,
    });
  }, [threads, prefs, activeThreadId]);

  useEffect(() => {
    if (scrollRef.current && !collapsed) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activeThread?.messages, collapsed, streamingMsgId]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  if (!activeThread) return null;

  const messages = activeThread.messages;
  const activePersonaInfo =
    PERSONA_OPTIONS.find((p) => p.id === prefs.persona) || PERSONA_OPTIONS[0];

  const updateThreadMessages = (
    threadId: string,
    updater: (prev: ChatMessage[]) => ChatMessage[],
    newTitle?: string
  ) => {
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              title: newTitle || t.title,
              persona: prefs.persona,
              updatedAt: Date.now(),
              messages: updater(t.messages),
            }
          : t
      )
    );
  };

  const handleStopGenerating = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setSending(false);
    setStreamingMsgId(null);
  };

  const handleSpeakMessage = (msg: ChatMessage) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    if (speakingMsgId === msg.id) {
      setSpeakingMsgId(null);
      return;
    }
    setSpeakingMsgId(msg.id);
    const clean = msg.text
      .replace(/```[\s\S]*?```/g, ' Code snippet omitted. ')
      .replace(/[#*_`>]/g, '')
      .slice(0, 1400);
    const utter = new SpeechSynthesisUtterance(clean);
    utter.onend = () => setSpeakingMsgId(null);
    utter.onerror = () => setSpeakingMsgId(null);
    window.speechSynthesis.speak(utter);
  };

  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setErrorMsg(null);
    const added: ChatAttachment[] = [];
    for (const file of files.slice(0, 3)) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setErrorMsg(`"${file.name}" exceeds 6 MB limit.`);
        continue;
      }
      try {
        const dataBase64 = await fileToBase64(file);
        added.push({
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          name: file.name,
          mimeType: file.type || 'text/plain',
          sizeBytes: file.size,
          dataBase64,
        });
      } catch {
        setErrorMsg(`Could not read "${file.name}".`);
      }
    }
    if (added.length > 0) {
      setPendingAttachments((prev) => [...prev, ...added].slice(0, 4));
    }
  };

  const handleSendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    const attsToSend = overrideText ? [] : pendingAttachments;
    if ((!text && attsToSend.length === 0) || sending) return;

    setCollapsed(false);
    setErrorMsg(null);

    const isFirstUserMessage = !messages.some((m) => m.role === 'user');
    const autoTitle = isFirstUserMessage
      ? (text || attsToSend[0]?.name || 'Global AI Session').slice(0, 42)
      : undefined;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: text || `Analyze ${attsToSend.map((a) => a.name).join(', ')}`,
      createdAt: Date.now(),
      attachments: attsToSend.length > 0 ? attsToSend : undefined,
    };

    const nextThreadMessages = [...messages, userMsg];
    const assistantMsgId = `m_${Date.now()}`;
    setStreamingMsgId(assistantMsgId);
    setSending(true);

    updateThreadMessages(
      activeThread.id,
      () => [
        ...nextThreadMessages,
        {
          id: assistantMsgId,
          role: 'model',
          text: '',
          createdAt: Date.now(),
        },
      ],
      autoTitle
    );

    if (!overrideText) {
      setInputText('');
      setPendingAttachments([]);
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const outcome = await streamSyncedAiReply({
        threadMessages: nextThreadMessages,
        prefs,
        studioContext: {
          activeTab,
          bpm,
          beatSignature,
          activeTrackTitle,
          projectCount,
          creatorName,
          creatorRole,
          nowPlayingTitle,
        },
        signal: controller.signal,
        onMeta: (parsed) => {
          updateThreadMessages(activeThread.id, (prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    modelUsed: parsed.modelUsed,
                    fallbackNote: parsed.fallbackUsed
                      ? `Auto-switched from ${parsed.fallbackFrom} to ${parsed.modelUsed}`
                      : undefined,
                  }
                : m
            )
          );
        },
        onChunk: (delta) => {
          updateThreadMessages(activeThread.id, (prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, text: m.text + delta } : m))
          );
        },
        onDone: (parsed) => {
          updateThreadMessages(activeThread.id, (prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    modelUsed: parsed.modelUsed || m.modelUsed,
                    sources: parsed.sources || [],
                    fallbackNote: parsed.fallbackUsed
                      ? `Auto-switched from ${parsed.fallbackFrom} to ${parsed.modelUsed}`
                      : m.fallbackNote,
                  }
                : m
            )
          );
        },
        onConfigIssue: (info) => {
          if (info.freeKeyGuideUrl) setKeyGuideUrl(info.freeKeyGuideUrl);
        },
      });

      if (outcome.kind === 'fallback') {
        updateThreadMessages(activeThread.id, (prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  text: outcome.reply,
                  modelUsed: outcome.modelUsed,
                  sources: outcome.sources,
                  fallbackNote: outcome.fallbackNote,
                }
              : m
          )
        );
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        updateThreadMessages(activeThread.id, (prev) =>
          prev.map((m) =>
            m.id === assistantMsgId && !m.text.trim()
              ? { ...m, text: '*(Generation stopped)*' }
              : m
          )
        );
      } else {
        updateThreadMessages(activeThread.id, (prev) => prev.filter((m) => m.id !== assistantMsgId));
        setErrorMsg(err instanceof Error ? err.message : 'Assistant request failed.');
      }
    } finally {
      abortControllerRef.current = null;
      setSending(false);
      setStreamingMsgId(null);
    }
  };

  const handleNewThread = () => {
    if (sending) handleStopGenerating();
    const fresh = createFreshThread(prefs.persona, bpm, activeTrackTitle);
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setErrorMsg(null);
  };

  return (
    <section
      aria-label="Global AI Chatbox synced with Studio AI Assistant"
      className="rounded-xl bg-[#13161B] border border-[#232833] overflow-hidden"
    >
      {/* Header Strip */}
      <div className="px-4 py-3 bg-[#0B0D10] border-b border-[#232833] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-amber-400" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display text-sm sm:text-base font-bold text-slate-100 truncate">
                Global AI Assistant Chatbox
              </h3>
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-semibold text-emerald-300">
                Synced with Studio AI Assistant
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              Ask about anything globally — daily tasks, how to make Reels, video games, coding, or studio production ({activeThread.title})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={prefs.persona}
            onChange={(e) =>
              setPrefs((prev) => ({ ...prev, persona: e.target.value as ChatPersona }))
            }
            aria-label="Assistant mode"
            className="px-2.5 py-1.5 rounded-lg bg-[#13161B] border border-[#232833] text-xs text-slate-200 focus:outline-none focus:border-amber-500"
          >
            {PERSONA_OPTIONS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              setPrefs((prev) => ({ ...prev, enableWebSearch: !prev.enableWebSearch }))
            }
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-colors ${
              prefs.enableWebSearch
                ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                : 'bg-[#13161B] border-[#232833] text-slate-400 hover:text-slate-200'
            }`}
            title="Toggle real-time web lookup"
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Web Search</span>
          </button>

          <button
            type="button"
            onClick={handleNewThread}
            className="px-2.5 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-300 hover:text-amber-300 flex items-center gap-1"
            title="Start a new synced session"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New</span>
          </button>

          <button
            type="button"
            onClick={requestOpenStudioAiDrawer}
            className="px-2.5 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs text-amber-300 flex items-center gap-1"
            title="Open synced Studio AI Assistant Drawer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Sync Drawer</span>
          </button>

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
            className="px-2.5 py-1.5 rounded-lg bg-[#13161B] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-300 flex items-center gap-1"
          >
            {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{collapsed ? 'Open' : 'Minimize'}</span>
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-4 space-y-3">
          {/* Global Topic Starters */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              disabled={sending}
              onClick={() =>
                void handleSendMessage(
                  'Show me step-by-step how to film, edit with CapCut effects, and post an engaging Reel.'
                )
              }
              className="px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Video className="w-3.5 h-3.5 text-amber-400" />
              <span>How to Make Reels</span>
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() =>
                void handleSendMessage(
                  'Help me improve at video games: explain pro settings, sensitivity tuning, movement, and winning match strategies.'
                )
              }
              className="px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Gamepad2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Video Game Coach</span>
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() =>
                void handleSendMessage(
                  'Help me plan my daily tasks, focus blocks, or debug a tricky problem step by step.'
                )
              }
              className="px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <ListTodo className="w-3.5 h-3.5 text-sky-400" />
              <span>Tasks &amp; Coding</span>
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() =>
                void handleSendMessage(
                  `Give me a creative production, vocal clarity, and rollout tip for "${activeTrackTitle}" at ${bpm} BPM.`
                )
              }
              className="px-3 py-1.5 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-xs text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Music2 className="w-3.5 h-3.5 text-rose-400" />
              <span>Studio Mix &amp; Beats</span>
            </button>
          </div>

          {/* Synced Conversation Stream */}
          <div
            ref={scrollRef}
            className="rounded-xl bg-[#0B0D10] border border-[#232833] p-3.5 space-y-3 max-h-[320px] overflow-y-auto"
          >
            {messages.map((msg) => {
              const actions =
                msg.role === 'model' && msg.text && streamingMsgId !== msg.id
                  ? detectStudioActions(msg.text, bpm, activeTab)
                  : { bpms: [], tabs: [] };

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] sm:max-w-[82%] rounded-xl px-3.5 py-2.5 ${
                      msg.role === 'user'
                        ? 'bg-amber-500 text-slate-950 font-medium text-xs leading-relaxed whitespace-pre-wrap'
                        : 'bg-[#13161B] border border-[#232833]'
                    }`}
                  >
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {msg.attachments.map((att) => (
                          <span
                            key={att.id}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono ${
                              msg.role === 'user'
                                ? 'bg-slate-950/15 text-slate-950'
                                : 'bg-[#0B0D10] text-slate-300 border border-[#232833]'
                            }`}
                          >
                            {att.mimeType.startsWith('audio/') ? (
                              <FileAudio className="w-3 h-3" />
                            ) : att.mimeType.startsWith('image/') ? (
                              <ImageIcon className="w-3 h-3" />
                            ) : (
                              <FileText className="w-3 h-3" />
                            )}
                            <span className="max-w-[140px] truncate">{att.name}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {msg.role === 'user' ? (
                      <span>{msg.text}</span>
                    ) : msg.text ? (
                      <InlineFormattedMessage
                        text={msg.text}
                        onCopyBlock={(code) => void navigator.clipboard?.writeText(code)}
                      />
                    ) : (
                      <div className="text-xs text-slate-400">Thinking and streaming reply...</div>
                    )}

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-[#232833] flex flex-wrap gap-1.5">
                        {msg.sources.map((src) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-[10px] text-amber-300 max-w-[200px] truncate"
                          >
                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    )}

                    {(actions.bpms.length > 0 || actions.tabs.length > 0) && (
                      <div className="mt-2 pt-2 border-t border-[#232833] flex flex-wrap gap-1.5">
                        {onApplyBpm &&
                          actions.bpms.map((targetBpm) => (
                            <button
                              key={`bpm_${targetBpm}`}
                              type="button"
                              onClick={() => onApplyBpm(targetBpm)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[11px] font-medium text-amber-300"
                            >
                              Apply {targetBpm} BPM
                            </button>
                          ))}
                        {onNavigateTab &&
                          actions.tabs.map((tabAct) => (
                            <button
                              key={`tab_${tabAct.id}`}
                              type="button"
                              onClick={() => onNavigateTab(tabAct.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#1B2028] hover:bg-[#252B36] border border-[#2A313E] text-[11px] font-medium text-slate-200"
                            >
                              <span>{tabAct.label}</span>
                              <ArrowRight className="w-3 h-3 text-amber-400" />
                            </button>
                          ))}
                      </div>
                    )}
                  </div>

                  {msg.role === 'model' && msg.text && streamingMsgId !== msg.id && (
                    <div className="flex flex-wrap items-center gap-2 mt-1 px-1 text-[10px] font-mono text-slate-500">
                      {msg.modelUsed && <span>{msg.modelUsed}</span>}
                      {msg.fallbackNote && (
                        <span className="text-amber-400">· {msg.fallbackNote}</span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(msg.text);
                          setCopiedMsgId(msg.id);
                          window.setTimeout(() => setCopiedMsgId(null), 1500);
                        }}
                        className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200"
                      >
                        {copiedMsgId === msg.id ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedMsgId === msg.id ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSpeakMessage(msg)}
                        className={`inline-flex items-center gap-1 ${
                          speakingMsgId === msg.id
                            ? 'text-amber-300'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {speakingMsgId === msg.id ? (
                          <VolumeX className="w-3 h-3" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                        <span>{speakingMsgId === msg.id ? 'Stop' : 'Listen'}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-950/60 border border-red-800/60 text-xs text-red-200 flex items-center justify-between gap-2">
              <div className="space-y-1">
                <div>{errorMsg}</div>
                {keyGuideUrl && (
                  <a
                    href={keyGuideUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Configure GEMINI_API_KEY in AI Studio Secrets</span>
                  </a>
                )}
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                aria-label="Dismiss error"
                className="text-red-300 hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {pendingAttachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {pendingAttachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-[#0B0D10] border border-amber-500/40 text-[11px] text-amber-200"
                >
                  <span className="max-w-[160px] truncate">{att.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAttachments((prev) => prev.filter((p) => p.id !== att.id))
                    }
                    aria-label={`Remove ${att.name}`}
                    className="text-slate-400 hover:text-red-300"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="audio/*,image/*,.txt,.md,.lrc,.json"
            onChange={handleFileSelect}
            className="hidden"
          />

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendMessage();
            }}
            className="flex items-end gap-2"
          >
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={sending}
              title="Attach screenshot, file, or audio clip"
              aria-label="Attach file"
              className="min-h-[42px] px-3 rounded-lg bg-[#0B0D10] hover:bg-[#1B2028] border border-[#232833] text-slate-300 hover:text-amber-300 transition-colors disabled:opacity-40 shrink-0 flex items-center justify-center"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <textarea
              rows={1}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
              placeholder={`Ask ${activePersonaInfo.label} anything (tasks, how to make reels, video games, coding, music)...`}
              className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2.5 rounded-lg bg-[#0B0D10] border border-[#232833] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500 resize-none max-h-24"
            />

            {sending ? (
              <button
                type="button"
                onClick={handleStopGenerating}
                className="min-h-[42px] px-4 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!inputText.trim() && pendingAttachments.length === 0}
                className="min-h-[42px] px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-40 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Ask AI</span>
              </button>
            )}
          </form>
        </div>
      )}
    </section>
  );
}
