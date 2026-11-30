import { useCallback, useEffect, useState } from 'react';
import { DisplayNameScreen } from './components/DisplayNameScreen';
import { ChatRoomScreen } from './components/ChatRoomScreen';
import type { Room } from './types';

const DISPLAY_NAME_STORAGE_KEY = 'chat_room_display_name';
const MAX_DISPLAY_NAME_LENGTH = 30;

function readStoredDisplayName(): string | null {
  try {
    const saved = window.localStorage.getItem(DISPLAY_NAME_STORAGE_KEY);
    if (!saved) return null;
    const trimmed = saved.trim();
    if (trimmed.length >= 1 && trimmed.length <= MAX_DISPLAY_NAME_LENGTH) {
      return trimmed;
    }
    window.localStorage.removeItem(DISPLAY_NAME_STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
}

export function App() {
  const [displayName, setDisplayName] = useState<string | null>(readStoredDisplayName);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [activeRoom, setActiveRoom] = useState<Room | null>(null);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [roomsError, setRoomsError] = useState<string | null>(null);

  const fetchRooms = useCallback(async () => {
    setLoadingRooms(true);
    setRoomsError(null);
    try {
      const res = await fetch('/api/rooms');
      const data = (await res.json()) as { rooms?: Room[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load chat rooms.');
      }
      const loadedRooms = data.rooms ?? [];
      setRooms(loadedRooms);
      if (loadedRooms.length === 0) {
        setRoomsError('No chat rooms available.');
        setActiveRoom(null);
      } else {
        setActiveRoom((prev) =>
          prev && loadedRooms.some((r) => r.id === prev.id) ? prev : loadedRooms[0]
        );
      }
    } catch (err) {
      setRoomsError(err instanceof Error ? err.message : 'Failed to load chat rooms.');
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    if (displayName) {
      void fetchRooms();
    }
  }, [displayName, fetchRooms]);

  const handleConfirmDisplayName = useCallback((name: string) => {
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > MAX_DISPLAY_NAME_LENGTH) return;
    try {
      window.localStorage.setItem(DISPLAY_NAME_STORAGE_KEY, trimmed);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
    setDisplayName(trimmed);
  }, []);

  const handleClearDisplayName = useCallback(() => {
    try {
      window.localStorage.removeItem(DISPLAY_NAME_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setDisplayName(null);
    setRooms([]);
    setActiveRoom(null);
    setRoomsError(null);
  }, []);

  if (!displayName) {
    return <DisplayNameScreen onConfirm={handleConfirmDisplayName} />;
  }

  if (loadingRooms && !activeRoom) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300 text-sm">
        Entering chat room...
      </div>
    );
  }

  if (roomsError || !activeRoom) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-6 text-center shadow-2xl space-y-4">
          <p role="alert" className="text-sm text-rose-300">
            {roomsError || 'No chat rooms available.'}
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void fetchRooms()}
              className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-sky-400 transition-colors"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={handleClearDisplayName}
              className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-700 transition-colors"
            >
              Back
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <ChatRoomScreen
      rooms={rooms}
      room={activeRoom}
      displayName={displayName}
      onSelectRoom={(nextRoom) => setActiveRoom(nextRoom)}
      onChangeDisplayName={handleClearDisplayName}
    />
  );
}

export default App;
