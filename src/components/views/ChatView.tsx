import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  History,
  Mic,
  MicOff,
  Plus,
  RotateCcw,
  Search,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  InstanceProfile,
  ModelRefreshServiceState,
  OdysseusMessage,
  OdysseusModel,
  OdysseusSession,
} from '../../types/odysseus';
import { dispatchRemoteChatStream } from '../../services/odysseusClient';
import { isEmbeddingModel } from '../../services/modelRefreshService';
import { formatRelativeTime, formatTimeShort } from '../../utils/format';
import { MarkdownRenderer } from '../MarkdownRenderer';

interface ChatViewProps {
  profile: InstanceProfile;
  token: string;
  sessions: OdysseusSession[];
  models: OdysseusModel[];
  preferredModel: string;
  preferredTaskMode: 'chat' | 'agent';
  modelRefreshState: ModelRefreshServiceState;
  connected: boolean;
  onOpenConnect: () => void;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onRefreshSync: () => Promise<void>;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function ChatView({
  profile,
  token,
  sessions,
  models,
  preferredModel,
  preferredTaskMode,
  modelRefreshState,
  connected,
  onOpenConnect,
  onDeleteSession,
  onRefreshSync,
}: ChatViewProps) {
  const [search, setSearch] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    sessions[0]?.id || null
  );
  const [taskMode, setTaskMode] = useState<'chat' | 'agent'>(preferredTaskMode);
  const [manualModelOverride, setManualModelOverride] = useState<string>('');
  const [localMessages, setLocalMessages] = useState<Record<string, OdysseusMessage[]>>({});
  const [prompt, setPrompt] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [mobileSessionsOpen, setMobileSessionsOpen] = useState(false);

  // Voice dictation (Web Speech API)
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const streamAbortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const usableModels = useMemo(() => models.filter((m) => !isEmbeddingModel(m)), [models]);

  const autoDefaultForMode =
    taskMode === 'agent'
      ? modelRefreshState.bestFreeAgent?.modelId
      : modelRefreshState.bestFreeChat?.modelId;

  const selectedModel =
    manualModelOverride ||
    (modelRefreshState.autoApplyDefaults && autoDefaultForMode) ||
    preferredModel ||
    usableModels[0]?.id ||
    'qwen2.5:14b-instruct';

  useEffect(() => {
    setTaskMode(preferredTaskMode);
  }, [preferredTaskMode]);

  useEffect(() => {
    if (preferredModel) {
      setManualModelOverride(preferredModel);
    }
  }, [preferredModel]);

  useEffect(() => {
    if (!selectedSessionId && sessions.length > 0) {
      setSelectedSessionId(sessions[0].id);
    }
  }, [sessions, selectedSessionId]);

  useEffect(() => {
    if (!mobileSessionsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSessionsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileSessionsOpen]);

  // Clean up speech recognition & active stream on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      try {
        streamAbortRef.current?.abort();
      } catch {
        // Ignore
      }
    };
  }, []);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) => s.title.toLowerCase().includes(q) || s.model.toLowerCase().includes(q)
    );
  }, [sessions, search]);

  const activeSession = sessions.find((s) => s.id === selectedSessionId) || null;
  const activeKey = selectedSessionId || '__draft__';
  const activeMessages: OdysseusMessage[] =
    localMessages[activeKey] ?? activeSession?.messages ?? [];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, streaming]);

  const stopVoiceDictation = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore
    }
    recognitionRef.current = null;
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  const toggleVoiceDictation = () => {
    setVoiceError(null);
    if (isListening) {
      stopVoiceDictation();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;

    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = navigator.language || 'en-US';

      rec.onresult = (event) => {
        let finalText = '';
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result[0]?.transcript || '';
          if (result.isFinal) {
            finalText += text;
          } else {
            interim += text;
          }
        }
        if (finalText.trim()) {
          setPrompt((prev) => {
            const sep = prev && !prev.endsWith(' ') && !prev.endsWith('\n') ? ' ' : '';
            return `${prev}${sep}${finalText.trim()}`;
          });
        }
        setInterimTranscript(interim.trim());
      };

      rec.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceError('Microphone permission denied by browser.');
        } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
          setVoiceError(`Voice input stopped (${event.error || 'unavailable'}).`);
        }
        setIsListening(false);
        setInterimTranscript('');
      };

      rec.onend = () => {
        setIsListening(false);
        setInterimTranscript('');
        recognitionRef.current = null;
      };

      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setVoiceError('Unable to start browser voice dictation.');
      setIsListening(false);
    }
  };

  const handleNewSession = () => {
    setSelectedSessionId(null);
    setLocalMessages((prev) => ({ ...prev, __draft__: [] }));
    setStreamError(null);
    setMobileSessionsOpen(false);
  };

  const handleSwitchTaskMode = (nextMode: 'chat' | 'agent') => {
    setTaskMode(nextMode);
    if (modelRefreshState.autoApplyDefaults) {
      setManualModelOverride('');
    }
  };

  const handleCopyMessage = async (msg: OdysseusMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMsgId(msg.id);
      window.setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msg.id ? null : prev));
      }, 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleStopStreaming = () => {
    streamAbortRef.current?.abort();
  };

  const executePromptStream = async (
    trimmedPrompt: string,
    historyBeforePrompt: OdysseusMessage[],
    appendUserMessage: boolean
  ) => {
    if (!trimmedPrompt || streaming) return;

    if (isListening) {
      stopVoiceDictation();
    }
    setStreamError(null);
    setVoiceError(null);
    setStreaming(true);

    const userMsg: OdysseusMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: trimmedPrompt,
      timestamp: new Date().toISOString(),
    };
    const assistantMsgId = `asst-${Date.now() + 1}`;
    const placeholderAssistant: OdysseusMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString(),
      model: selectedModel,
    };

    const nextMessages = appendUserMessage
      ? [...historyBeforePrompt, userMsg, placeholderAssistant]
      : [...historyBeforePrompt, placeholderAssistant];

    setLocalMessages((prev) => ({
      ...prev,
      [activeKey]: nextMessages,
    }));

    const controller = new AbortController();
    streamAbortRef.current = controller;

    const result = await dispatchRemoteChatStream(
      profile,
      token,
      {
        prompt: trimmedPrompt,
        model: selectedModel,
        sessionId: selectedSessionId || undefined,
        history: appendUserMessage ? historyBeforePrompt : historyBeforePrompt.slice(0, -1),
      },
      (chunk) => {
        setLocalMessages((prev) => {
          const list = prev[activeKey] || [];
          return {
            ...prev,
            [activeKey]: list.map((msg) =>
              msg.id === assistantMsgId ? { ...msg, content: msg.content + chunk } : msg
            ),
          };
        });
      },
      controller.signal
    );

    streamAbortRef.current = null;
    setStreaming(false);

    if (!result.ok) {
      setStreamError(result.error || 'Failed to stream response from Odysseus.');
      setLocalMessages((prev) => ({
        ...prev,
        [activeKey]: (prev[activeKey] || []).filter((m) => m.id !== assistantMsgId),
      }));
      return;
    }

    if (result.aborted) {
      // Keep any partial tokens already received; drop empty placeholder if aborted before first chunk
      if (!result.fullText.trim()) {
        setLocalMessages((prev) => ({
          ...prev,
          [activeKey]: (prev[activeKey] || []).filter((m) => m.id !== assistantMsgId),
        }));
      }
      return;
    }

    if (result.sessionId && !selectedSessionId) {
      const nextId = result.sessionId;
      setLocalMessages((prev) => {
        const draftMsgs = prev.__draft__ || [];
        return { ...prev, [nextId]: draftMsgs, __draft__: [] };
      });
      setSelectedSessionId(nextId);
    }
    await onRefreshSync();
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const combined = interimTranscript
      ? `${prompt}${prompt && !prompt.endsWith(' ') ? ' ' : ''}${interimTranscript}`.trim()
      : prompt.trim();
    if (!combined || streaming) return;
    setPrompt('');
    setInterimTranscript('');
    await executePromptStream(combined, activeMessages, true);
  };

  const handleRetryAssistant = async (assistantIndex: number) => {
    if (streaming) return;
    // Find the nearest preceding user message
    let userIdx = assistantIndex - 1;
    while (userIdx >= 0 && activeMessages[userIdx]?.role !== 'user') {
      userIdx -= 1;
    }
    if (userIdx < 0) return;
    const retryPrompt = activeMessages[userIdx].content.trim();
    if (!retryPrompt) return;
    const historyUpToUser = activeMessages.slice(0, userIdx + 1);
    await executePromptStream(retryPrompt, historyUpToUser, false);
  };

  if (!connected && sessions.length === 0) {
    return (
      <div className="rounded-xl ody-surface border ody-border p-8 text-center">
        <h2 className="font-display text-base font-bold">No Chat Sessions Synced</h2>
        <p className="mt-2 text-sm ody-text-muted max-w-md mx-auto">
          Connect to your Odysseus instance to browse synced conversation history and stream prompts
          using the strongest available free model.
        </p>
        <button
          type="button"
          onClick={onOpenConnect}
          className="mt-5 px-4 py-2.5 min-h-[44px] text-xs font-semibold ody-accent-bg rounded-lg transition-colors"
        >
          Connect Instance
        </button>
      </div>
    );
  }

  const isUsingAutoFree =
    !manualModelOverride && Boolean(autoDefaultForMode) && modelRefreshState.autoApplyDefaults;

  const lastAssistantIdx = (() => {
    for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
      if (activeMessages[i].role === 'assistant') return i;
    }
    return -1;
  })();

  const renderSessionList = (onPicked?: () => void) => (
    <>
      <div className="p-3.5 border-b ody-border space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold">Sessions</h2>
          <button
            type="button"
            onClick={handleNewSession}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-medium ody-accent-text hover:opacity-80 rounded-md transition-opacity whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Chat
          </button>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 ody-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter sessions…"
            className="w-full pl-8 pr-3 py-2 text-xs rounded-lg ody-surface-muted border ody-border focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y ody-border">
        {filteredSessions.length === 0 ? (
          <div className="p-5 text-xs ody-text-muted">No matching sessions found.</div>
        ) : (
          filteredSessions.map((session) => {
            const isSelected = session.id === selectedSessionId;
            return (
              <div
                key={session.id}
                className={`px-3.5 py-3 transition-colors ${
                  isSelected
                    ? 'ody-surface-muted'
                    : 'hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSessionId(session.id);
                      setConfirmDeleteId(null);
                      onPicked?.();
                    }}
                    className="text-left min-w-0 flex-1 py-0.5"
                  >
                    <div className="text-xs font-semibold truncate">{session.title}</div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] ody-text-muted tabular-nums">
                      <span className="font-mono truncate max-w-[115px]">{session.model}</span>
                      <span aria-hidden="true">·</span>
                      <span>{session.messageCount} msgs</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeTime(session.updatedAt)}</span>
                    </div>
                  </button>

                  {confirmDeleteId === session.id ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteSession(session.id);
                          if (selectedSessionId === session.id) setSelectedSessionId(null);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1.5 text-[11px] ody-text-muted"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(session.id)}
                      className="p-2 ody-text-muted hover:text-red-500 shrink-0"
                      aria-label={`Delete ${session.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </>
  );

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[calc(100dvh-11.5rem)] lg:min-h-[calc(100vh-8.5rem)]">
        {/* Desktop Left Sessions List */}
        <aside className="hidden lg:flex lg:col-span-4 xl:col-span-3 rounded-xl ody-surface border ody-border flex-col overflow-hidden">
          {renderSessionList()}
        </aside>

        {/* Right Live Stream Panel */}
        <section className="lg:col-span-8 xl:col-span-9 rounded-xl ody-surface border ody-border flex flex-col overflow-hidden">
          {/* Session Header */}
          <div className="px-4 sm:px-5 py-3 border-b ody-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold truncate">
                  {activeSession ? activeSession.title : 'New Remote Chat Session'}
                </h3>
                <p className="text-[11px] ody-text-muted truncate">
                  {isUsingAutoFree
                    ? `Auto-selected best free ${taskMode === 'agent' ? 'agentic' : 'chat'} model`
                    : 'Manual model selection'}
                  {' · '}
                  <span className="font-mono">/v1/chat/completions</span>
                </p>
              </div>

              {/* Mobile Sessions & New Chat triggers */}
              <div className="flex lg:hidden items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileSessionsOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-medium rounded-lg ody-surface-muted border ody-border whitespace-nowrap"
                >
                  <History className="w-3.5 h-3.5" />
                  Sessions
                  {sessions.length > 0 && (
                    <span className="font-mono text-[11px] opacity-70 tabular-nums">
                      {sessions.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleNewSession}
                  className="inline-flex items-center justify-center min-w-[38px] min-h-[38px] rounded-lg ody-surface-muted border ody-border ody-accent-text"
                  aria-label="New chat session"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Task Mode Switch */}
              <div className="inline-flex items-center p-0.5 rounded-lg ody-surface-muted border ody-border">
                <button
                  type="button"
                  onClick={() => handleSwitchTaskMode('chat')}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    taskMode === 'chat' ? 'ody-surface font-semibold shadow-xs' : 'ody-text-muted'
                  }`}
                >
                  Chat
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchTaskMode('agent')}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                    taskMode === 'agent' ? 'ody-surface font-semibold shadow-xs' : 'ody-text-muted'
                  }`}
                >
                  Agentic
                </button>
              </div>

              <select
                aria-label="Select model"
                value={selectedModel}
                onChange={(e) => setManualModelOverride(e.target.value)}
                className="flex-1 sm:flex-none px-2.5 py-1.5 min-h-[34px] font-mono text-xs rounded-lg ody-surface-muted border ody-border focus:outline-none max-w-[230px]"
              >
                {usableModels.length > 0 ? (
                  usableModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.pricingLabel || m.backend})
                    </option>
                  ))
                ) : (
                  <option value={selectedModel}>{selectedModel}</option>
                )}
              </select>
            </div>
          </div>

          {/* Transcript */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
            {activeMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-12 px-2">
                <p className="text-sm font-medium">Start a session on your Odysseus PC</p>
                <p className="mt-1 text-xs ody-text-muted max-w-md">
                  Switch between Chat and Agentic mode above to automatically use the strongest free
                  model detected by the refresh service.
                </p>
              </div>
            ) : (
              activeMessages.map((msg, idx) => {
                const isAssistant = msg.role !== 'user';
                const isStreamingThis = streaming && idx === activeMessages.length - 1 && isAssistant;
                const canRetry = isAssistant && !streaming && idx === lastAssistantIdx && idx > 0;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-2 text-[11px] ody-text-muted mb-1 tabular-nums">
                      <span className="font-medium text-[var(--ody-fg)]">
                        {msg.role === 'user' ? 'You' : msg.model || 'Odysseus'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimeShort(msg.timestamp)}</span>
                    </div>

                    <div
                      className={`max-w-[92%] sm:max-w-3xl rounded-xl px-4 py-3 text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'ody-accent-bg whitespace-pre-wrap'
                          : 'ody-surface-muted border ody-border w-full sm:w-auto'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        msg.content
                      ) : msg.content ? (
                        <MarkdownRenderer content={msg.content} />
                      ) : isStreamingThis ? (
                        <span className="ody-text-muted text-xs">Streaming response…</span>
                      ) : null}
                    </div>

                    {/* Message Actions (Copy & Retry) */}
                    {isAssistant && msg.content && !isStreamingThis && (
                      <div className="mt-1.5 flex items-center gap-1 text-[11px] ody-text-muted">
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(msg)}
                          className="inline-flex items-center gap-1 px-2 py-1 min-h-[30px] rounded-md hover:text-[var(--ody-fg)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                        >
                          {copiedMsgId === msg.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        {canRetry && (
                          <button
                            type="button"
                            onClick={() => void handleRetryAssistant(idx)}
                            className="inline-flex items-center gap-1 px-2 py-1 min-h-[30px] rounded-md hover:text-[var(--ody-fg)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Retry</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Error or Voice Notice */}
          {(streamError || voiceError) && (
            <div className="mx-4 sm:mx-5 mb-2 px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300 flex items-center justify-between gap-2">
              <span>{streamError || voiceError}</span>
              <button
                type="button"
                onClick={() => {
                  setStreamError(null);
                  setVoiceError(null);
                }}
                className="p-1 opacity-70 hover:opacity-100"
                aria-label="Dismiss message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Composer */}
          <form onSubmit={handleSend} className="p-3 sm:p-4 border-t ody-border ody-surface-muted">
            {isListening && (
              <div className="mb-2 flex items-center justify-between gap-2 text-[11px] ody-accent-text px-1">
                <span className="font-medium truncate">
                  {interimTranscript
                    ? `Listening: “${interimTranscript}”`
                    : 'Listening… speak your prompt'}
                </span>
                <button
                  type="button"
                  onClick={stopVoiceDictation}
                  className="underline whitespace-nowrap shrink-0"
                >
                  Done
                </button>
              </div>
            )}

            <div className="flex items-end gap-2">
              <textarea
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend(e);
                  }
                }}
                placeholder={
                  taskMode === 'agent'
                    ? 'Send a multi-step agentic task to Odysseus…'
                    : 'Message Odysseus… (Enter to send)'
                }
                className="flex-1 resize-none px-3.5 py-2.5 text-sm rounded-xl ody-surface border ody-border focus:outline-none"
              />

              {speechSupported && !streaming && (
                <button
                  type="button"
                  onClick={toggleVoiceDictation}
                  className={`inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl border transition-colors shrink-0 ${
                    isListening
                      ? 'border-red-500/50 bg-red-500/15 text-red-600 dark:text-red-400'
                      : 'ody-surface ody-border ody-text-muted hover:text-[var(--ody-fg)]'
                  }`}
                  aria-label={isListening ? 'Stop voice dictation' : 'Start voice dictation'}
                  title={isListening ? 'Stop listening' : 'Dictate prompt with microphone'}
                >
                  {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              )}

              {streaming ? (
                <button
                  type="button"
                  onClick={handleStopStreaming}
                  className="inline-flex items-center gap-1.5 px-4 min-h-[44px] text-xs font-semibold rounded-xl border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 transition-colors whitespace-nowrap shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!prompt.trim() && !interimTranscript.trim()}
                  className="inline-flex items-center gap-1.5 px-4 min-h-[44px] text-xs font-semibold ody-accent-bg disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              )}
            </div>
          </form>
        </section>
      </div>

      {/* Mobile Slide-Up Sessions Bottom Sheet (< lg) */}
      {mobileSessionsOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Chat sessions"
        >
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => setMobileSessionsOpen(false)}
            aria-hidden="true"
          />
          <div
            className="relative z-10 w-full h-[78vh] flex flex-col rounded-t-3xl ody-surface border-t ody-border shadow-2xl overflow-hidden"
            style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          >
            <div className="pt-3 pb-1 px-5 flex items-center justify-between shrink-0">
              <div className="w-10" aria-hidden="true" />
              <div
                className="w-10 h-1.5 rounded-full bg-current opacity-20"
                aria-hidden="true"
              />
              <button
                type="button"
                onClick={() => setMobileSessionsOpen(false)}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl ody-text-muted"
                aria-label="Close sessions sheet"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderSessionList(() => setMobileSessionsOpen(false))}
          </div>
        </div>
      )}
    </>
  );
}
