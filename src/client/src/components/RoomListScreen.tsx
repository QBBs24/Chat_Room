import { useEffect, useState } from 'react';
import { Hash, Users } from 'lucide-react';
import type { Room } from '../types';

interface RoomListScreenProps {
  displayName: string;
  onJoinRoom: (room: Room) => void;
}

export function RoomListScreen({ displayName, onJoinRoom }: RoomListScreenProps) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadRooms() {
      try {
        const res = await fetch('/api/rooms');
        const data = (await res.json()) as { rooms?: Room[]; error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load chat rooms.');
        }
        if (active) {
          setRooms(data.rooms ?? []);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load chat rooms.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    loadRooms();
    return () => {
      active = false;
    };
  }, []);

  const handleJoinClick = (room: Room) => {
    if (!displayName.trim()) {
      setError('You must type in a display name before joining a chat room.');
      return;
    }
    setError(null);
    onJoinRoom(room);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4 py-10">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900/90 p-6 sm:p-8 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
          <div>
            <h1 className="text-xl font-semibold text-white">Available Chat Rooms</h1>
            <p className="text-sm text-slate-400 mt-0.5">
              Signed in as <span className="text-sky-400 font-medium">{displayName}</span>
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-400 bg-slate-800/80 px-3 py-1.5 rounded-full">
            <Users className="h-3.5 w-3.5 text-sky-400" />
            <span>{rooms.length} Rooms</span>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-slate-400 text-sm">Loading chat rooms...</div>
        ) : rooms.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-sm">
            No chat rooms available.
          </div>
        ) : (
          <div className="space-y-3">
            {rooms.map((room) => (
              <div
                key={room.id}
                className="flex items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4 hover:border-slate-700 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 h-9 w-9 shrink-0 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
                    <Hash className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-medium text-slate-100 truncate">{room.name}</h2>
                    {room.description && (
                      <p className="text-sm text-slate-400 line-clamp-2">{room.description}</p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleJoinClick(room)}
                  className="shrink-0 rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-sky-400 transition-colors focus:outline-none focus:ring-2 focus:ring-sky-400/50"
                >
                  Join
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
