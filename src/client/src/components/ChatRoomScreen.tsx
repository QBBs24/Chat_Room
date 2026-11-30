import { useCallback, useEffect, useRef, useState } from 'react';
import { Hash, LogOut, Wifi, WifiOff, X } from 'lucide-react';
import type { ChatMessage, Room, WsIncomingEvent } from '../types';
import { sanitizeMessageHtml } from '../utils/sanitize';
import { MessageComposer } from './MessageComposer';

interface ChatRoomScreenProps {
  rooms: Room[];
  room: Room;
  displayName: string;
  onSelectRoom: (room: Room) => void;
  onChangeDisplayName: () => void;
}

export function ChatRoomScreen({
  rooms,
  room,
  displayName,
  onSelectRoom,
  onChangeDisplayName,
}: ChatRoomScreenProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [fullscreenImageUrl, setFullscreenImageUrl] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );

  const wsRef = useRef<WebSocket | null>(null);
  const connectionIdRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const upsertMessage = useCallback((incoming: ChatMessage) => {
    setMessages((prev) => {
      if (prev.some((m) => m.clientMessageId === incoming.clientMessageId)) {
        return prev;
      }
      const next = [...prev, incoming];
      next.sort((a, b) => a.messageId - b.messageId);
      return next;
    });
  }, []);

  useEffect(() => {
    let active = true;
    async function loadHistory() {
      setLoadingHistory(true);
      setError(null);
      setMessages([]);
      try {
        const res = await fetch(`/api/rooms/${room.id}/messages`);
        const data = (await res.json()) as { messages?: ChatMessage[]; error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load chat history.');
        }
        if (active) {
          const sorted = [...(data.messages ?? [])].sort(
            (a, b) => a.messageId - b.messageId
          );
          setMessages(sorted);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load chat history.');
        }
      } finally {
        if (active) setLoadingHistory(false);
      }
    }
    loadHistory();
    return () => {
      active = false;
    };
  }, [room.id]);

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data as string) as WsIncomingEvent;

        if (data.type === 'connected') {
          connectionIdRef.current = data.connectionId;
          setWsConnected(true);
          ws.send(
            JSON.stringify({
              type: 'join',
              connectionId: data.connectionId,
              roomId: room.id,
              displayName,
            })
          );
        } else if (data.type === 'message') {
          upsertMessage(data.message);
        } else if (data.type === 'error') {
          setError(data.message);
        }
      } catch {
        // Ignore malformed WS frames
      }
    };

    ws.onclose = () => {
      setWsConnected(false);
      connectionIdRef.current = null;
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN && connectionIdRef.current) {
        ws.send(
          JSON.stringify({
            type: 'leave',
            connectionId: connectionIdRef.current,
            roomId: room.id,
          })
        );
      }
      ws.close();
      wsRef.current = null;
      connectionIdRef.current = null;
    };
  }, [room.id, displayName, upsertMessage]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!fullscreenImageUrl) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullscreenImageUrl(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreenImageUrl]);

  const handleSendMessage = async ({
    clientMessageId,
    html,
    image,
  }: {
    clientMessageId: string;
    html: string;
    image: File | null;
  }) => {
    const formData = new FormData();
    formData.append('displayName', displayName);
    formData.append('clientMessageId', clientMessageId);
    if (html) {
      formData.append('content', html);
    }
    if (image) {
      formData.append('image', image);
    }

    const res = await fetch(`/api/rooms/${room.id}/messages`, {
      method: 'POST',
      body: formData,
    });

    const data = (await res.json()) as { message?: ChatMessage; error?: string };
    if (!res.ok || !data.message) {
      throw new Error(data.error || 'Failed to save message.');
    }

    // HTTP Ack received
    upsertMessage(data.message);
  };

  return (
    <div className="h-dvh flex bg-slate-950 overflow-hidden relative">
      {isSidebarOpen && (
        <>
          <div
            className="fixed inset-0 z-30 bg-slate-950/70 md:hidden"
            onClick={() => setIsSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-40 w-64 md:static shrink-0 border-r border-slate-800 bg-slate-900 flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-white tracking-wide">Chat Rooms</h2>
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-400">
                  {rooms.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsSidebarOpen(false)}
                aria-label="Close chat room panel"
                title="Close chat room panel"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-sm font-semibold text-slate-200 hover:bg-slate-700 hover:text-white transition-colors"
              >
                &lt;
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-2 space-y-1" aria-label="Chat rooms">
              {rooms.map((item) => {
                const isActive = item.id === room.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectRoom(item);
                      if (window.innerWidth < 768) {
                        setIsSidebarOpen(false);
                      }
                    }}
                    className={`w-full flex items-start gap-2.5 rounded-lg px-3 py-2 text-left transition-colors ${
                      isActive
                        ? 'bg-sky-500/15 border border-sky-500/30 text-white'
                        : 'border border-transparent text-slate-300 hover:bg-slate-800/70 hover:text-white'
                    }`}
                  >
                    <Hash
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        isActive ? 'text-sky-400' : 'text-slate-500'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{item.name}</div>
                      {item.description && (
                        <div className="text-xs text-slate-400 truncate">{item.description}</div>
                      )}
                    </div>
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-slate-800 px-3 py-3 flex items-center justify-between gap-2 bg-slate-900/90">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-500">Chatting as</div>
                <div className="text-xs font-medium text-sky-400 truncate">{displayName}</div>
              </div>
              <button
                type="button"
                onClick={onChangeDisplayName}
                title="Change display name"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Exit</span>
              </button>
            </div>
          </aside>
        </>
      )}

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <header className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-3 sm:px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            {!isSidebarOpen && (
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                aria-label="Open chat room panel"
                title="Open chat room panel"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-sm font-semibold text-slate-200 hover:bg-slate-700 hover:text-white transition-colors"
              >
                &gt;
              </button>
            )}
            <Hash className="h-5 w-5 shrink-0 text-sky-400" />
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-white leading-tight truncate">
                {room.name}
              </h1>
              <p className="text-xs text-slate-400 truncate">
                {room.description || `Chatting as ${displayName}`}
              </p>
            </div>
          </div>

          <div
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${
              wsConnected
                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
            }`}
          >
            {wsConnected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            <span>{wsConnected ? 'Live' : 'Connecting...'}</span>
          </div>
        </header>

        {error && (
          <div
            role="alert"
            className="mx-4 mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300"
          >
            {error}
          </div>
        )}

        <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-4 space-y-3">
          {loadingHistory ? (
            <div className="py-12 text-center text-sm text-slate-400">Loading room history...</div>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No messages in this room yet. Say hello!
            </div>
          ) : (
            messages.map((msg) => {
              const isSelf = msg.senderName === displayName;
              return (
                <div
                  key={msg.clientMessageId}
                  className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
                >
                  <div className="mb-1 flex items-center gap-2 px-1">
                    <span className="text-xs font-medium text-slate-300">{msg.senderName}</span>
                    <span className="text-[11px] text-slate-500">
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  <div
                    className={`max-w-[85%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
                      isSelf
                        ? 'bg-sky-500/15 border border-sky-500/30 text-slate-100'
                        : 'bg-slate-900 border border-slate-800 text-slate-100'
                    }`}
                  >
                    {msg.content && (
                      <div
                        className="tiptap-content break-words"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeMessageHtml(msg.content),
                        }}
                      />
                    )}
                    {msg.imageUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setFullscreenImageUrl(msg.fullImageUrl ?? msg.imageUrl)
                        }
                        className="block mt-2 cursor-zoom-in text-left focus:outline-none focus:ring-2 focus:ring-sky-500 rounded-lg"
                        title="View full-screen image"
                      >
                        <img
                          src={msg.imageUrl}
                          alt="Message attachment"
                          className="max-h-72 rounded-lg border border-slate-700/80 object-contain"
                        />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </main>

        <MessageComposer onSend={handleSendMessage} />
      </div>

      {fullscreenImageUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full-screen image viewer"
          onClick={() => setFullscreenImageUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-4 sm:p-8"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setFullscreenImageUrl(null);
            }}
            aria-label="Close full-screen image"
            className="fixed top-4 right-4 z-10 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-100 shadow-lg hover:bg-slate-800 hover:text-white transition-colors"
          >
            <span>Close</span>
            <X className="h-4 w-4" />
          </button>

          <img
            src={fullscreenImageUrl}
            alt="Full-screen attachment"
            onClick={(e) => e.stopPropagation()}
            className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
