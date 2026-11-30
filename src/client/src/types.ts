export interface Room {
  id: number;
  name: string;
  description: string | null;
  createdAt: string;
}

export interface ChatMessage {
  messageId: number;
  clientMessageId: string;
  roomId: number;
  senderName: string;
  content: string | null;
  format: string;
  version: number;
  imageUrl: string | null;
  fullImageUrl: string | null;
  createdAt: string;
}

export type WsIncomingEvent =
  | { type: 'connected'; connectionId: string }
  | { type: 'joined'; connectionId: string; roomId: number; displayName: string }
  | { type: 'left'; connectionId: string; roomId: number | null }
  | { type: 'user_joined'; connectionId: string; roomId: number; displayName: string }
  | { type: 'user_left'; connectionId: string; roomId: number; displayName: string | null }
  | { type: 'user_disconnected'; connectionId: string; roomId: number; displayName: string | null }
  | { type: 'message'; message: ChatMessage }
  | { type: 'error'; connectionId?: string; message: string };
