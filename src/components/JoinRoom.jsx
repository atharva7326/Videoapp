import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { v4 as uuidv4 } from "uuid";

export default function JoinRoom() {
  const [username, setUsername] = useState("");
  const [roomId, setRoomId] = useState("");
  const navigate = useNavigate();

  const createRoom = () => {
    if (!username.trim()) return alert("Enter your name first!");
    const newRoomId = uuidv4();
    navigate(`/room/${newRoomId}`, { state: { username, isHost: true } });
  };

  const joinRoom = () => {
    if (!username.trim() || !roomId.trim())
      return alert("Enter both name and room ID!");
    navigate(`/room/${roomId}`, { state: { username, isHost: false } });
  };

  return (
    <div className="app">
      <div className="join-container">
        <h2>🎥 Video Meeting App</h2>
        <input
          type="text"
          placeholder="Enter your name"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
        <input
          type="text"
          placeholder="Enter Room ID (if joining)"
          value={roomId}
          onChange={(e) => setRoomId(e.target.value)}
        />

        <div className="btn-group">
          <button onClick={createRoom}>Create Room</button>
          <button onClick={joinRoom}>Join Room</button>
        </div>
      </div>
    </div>
  );
}
