// src/MeetingRoom.jsx
import React, { useEffect, useRef, useState } from "react";
import { useParams, useLocation, useNavigate } from "react-router-dom";
import io from "socket.io-client";
import "./App.css";

const socket = io("http://localhost:5000");

export default function MeetingRoom() {
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();

  const { username: usernameFromState, isHost: isHostFromState } = location.state || {};

  const [joined, setJoined] = useState(false);
  const [roomId, setRoomId] = useState(params.roomId || "");
  const [username, setUsername] = useState(usernameFromState || "");
  const [message, setMessage] = useState("");
  const [chatMessages, setChatMessages] = useState([]);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isCameraOn, setIsCameraOn] = useState(true);
  const [isSharingScreen, setIsSharingScreen] = useState(false);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [isHost, setIsHost] = useState(isHostFromState || false);
  const [permissions, setPermissions] = useState({ mic: true, cam: true });
  const [facingMode, setFacingMode] = useState("user");
  const [isRecording, setIsRecording] = useState(false);
  const [recordStartTime, setRecordStartTime] = useState(null);
  const [recordElapsedTime, setRecordElapsedTime] = useState("00:00");

  const isHostRef = useRef(isHost);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const peerConnectionsRef = useRef({});
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const timerIntervalRef = useRef(null);

  useEffect(() => {
    isHostRef.current = isHost;
  }, [isHost]);

  // Attach streams to video elements
  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  // Camera / Mic / Recording listeners
  useEffect(() => {
    socket.on("camera-control", async ({ action }) => {
      if (action === "toggle") {
        toggleCamera();
      } else if (action === "switchCamera") {
        switchCameraFacing();
      } else if (action === "lock") {
        if (localStream) {
          localStream.getVideoTracks().forEach((track) => (track.enabled = false));
          setIsCameraOn(false);
        }
      } else if (action === "unlock") {
        try {
          let videoTrack = localStream?.getVideoTracks()[0];

          if (!videoTrack) {
            const newStream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode },
              audio: true,
            });
            videoTrack = newStream.getVideoTracks()[0];

            if (localStream) localStream.getTracks().forEach((track) => track.stop());
            setLocalStream(newStream);
          }

          videoTrack.enabled = true;
          setIsCameraOn(true);

          Object.values(peerConnectionsRef.current).forEach((peerConnection) => {
            const videoSender = peerConnection.getSenders().find((sender) => sender.track?.kind === "video");
            if (videoSender) videoSender.replaceTrack(videoTrack);
          });
        } catch (err) {
          console.error("Error unlocking camera:", err);
        }
      }
    });

    socket.on("mic-control", ({ action }) => {
      if (!localStream) return;
      const audioTracks = localStream.getAudioTracks();
      if (audioTracks.length === 0) return;

      if (action === "toggle"){
        toggleMic();
      } else if (action === "mute") {
        audioTracks.forEach((track) => (track.enabled = false));
        setIsMicOn(false);
      } else if (action === "unmute") {
        audioTracks.forEach((track) => (track.enabled = true));
        setIsMicOn(true);
      }
    });

    socket.on("receive-recording", ({ from, video }) => {
      if (isHostRef.current) {
        try {
          const binary = atob(video);
          const len = binary.length;
          const byteArray = new Uint8Array(len);
          for (let i = 0; i < len; i++) byteArray[i] = binary.charCodeAt(i);
          const blob = new Blob([byteArray.buffer], { type: "video/webm" });
          const url = URL.createObjectURL(blob);
          const downloadLink = document.createElement("a");
          downloadLink.href = url;
          downloadLink.download = `participant-recording-${from}-${Date.now()}.webm`;
          downloadLink.click();
          URL.revokeObjectURL(url)
          alert("🎥 Received recording from participant!");
        } catch (err) {
          console.error("Error handling received recording:", err);
        }
      }
    });

    return () => {
      socket.off("camera-control");
      socket.off("mic-control");
      socket.off("receive-recording");
    };
  }, [localStream, facingMode]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      Object.values(peerConnectionsRef.current).forEach((peerConnection) => peerConnection.close());
      peerConnectionsRef.current = {};
      localStream?.getTracks().forEach((track) => track.stop());
      socket.off();
      clearInterval(timerIntervalRef.current);
    };
  }, []);

  // Join Room
  const joinRoom = async () => {
    if (!roomId.trim() || !username.trim()) {
      alert("Please enter both Room ID and Username");
      return;
    }

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode },
        audio: true,
      });
      setLocalStream(mediaStream);
      setJoined(true);

      socket.emit("join-room", { roomId, username });

      socket.on("role-assigned", ({ isHost }) => {
        setIsHost(isHost);
        isHostRef.current = isHost;
      });

      socket.on("permission-updated", async (data) => {
        setPermissions((prev) => ({ ...prev, ...data }));
        if (!isHostRef.current && mediaStream) {
          if (data.mic !== undefined) {
            mediaStream.getAudioTracks().forEach((track) => (track.enabled = data.mic));
            setIsMicOn(data.mic);
          }
          if (data.cam !== undefined) {
            if (data.cam) {
              let videoTrack = mediaStream.getVideoTracks()[0];
              if (!videoTrack) {
                const newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode }, audio: true });
                videoTrack = newStream.getVideoTracks()[0];
                mediaStream.getTracks().forEach((track) => track.stop());
                setLocalStream(newStream);
              }
              videoTrack.enabled = true;
              setIsCameraOn(true);
              Object.values(peerConnectionsRef.current).forEach((peerConnection) => {
                const videoSender = peerConnection.getSenders().find((sender) => sender.track?.kind === "video");
                if (videoSender) videoSender.replaceTrack(videoTrack);
              });
            } else {
              mediaStream.getVideoTracks().forEach((track) => (track.enabled = false));
              setIsCameraOn(false);
            }
          }
        }
      });

      // Signaling for new peers
      socket.on("new-peer", async ({ peerId }) => {
        if (peerConnectionsRef.current[peerId]) return;
        const peerConnection = new RTCPeerConnection();
        peerConnectionsRef.current[peerId] = peerConnection;
        mediaStream.getTracks().forEach((track) => peerConnection.addTrack(track, mediaStream));

        peerConnection.ontrack = (event) => setRemoteStream(event.streams[0]);
        peerConnection.onicecandidate = (event) => {
          if (event.candidate) socket.emit("ice-candidate", { target: peerId, candidate: event.candidate });
        };

        const offerDescription = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offerDescription);
        socket.emit("offer", { target: peerId, offer: offerDescription });
      });

      socket.on("offer", async ({ sender, offer }) => {
        if (!peerConnectionsRef.current[sender]) {
          const peerConnection = new RTCPeerConnection();
          peerConnectionsRef.current[sender] = peerConnection;
          mediaStream.getTracks().forEach((track) => peerConnection.addTrack(track, mediaStream));

          peerConnection.ontrack = (event) => setRemoteStream(event.streams[0]);
          peerConnection.onicecandidate = (event) => {
            if (event.candidate) socket.emit("ice-candidate", { target: sender, candidate: event.candidate });
          };
        }
        const peerConnection = peerConnectionsRef.current[sender];
        await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
        const answerDescription = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answerDescription);
        socket.emit("answer", { target: sender, answer: answerDescription });
      });

      socket.on("answer", async ({ sender, answer }) => {
        const peerConnection = peerConnectionsRef.current[sender];
        if (peerConnection) await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
      });

      socket.on("ice-candidate", async ({ sender, candidate }) => {
        const peerConnection = peerConnectionsRef.current[sender];
        if (peerConnection && candidate) await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
      });

      socket.on("chat-message", (msgData) => setChatMessages((prev) => [...prev, msgData]));

      socket.on("user-left", ({ userId }) => {
        if (peerConnectionsRef.current[userId]) {
          peerConnectionsRef.current[userId].close();
          delete peerConnectionsRef.current[userId];
        }
        setRemoteStream(null);
      });
    } catch (err) {
      console.error("getUserMedia error:", err);
      alert("Could not access camera/microphone. Please check permissions.");
    }
  };

  // Chat
  const sendMessage = () => {
    if (!message.trim()) return;
    const msgData = {
      sender: username,
      text: message,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
    socket.emit("chat-message", { roomId, msg: msgData });
    setMessage("");
  };

  // Mic toggle
  const toggleMic = () => {
    if (!localStream) return;
    const audioTracks = localStream.getAudioTracks();
    if (audioTracks.length === 0) return;
    audioTracks.forEach((track) => (track.enabled = !track.enabled));
    setIsMicOn((prev) => !prev);
  };

  // Camera toggle
  const toggleCamera = async () => {
    if (!localStream) return;
    let videoTrack = localStream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      setIsCameraOn(videoTrack.enabled);
    } else {
      try {
        const newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode }, audio: true });
        videoTrack = newStream.getVideoTracks()[0];
        Object.values(peerConnectionsRef.current).forEach((peerConnection) => {
          const videoSender = peerConnection.getSenders().find((sender) => sender.track?.kind === "video");
          if (videoSender) videoSender.replaceTrack(videoTrack);
        });
        setLocalStream((prevStream) => {
          if (prevStream) prevStream.getTracks().forEach((track) => track.stop());
          return newStream;
        });
        setIsCameraOn(true);
      } catch (err) {
        console.error("Error enabling camera:", err);
      }
    }
  };

  // Switch facing camera
  const switchCameraFacing = async () => {
    if (!localStream) return;
    try {
      const newFacingMode = facingMode === "user" ? "environment" : "user";
      const newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: newFacingMode }, audio: true });
      const newVideoTrack = newStream.getVideoTracks()[0];
      Object.values(peerConnectionsRef.current).forEach((peerConnection) => {
        const videoSender = peerConnection.getSenders().find((sender) => sender.track?.kind === "video");
        if (videoSender) videoSender.replaceTrack(newVideoTrack);
      });
      setLocalStream((prevStream) => {
        if (prevStream) prevStream.getTracks().forEach((track) => track.stop());
        return newStream;
      });
      setFacingMode(newFacingMode);
      setIsCameraOn(true);
    } catch (err) {
      console.error("Error switching camera:", err);
    }
  };

  // Leave
  const leaveMeeting = () => {
    if (isRecording) stopRecording();
    Object.values(peerConnectionsRef.current).forEach((peerConnection) => peerConnection.close());
    peerConnectionsRef.current = {};
    localStream?.getTracks().forEach((track) => track.stop());
    socket.disconnect();
    navigate("/", { replace: true });
    window.location.reload();
  };

  // Screen share
  const shareScreen = async () => {
    if (!isSharingScreen) {
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const screenTrack = screenStream.getVideoTracks()[0];
        Object.values(peerConnectionsRef.current).forEach((peerConnection) => {
          const videoSender = peerConnection.getSenders().find((sender) => sender.track?.kind === "video");
          if (videoSender) videoSender.replaceTrack(screenTrack);
        });
        screenTrack.onended = () => {
          const localVideoTrack = localStream?.getVideoTracks()[0];
          if (localVideoTrack) {
            Object.values(peerConnectionsRef.current).forEach((peerConnection) => {
              const videoSender = peerConnection.getSenders().find((sender) => sender.track?.kind === "video");
              if (videoSender) videoSender.replaceTrack(localVideoTrack);
            });
          }
          setIsSharingScreen(false);
        };
        setIsSharingScreen(true);
      } catch (err) {
        console.error("Screen share error:", err);
      }
    }
  };

  // Recording functions
  const startRecording = () => {
    if (!isHost) return alert("Only host can record.");
    if (!localStream) return alert("No stream to record.");

    try {
      const combinedStream = new MediaStream([...localStream.getTracks(), ...(remoteStream ? remoteStream.getTracks() : [])]);
      const options = { mimeType: "video/webm;codecs=vp8,opus" };
      const mediaRecorder = new MediaRecorder(combinedStream, options);
      mediaRecorderRef.current = mediaRecorder;
      recordedChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) recordedChunksRef.current.push(event.data);
      };

      mediaRecorder.onstop = async () => {
        clearInterval(timerIntervalRef.current);
        setIsRecording(false);
        setRecordElapsedTime("00:00");
        try {
          const blob = new Blob(recordedChunksRef.current, { type: "video/webm" });
          recordedChunksRef.current = [];
          const url = URL.createObjectURL(blob);
          const downloadLink = document.createElement("a");
          downloadLink.href = url;
          downloadLink.download = `meeting-${roomId}-${Date.now()}.webm`;
          downloadLink.click();
          URL.revokeObjectURL(url);

          const arrayBuffer = await blob.arrayBuffer();
          const base64Data = btoa(new Uint8Array(arrayBuffer).reduce((data, byte) => data + String.fromCharCode(byte), ""));
          socket.emit("recording-finished", { roomId, video: base64Data });
          alert("🟢 Recording saved and sent to server!");
        } catch (err) {
          console.error("Error finalizing recording:", err);
        }
      };

      const startTime = Date.now();
      mediaRecorder.start(1000);
      setIsRecording(true);
      setRecordStartTime(startTime);
      startTimer(startTime);
    } catch (err) {
      console.error("Recording error:", err);
      alert("Failed to start recording.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") mediaRecorderRef.current.stop();
  };

  const startTimer = (startTime) => {
    clearInterval(timerIntervalRef.current);
    timerIntervalRef.current = setInterval(() => {
      const elapsedSeconds = Math.floor((Date.now() - (startTime || recordStartTime)) / 1000);
      const minutes = String(Math.floor(elapsedSeconds / 60)).padStart(2, "0");
      const seconds = String(elapsedSeconds % 60).padStart(2, "0");
      setRecordElapsedTime(`${minutes}:${seconds}`);
    }, 1000);
  };

  // Host permissions toggle
  const togglePermission = (type) => {
    const newAllowed = !permissions[type];
    socket.emit("toggle-permission", { roomId, type, allowed: newAllowed });
    setPermissions((prev) => ({ ...prev, [type]: newAllowed }));
  };

  // Host control specific peer
  const controlParticipantCamera = (action) => {
    const targetPeerId = Object.keys(peerConnectionsRef.current)[0];
    if (targetPeerId) socket.emit("camera-control", { to: targetPeerId, action });
  };
  const controlParticipantMic = (action) => {
    const targetPeerId = Object.keys(peerConnectionsRef.current)[0];
    if (targetPeerId) socket.emit("mic-control", { to: targetPeerId, action });
  };

  return (
    <div className="app">
      {!joined ? (
        <div className="join-container">
          <h2>Join Meeting</h2>
          <input type="text" placeholder="Enter Username" value={username} onChange={(e) => setUsername(e.target.value)} />
          <input type="text" placeholder="Enter Room ID" value={roomId} onChange={(e) => setRoomId(e.target.value)} />
          <button onClick={joinRoom}>Join</button>
        </div>
      ) : (
        <div className="meeting-room">
          <div className="video-section">
            <div className="video-wrapper-main">
              {!isCameraOn && <div className="overlay">📷 Cam Off</div>}
              <video ref={localVideoRef} autoPlay muted playsInline className="main-video" />
              <p className="username-tag">{username} (You) — <span style={{ color: isMicOn ? "lime" : "red" }}>{isMicOn ? "🟢 Mic On" : "🔴 Mic Off"}</span></p>

              {remoteStream && (
                <div className="remote-video-container">
                  <video ref={remoteVideoRef} autoPlay playsInline className="remote-video" />
                  <p className="remote-tag">Other Participant — <span style={{ color: permissions.mic ? "lime" : "red" }}>{permissions.mic ? "🟢 Mic On" : "🔴 Mic Off"}</span></p>
                </div>
              )}

              {isRecording && <div className="recording-indicator">🔴 Recording... <span>{recordElapsedTime}</span></div>}
            </div>

            {isHost && (
              <div className="invite-link-wrapper">
                <p>Share this link to invite others:</p>
                <div className="link-container">
                  <input type="text" readOnly value={window.location.href} />
                  <button className="copy-btn" onClick={() => { navigator.clipboard.writeText(window.location.href); alert("✅ Link copied!"); }}>Copy</button>
                </div>
              </div>
            )}

            <div className="controls">
              {isHost ? (
                <>
                  <button onClick={() => controlParticipantMic(permissions.mic ? "mute" : "unmute")}>{permissions.mic ? "🔇 Lock Mic" : "🎙️ Allow Mic"}</button>
                  <button onClick={() => controlParticipantCamera(permissions.cam ? "lock" : "unlock")}>{permissions.cam ? "📷 Lock Cam" : "🎥 Allow Cam"}</button>
                  <button onClick={toggleMic}>{isMicOn ? "Mute Mic (you)" : "Unmute Mic (you)"}</button>
                  <button onClick={toggleCamera}>{isCameraOn ? "Turn Off Cam (you)" : "Turn On Cam (you)"}</button>
                  <button onClick={switchCameraFacing}>Switch Camera</button>
                  <button onClick={shareScreen}>{isSharingScreen ? "Stop Sharing" : "Share Screen"}</button>
                  <button onClick={isRecording ? stopRecording : startRecording} style={{ backgroundColor: isRecording ? "#e11d48" : "#22c55e" }}>{isRecording ? "Stop Recording" : "Start Recording"}</button>
                  <button className="leave" onClick={leaveMeeting}>Leave</button>
                </>
              ) : (
                <>
                  <button disabled>Mic Controlled by Host</button>
                  <button disabled>Cam Controlled by Host</button>
                  <button disabled>Share Screen Disabled</button>
                  <button className="leave" onClick={leaveMeeting}>Leave</button>
                </>
              )}
            </div>
          </div>

          <div className="chat-section">
            <h3>💬 Chat</h3>
            <div className="chat-box">
              {chatMessages.map((msg, idx) => (
                <div key={idx} className="chat-msg">
                  <strong>{msg.sender}:</strong> {msg.text} <span className="time">{msg.time}</span>
                </div>
              ))}
            </div>
            <div className="chat-input">
              <input type="text" placeholder="Type message..." value={message} onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendMessage()} />
              <button onClick={sendMessage}>Send</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
