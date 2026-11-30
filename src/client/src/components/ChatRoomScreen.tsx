import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Hash, Wifi, WifiOff } from 'lucide-react';
import type { ChatMessage, Room, WsIncomingEvent } from '../types';
import { sanitizeMessageHtml } from '../utils/sanitize';
import { MessageComposer } from './MessageComposer';

interface ChatRoomScreenProps {
  room: Room;
  displayName: string;
  onLeave: () => void;
}

export function ChatRoomScreen({ room, displayName, onLeave }: ChatRoomScreenProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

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
    <div className="h-screen flex flex-col bg-slate-950">
      <header className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-4 py-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onLeave}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Leave
          </button>
          <div className="flex items-center gap-2">
            <Hash className="h-5 w-5 text-sky-400" />
            <div>
              <h1 className="text-base font-semibold text-white leading-tight">{room.name}</h1>
              <p className="text-xs text-slate-400">Chatting as {displayName}</p>
            </div>
          </div>
        </div>

        <div
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${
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

      <main className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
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
                    <a
                      href={msg.imageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block mt-2"
                    >
                      <img
                        src={msg.imageUrl}
                        alt="Message attachment"
                        className="max-h-72 rounded-lg border border-slate-700/80 object-contain"
                      />
                    </a>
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
  );
}
