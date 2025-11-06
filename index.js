// server.js
import express from "express";
import http from "http";
import { Server } from "socket.io";
import cors from "cors";

const app = express();
app.use(cors());
app.use(express.json({ limit: "50mb" })); // For recording uploads

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

const rooms = {}; // { roomId: { hostId, participants: {}, permissions: { mic, cam } } }

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("join-room", ({ roomId, username }) => {
    if (!rooms[roomId]) {
      rooms[roomId] = { hostId: socket.id, participants: {}, permissions: { mic: true, cam: true } };
      socket.emit("role-assigned", { isHost: true });
    } else {
      socket.emit("role-assigned", { isHost: false });
    }

    rooms[roomId].participants[socket.id] = { username };

    socket.join(roomId);

    // Notify existing participants about new peer
    socket.to(roomId).emit("new-peer", { peerId: socket.id });

    console.log(`User ${username} joined room ${roomId}`);
  });

  socket.on("offer", ({ target, offer }) => {
    io.to(target).emit("offer", { sender: socket.id, offer });
  });

  socket.on("answer", ({ target, answer }) => {
    io.to(target).emit("answer", { sender: socket.id, answer });
  });

  socket.on("ice-candidate", ({ target, candidate }) => {
    io.to(target).emit("ice-candidate", { sender: socket.id, candidate });
  });

  socket.on("chat-message", ({ roomId, msg }) => {
    io.to(roomId).emit("chat-message", msg);
  });

  // Host toggles permissions
  socket.on("toggle-permission", ({ roomId, type, allowed }) => {
    if (rooms[roomId] && rooms[roomId].hostId === socket.id) {
      rooms[roomId].permissions[type] = allowed;
      socket.to(roomId).emit("permission-updated", { [type]: allowed });
    }
  });

  // Host controls individual participant mic/cam
  socket.on("camera-control", ({ to, action }) => {
    io.to(to).emit("camera-control", { action });
  });

  socket.on("mic-control", ({ to, action }) => {
    io.to(to).emit("mic-control", { action });
  });

  // Receive participant recording (optional for host)
  socket.on("recording-finished", ({ roomId, video }) => {
    console.log(`Recording received for room ${roomId}, length: ${video.length}`);
    // For now, just log. Host already downloads locally in frontend.
    socket.to(roomId).emit("receive-recording", { from: socket.id, video });
  });

  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);
    // Remove from rooms
    for (const roomId in rooms) {
      const room = rooms[roomId];
      if (room.participants[socket.id]) delete room.participants[socket.id];
      socket.to(roomId).emit("user-left", { userId: socket.id });

      // If host leaves, promote first participant as new host
      if (room.hostId === socket.id) {
        const participantIds = Object.keys(room.participants);
        if (participantIds.length > 0) {
          room.hostId = participantIds[0];
          io.to(room.hostId).emit("role-assigned", { isHost: true });
        } else {
          delete rooms[roomId]; // Room empty
        }
      }
    }
  });
});

const PORT = 5000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
