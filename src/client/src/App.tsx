import { useState } from 'react';
import { DisplayNameScreen } from './components/DisplayNameScreen';
import { RoomListScreen } from './components/RoomListScreen';
import { ChatRoomScreen } from './components/ChatRoomScreen';
import type { Room } from './types';

export function App() {
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<Room | null>(null);

  if (!displayName) {
    return <DisplayNameScreen onConfirm={(name) => setDisplayName(name)} />;
  }

  if (!activeRoom) {
    return (
      <RoomListScreen
        displayName={displayName}
        onJoinRoom={(room) => setActiveRoom(room)}
      />
    );
  }

  return (
    <ChatRoomScreen
      room={activeRoom}
      displayName={displayName}
      onLeave={() => setActiveRoom(null)}
    />
  );
}

export default App;
