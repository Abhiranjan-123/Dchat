"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import axios from "axios";
import { io } from "socket.io-client";
import SketchPadModal from "./SketchPadModal";
import SnapCameraModal from "./SnapCameraModal";
import StickerPickerModal from "./StickerPickerModal";
import { API_BASE_URL, SOCKET_BASE_URL } from "../config/api";
import {
  Send,
  Plus,
  X,
  Brush,
  Camera,
  Smile,
  Image as ImageIcon,
  Film,
  Mic,
  Square,
  Users,
  MessageSquare,
  ChevronLeft,
  Loader2,
  CornerUpLeft,
} from "lucide-react";

const normalizeMsg = (m) => {
  if (!m) return null;
  const rawType = (m.type || "text").toLowerCase();
  const resolvedText = m.text ?? m.content ?? "";
  const resolvedMedia =
    m.mediaUrl || m.imageUrl || m.audioUrl || m.videoUrl || "";

  const rawReply = m.replyTo || m.reply || null;
  const replyTo = rawReply
    ? {
        id: rawReply.id || rawReply._id || "",
        senderId: rawReply.senderId || rawReply.sender?._id || rawReply.sender || "",
        senderName: rawReply.senderName || rawReply.sender?.name || "",
        type: (rawReply.type || "text").toLowerCase(),
        text: rawReply.text ?? rawReply.content ?? "",
        mediaUrl: rawReply.mediaUrl || rawReply.imageUrl || "",
      }
    : null;

  return {
    id:
      m.id ||
      m._id ||
      `${m.senderId || m.sender}-${Date.now()}-${Math.random()}`,
    senderId: m.senderId || m.sender?._id || m.sender,
    receiverId: m.receiverId || m.receiver?._id || m.receiver,
    type: rawType,
    text: resolvedText,
    content: resolvedText,
    mediaUrl: resolvedMedia,
    duration: m.duration || 0,
    replyTo,
    createdAt: m.createdAt || new Date().toISOString(),
  };
};

const formatDuration = (sec) => {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
};

const isGifUrlOrData = (val = "") =>
  typeof val === "string" &&
  (val.startsWith("data:image/gif") || /\.gif(\?|$)/i.test(val));

const getReplyPreviewLabel = (msg) => {
  if (!msg) return "";
  if (msg.type === "text") return msg.text || "Message";
  if (msg.type === "audio" || msg.type === "voice") return "Voice message";
  if (msg.type === "video") return "Video";
  if (msg.type === "gif") return "GIF";
  if (msg.type === "sketch") return "Sketch";
  if (msg.type === "sticker") return msg.text ? `Sticker ${msg.text}` : "Sticker";
  return msg.text || "Photo";
};

export default function ChatWorkspace({
  user,
  friends = [],
  onOpenFriends,
  onNotify,
}) {
  const [activeFriend, setActiveFriend] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [replyTarget, setReplyTarget] = useState(null);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  // Mobile friend switcher overlay
  const [mobileFriendPickerOpen, setMobileFriendPickerOpen] = useState(false);
  // Extra tools hidden behind `+` button
  const [toolsOpen, setToolsOpen] = useState(false);

  // Modals
  const [showSketchModal, setShowSketchModal] = useState(false);
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [showStickerModal, setShowStickerModal] = useState(false);

  const socketRef = useRef(null);
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const videoInputRef = useRef(null);
  const toolsRef = useRef(null);
  const activeFriendRef = useRef(null);

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const audioStreamRef = useRef(null);
  const recordTimerRef = useRef(null);
  const recordSecondsRef = useRef(0);

  useEffect(() => {
    activeFriendRef.current = activeFriend;
  }, [activeFriend]);

  useEffect(() => {
    recordSecondsRef.current = recordSeconds;
  }, [recordSeconds]);

  useEffect(() => {
    if (!activeFriend && friends.length > 0) {
      setActiveFriend(friends[0]);
    } else if (
      activeFriend &&
      !friends.some((f) => f.id === activeFriend.id)
    ) {
      setActiveFriend(friends[0] || null);
    }
  }, [friends, activeFriend]);

  // Clear reply target when switching chats
  useEffect(() => {
    setReplyTarget(null);
  }, [activeFriend?.id]);

  const appendUniqueMessage = useCallback((rawMsg) => {
    const msg = normalizeMsg(rawMsg);
    if (!msg) return;
    setMessages((prev) => {
      if (prev.some((item) => item.id && msg.id && item.id === msg.id)) {
        return prev;
      }
      return [...prev, msg];
    });
  }, []);

  // Connect Socket.io (polling first so Render free tier handshake stays reliable)
  useEffect(() => {
    if (!user?.id) return;

    const socket = io(SOCKET_BASE_URL, {
      transports: ["polling", "websocket"],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      withCredentials: true,
    });

    socketRef.current = socket;

    const registerUser = () => {
      socket.emit("register", user.id);
      socket.emit("join", user.id);
    };

    socket.on("connect", registerUser);
    registerUser();

    const handleIncoming = (raw) => {
      const msg = normalizeMsg(raw);
      if (!msg) return;

      const currentFriend = activeFriendRef.current;
      const isCurrentChat =
        currentFriend &&
        ((msg.senderId === user.id && msg.receiverId === currentFriend.id) ||
          (msg.senderId === currentFriend.id && msg.receiverId === user.id));

      if (isCurrentChat) {
        appendUniqueMessage(msg);
      }

      if (msg.senderId && msg.senderId !== user.id) {
        const senderObj = friends.find((f) => f.id === msg.senderId);
        const senderLabel =
          senderObj?.name || senderObj?.username || "New Message";
        const preview =
          msg.type === "text"
            ? msg.text
            : msg.type === "audio" || msg.type === "voice"
            ? "Sent a voice message"
            : msg.type === "video"
            ? "Sent a video"
            : msg.type === "gif"
            ? "Sent a GIF"
            : msg.type === "sketch"
            ? "Sent a sketch"
            : msg.type === "sticker"
            ? `Sent a sticker ${msg.text || ""}`
            : "Sent a photo";

        if (!isCurrentChat || document.hidden) {
          onNotify?.(senderLabel, preview);
        }
      }
    };

    socket.on("receive_message", handleIncoming);
    socket.on("new_message", handleIncoming);

    return () => {
      socket.off("connect", registerUser);
      socket.off("receive_message", handleIncoming);
      socket.off("new_message", handleIncoming);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user?.id, friends, appendUniqueMessage, onNotify]);

  const fetchMessages = useCallback(
    async (showLoader = false) => {
      if (!user?.id || !activeFriend?.id) {
        setMessages([]);
        return;
      }
      if (showLoader) setLoadingMsgs(true);
      try {
        const { data } = await axios.get(
          `${API_BASE_URL}/messages/${user.id}/${activeFriend.id}`
        );
        const list = Array.isArray(data) ? data : data.messages || [];
        setMessages(list.map(normalizeMsg).filter(Boolean));
      } catch {
        if (showLoader) setMessages([]);
      } finally {
        if (showLoader) setLoadingMsgs(false);
      }
    },
    [user?.id, activeFriend?.id]
  );

  useEffect(() => {
    setSendError("");
    fetchMessages(true);
  }, [fetchMessages]);

  useEffect(() => {
    if (!user?.id || !activeFriend?.id) return;
    const timer = setInterval(() => {
      fetchMessages(false);
    }, 3000);
    return () => clearInterval(timer);
  }, [user?.id, activeFriend?.id, fetchMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, activeFriend?.id]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target)) {
        setToolsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const cleanupRecordingResources = useCallback(() => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((track) => track.stop());
      audioStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setRecording(false);
    setRecordSeconds(0);
    recordSecondsRef.current = 0;
  }, []);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (audioStreamRef.current) {
        audioStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const dispatchMessage = useCallback(
    async ({ type = "text", content = "", mediaUrl = "", duration = 0 }) => {
      if (!user?.id || !activeFriend?.id) return;
      if (type === "text" && !content.trim()) return;
      if (
        (type === "audio" ||
          type === "video" ||
          type === "image" ||
          type === "gif" ||
          type === "sketch") &&
        !mediaUrl
      ) {
        return;
      }

      setSending(true);
      setSendError("");

      const fallbackText =
        type === "audio"
          ? `Voice message (${formatDuration(duration)})`
          : type === "video"
          ? "Video"
          : type === "gif"
          ? "GIF"
          : type === "sketch"
          ? "Sketch"
          : type === "sticker"
          ? "Sticker"
          : type === "image"
          ? "Photo"
          : "";

      const finalText =
        type === "text"
          ? content.trim()
          : (content || "").trim() || fallbackText;

      const formattedReply = replyTarget
        ? {
            id: replyTarget.id,
            senderId: replyTarget.senderId,
            senderName:
              replyTarget.senderId === user.id
                ? user.name || "You"
                : activeFriend?.name || activeFriend?.username || "Friend",
            type: replyTarget.type,
            text: getReplyPreviewLabel(replyTarget),
            mediaUrl: replyTarget.mediaUrl || "",
          }
        : null;

      const payload = {
        senderId: user.id,
        receiverId: activeFriend.id,
        type,
        text: finalText,
        content: finalText,
        mediaUrl,
        duration,
        replyTo: formattedReply,
        replyToId: formattedReply?.id || undefined,
      };

      try {
        const { data } = await axios.post(
          `${API_BASE_URL}/messages/send`,
          payload
        );
        const savedRaw = data?.message || data?.data || data || payload;
        const savedMsg = normalizeMsg({
          ...payload,
          ...savedRaw,
          senderId: savedRaw.senderId || payload.senderId,
          receiverId: savedRaw.receiverId || payload.receiverId,
          text: savedRaw.text ?? savedRaw.content ?? payload.text,
          content: savedRaw.content ?? savedRaw.text ?? payload.content,
          mediaUrl: savedRaw.mediaUrl || payload.mediaUrl,
          replyTo: savedRaw.replyTo || formattedReply,
        });

        appendUniqueMessage(savedMsg);
        socketRef.current?.emit("send_message", savedMsg);
        if (type === "text") setText("");
        setReplyTarget(null);
      } catch (err) {
        const errMsg =
          err?.response?.data?.message ||
          err?.message ||
          "Message send failed. Check backend connection.";
        setSendError(errMsg);
      } finally {
        setSending(false);
      }
    },
    [user?.id, user?.name, activeFriend, replyTarget, appendUniqueMessage]
  );

  const startVoiceRecording = async () => {
    if (recording || sending || !activeFriend?.id) return;
    setSendError("");
    setToolsOpen(false);

    if (
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setSendError("Voice recording is not supported on this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;
      audioChunksRef.current = [];

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      recordSecondsRef.current = 0;

      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          recordSecondsRef.current = next;
          return next;
        });
      }, 1000);
    } catch {
      cleanupRecordingResources();
      setSendError("Microphone permission denied or unavailable.");
    }
  };

  const cancelVoiceRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      try {
        recorder.stop();
      } catch {
        // ignore stop error
      }
    }
    cleanupRecordingResources();
  };

  const sendVoiceRecording = () => {
    const recorder = mediaRecorderRef.current;
    const finalDuration = recordSecondsRef.current || 1;

    if (!recorder) {
      cleanupRecordingResources();
      return;
    }

    recorder.onstop = () => {
      const mimeType = recorder.mimeType || "audio/webm";
      const blob = new Blob(audioChunksRef.current, { type: mimeType });
      cleanupRecordingResources();

      if (blob.size === 0) {
        setSendError("Empty voice recording. Please try again.");
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          dispatchMessage({
            type: "audio",
            content: `Voice message (${formatDuration(finalDuration)})`,
            mediaUrl: reader.result,
            duration: finalDuration,
          });
        }
      };
      reader.readAsDataURL(blob);
    };

    try {
      recorder.stop();
    } catch {
      cleanupRecordingResources();
    }
  };

  const handleSendText = (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    dispatchMessage({ type: "text", content: text });
  };

  const handleImageOrGifUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isGif =
      file.type === "image/gif" || /\.gif$/i.test(file.name || "");

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        dispatchMessage({
          type: isGif ? "gif" : "image",
          content: isGif ? "GIF" : "Photo",
          mediaUrl: reader.result,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
    setToolsOpen(false);
  };

  const handleVideoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        dispatchMessage({
          type: "video",
          content: "Video",
          mediaUrl: reader.result,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
    setToolsOpen(false);
  };

  const sortedFriends = useMemo(() => friends, [friends]);

  const senderDisplayName = activeFriend?.name || activeFriend?.username || "F";
  const senderInitial = senderDisplayName.trim().charAt(0).toUpperCase() || "F";

  const renderQuotedReply = (reply, isMine) => {
    if (!reply) return null;
    const who =
      reply.senderName ||
      (reply.senderId === user.id ? user.name || "You" : senderDisplayName);
    return (
      <div
        className={`mb-2 px-3 py-1.5 rounded-xl border-l-2 text-xs ${
          isMine
            ? "bg-black/20 border-white/70 text-white/90"
            : "bg-slate-900/75 border-violet-400 text-slate-300"
        }`}
      >
        <p className="font-semibold text-[11px] opacity-90 truncate">{who}</p>
        <p className="truncate opacity-85">{reply.text || "Message"}</p>
      </div>
    );
  };

  const renderMessageBody = (m) => {
    const src =
      m.mediaUrl ||
      (m.type !== "text" && m.type !== "sticker" ? m.text : "");

    if (m.type === "video") {
      return (
        <video
          controls
          playsInline
          preload="metadata"
          src={src}
          className="rounded-xl max-h-72 w-auto max-w-full bg-black"
        />
      );
    }

    if (m.type === "gif" || isGifUrlOrData(src)) {
      return (
        <img
          src={src}
          alt="GIF"
          className="rounded-xl max-h-72 w-auto object-contain"
        />
      );
    }

    if (m.type === "image" || m.type === "sketch") {
      return (
        <img
          src={src}
          alt={m.type}
          className="rounded-xl max-h-72 w-auto object-contain"
        />
      );
    }

    if (m.type === "audio" || m.type === "voice") {
      return (
        <div className="flex flex-col gap-1 min-w-[210px] max-w-full">
          <audio
            controls
            preload="metadata"
            src={src}
            className="w-full h-9"
          />
          {m.duration > 0 && (
            <span className="text-[11px] opacity-80">
              {formatDuration(m.duration)}
            </span>
          )}
        </div>
      );
    }

    if (m.type === "sticker") {
      const val = m.text || "";
      if (val.startsWith("data:") || val.startsWith("http")) {
        return (
          <img
            src={val}
            alt="Sticker"
            className="w-28 h-28 object-contain"
          />
        );
      }
      return <span className="text-4xl leading-none block">{val}</span>;
    }

    return <span>{m.text}</span>;
  };

  return (
    <div className="flex-1 flex min-h-0 bg-[#070b14] relative">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-80 flex-col bg-slate-900/60 border-r border-white/10 shrink-0">
        <div className="p-4 border-b border-white/10 flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-wide text-slate-200 uppercase">
            Chats ({sortedFriends.length})
          </h2>
          <button
            type="button"
            onClick={onOpenFriends}
            className="text-xs font-medium text-violet-400 hover:text-violet-300 cursor-pointer"
          >
            Manage
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/5">
          {sortedFriends.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-400 space-y-3">
              <p>No friends added yet.</p>
              <button
                type="button"
                onClick={onOpenFriends}
                className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer"
              >
                Find Friends
              </button>
            </div>
          ) : (
            sortedFriends.map((f) => {
              const isSelected = activeFriend?.id === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActiveFriend(f)}
                  className={`w-full px-4 py-3 flex items-center gap-3 text-left transition cursor-pointer ${
                    isSelected
                      ? "bg-violet-600/20 border-l-2 border-violet-400"
                      : "hover:bg-white/5"
                  }`}
                >
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 overflow-hidden flex items-center justify-center text-sm font-bold uppercase shrink-0">
                    {f.profilePic ? (
                      <img
                        src={f.profilePic}
                        alt={f.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      f.name?.charAt(0)
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white truncate">
                      {f.name}
                    </p>
                    <p className="text-xs text-slate-400 truncate">
                      @{f.username}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Mobile Friend Switcher Overlay */}
      {mobileFriendPickerOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex flex-col">
          <div className="h-14 px-4 bg-slate-900 border-b border-white/10 flex items-center justify-between">
            <span className="text-base font-semibold text-white">
              Select Friend
            </span>
            <button
              type="button"
              onClick={() => setMobileFriendPickerOpen(false)}
              className="p-2 rounded-full bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto bg-slate-950 divide-y divide-white/5">
            {sortedFriends.length === 0 ? (
              <div className="p-8 text-center space-y-4">
                <p className="text-sm text-slate-400">
                  No friends in your list yet.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setMobileFriendPickerOpen(false);
                    onOpenFriends?.();
                  }}
                  className="px-4 py-2.5 rounded-xl bg-violet-600 text-white text-sm font-semibold cursor-pointer"
                >
                  Open Friends
                </button>
              </div>
            ) : (
              sortedFriends.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setActiveFriend(f);
                    setMobileFriendPickerOpen(false);
                  }}
                  className="w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-white/5 active:bg-violet-600/20 transition cursor-pointer"
                >
                  <div className="w-11 h-11 rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 overflow-hidden flex items-center justify-center text-sm font-bold uppercase shrink-0">
                    {f.profilePic ? (
                      <img
                        src={f.profilePic}
                        alt={f.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      f.name?.charAt(0)
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-medium text-white truncate">
                      {f.name}
                    </p>
                    <p className="text-xs text-violet-300 truncate">
                      @{f.username}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Main Chat Area */}
      <section className="flex-1 flex flex-col min-w-0 min-h-0">
        {!activeFriend ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-violet-600/15 border border-violet-500/30 flex items-center justify-center">
              <MessageSquare className="w-7 h-7 text-violet-400" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-semibold text-white">
                Start a Conversation
              </h3>
              <p className="text-sm text-slate-400 max-w-xs">
                Open Friends to add or pick someone to chat with.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                friends.length > 0
                  ? setMobileFriendPickerOpen(true)
                  : onOpenFriends?.()
              }
              className="px-5 py-2.5 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-sm font-semibold shadow-lg shadow-violet-600/20 cursor-pointer"
            >
              {friends.length > 0 ? "Choose Friend" : "Find Friends"}
            </button>
          </div>
        ) : (
          <>
            {/* Compact Chat Top Bar */}
            <div className="h-14 px-3 sm:px-5 bg-slate-900/65 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileFriendPickerOpen(true)}
                  title="Switch Friend"
                  className="md:hidden p-1.5 -ml-1 rounded-full text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 overflow-hidden flex items-center justify-center text-xs font-bold uppercase shrink-0">
                  {activeFriend.profilePic ? (
                    <img
                      src={activeFriend.profilePic}
                      alt={activeFriend.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    activeFriend.name?.charAt(0)
                  )}
                </div>

                <div className="min-w-0">
                  <p className="text-sm sm:text-base font-semibold text-white truncate leading-tight">
                    {activeFriend.name}
                  </p>
                  <p className="text-xs text-slate-400 truncate">
                    @{activeFriend.username}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setMobileFriendPickerOpen(true)}
                className="md:hidden px-3 py-1.5 rounded-full bg-slate-800/90 hover:bg-slate-700 border border-white/10 text-xs font-medium text-violet-300 flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Friends</span>
              </button>
            </div>

            {/* Messages Scrollable Area */}
            <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-3">
              {sendError && (
                <div className="px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-2">
                  <span>{sendError}</span>
                  <button
                    type="button"
                    onClick={() => setSendError("")}
                    className="text-rose-300 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {loadingMsgs ? (
                <div className="h-full flex items-center justify-center gap-2 text-sm text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
                  <span>Loading messages...</span>
                </div>
              ) : messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-sm text-slate-400 text-center px-4">
                  Say hi to {activeFriend.name} to start chatting.
                </div>
              ) : (
                messages.map((m, idx) => {
                  const isMine = m.senderId === user.id;
                  return (
                    <div
                      key={m.id || idx}
                      className={`group flex items-end gap-2 ${
                        isMine ? "justify-end" : "justify-start"
                      }`}
                    >
                      {/* Incoming sender avatar/initial circle shown only for messages coming from friend */}
                      {!isMine && (
                        <div
                          title={senderDisplayName}
                          className="w-7 h-7 rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 border border-white/15 overflow-hidden flex items-center justify-center text-[11px] font-bold text-white uppercase shrink-0 mb-0.5"
                        >
                          {activeFriend?.profilePic ? (
                            <img
                              src={activeFriend.profilePic}
                              alt={senderDisplayName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            senderInitial
                          )}
                        </div>
                      )}

                      {/* Reply button on left of sent messages */}
                      {isMine && (
                        <button
                          type="button"
                          onClick={() => setReplyTarget(m)}
                          title="Reply to message"
                          aria-label="Reply to message"
                          className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition cursor-pointer shrink-0"
                        >
                          <CornerUpLeft className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <div
                        className={`max-w-[80%] sm:max-w-[65%] rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed break-words shadow-sm ${
                          isMine
                            ? "bg-gradient-to-br from-violet-600 to-indigo-600 text-white rounded-br-sm"
                            : "bg-slate-800/90 border border-white/10 text-slate-100 rounded-bl-sm"
                        }`}
                      >
                        {renderQuotedReply(m.replyTo, isMine)}
                        {renderMessageBody(m)}
                      </div>

                      {/* Reply button on right of incoming messages */}
                      {!isMine && (
                        <button
                          type="button"
                          onClick={() => setReplyTarget(m)}
                          title="Reply to message"
                          aria-label="Reply to message"
                          className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition cursor-pointer shrink-0"
                        >
                          <CornerUpLeft className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Composer */}
            <div
              ref={toolsRef}
              className="p-2.5 sm:px-5 sm:py-3.5 bg-slate-900/85 backdrop-blur-xl border-t border-white/10 relative shrink-0"
            >
              {/* Active Reply Preview Bar */}
              {replyTarget && (
                <div className="mb-2 px-3.5 py-2 rounded-2xl bg-slate-800/90 border-l-2 border-violet-400 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-violet-300 truncate">
                      Replying to{" "}
                      {replyTarget.senderId === user.id
                        ? user.name || "You"
                        : senderDisplayName}
                    </p>
                    <p className="text-xs text-slate-300 truncate">
                      {getReplyPreviewLabel(replyTarget)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    aria-label="Cancel reply"
                    className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Pop-over menu behind `+` icon: Voice, GIF/Sticker, Sketch, Snap, Photo/GIF, Video */}
              {toolsOpen && !recording && (
                <div className="mb-2.5 p-2 bg-slate-900/95 border border-white/15 rounded-2xl shadow-2xl flex items-center justify-around sm:justify-start sm:gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={startVoiceRecording}
                    className="flex flex-col sm:flex-row items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-white/10 text-xs sm:text-sm font-medium text-slate-200 cursor-pointer"
                  >
                    <Mic className="w-4 h-4 text-rose-400" />
                    <span>Voice</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setToolsOpen(false);
                      setShowStickerModal(true);
                    }}
                    className="flex flex-col sm:flex-row items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-white/10 text-xs sm:text-sm font-medium text-slate-200 cursor-pointer"
                  >
                    <Smile className="w-4 h-4 text-amber-400" />
                    <span>GIF / Sticker</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setToolsOpen(false);
                      setShowSketchModal(true);
                    }}
                    className="flex flex-col sm:flex-row items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-white/10 text-xs sm:text-sm font-medium text-slate-200 cursor-pointer"
                  >
                    <Brush className="w-4 h-4 text-violet-400" />
                    <span>Sketch</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setToolsOpen(false);
                      setShowCameraModal(true);
                    }}
                    className="flex flex-col sm:flex-row items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-white/10 text-xs sm:text-sm font-medium text-slate-200 cursor-pointer"
                  >
                    <Camera className="w-4 h-4 text-emerald-400" />
                    <span>Snap</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex flex-col sm:flex-row items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-white/10 text-xs sm:text-sm font-medium text-slate-200 cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4 text-sky-400" />
                    <span>Photo / GIF</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="flex flex-col sm:flex-row items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-white/10 text-xs sm:text-sm font-medium text-slate-200 cursor-pointer"
                  >
                    <Film className="w-4 h-4 text-fuchsia-400" />
                    <span>Video</span>
                  </button>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,image/gif"
                onChange={handleImageOrGifUpload}
                className="hidden"
              />

              <input
                ref={videoInputRef}
                type="file"
                accept="video/*"
                onChange={handleVideoUpload}
                className="hidden"
              />

              {recording ? (
                <div className="flex items-center justify-between gap-2 w-full px-3 py-2 rounded-full bg-rose-500/15 border border-rose-500/40">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                    <span className="text-sm font-semibold text-rose-200 tabular-nums">
                      {formatDuration(recordSeconds)}
                    </span>
                    <span className="text-xs text-slate-300 truncate">
                      Recording voice...
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={cancelVoiceRecording}
                      aria-label="Cancel voice recording"
                      className="w-9 h-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={sendVoiceRecording}
                      disabled={sending}
                      aria-label="Send voice note"
                      className="px-3.5 h-9 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Send</span>
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSendText}
                  className="flex items-center gap-2 w-full"
                >
                  <button
                    type="button"
                    onClick={() => setToolsOpen((prev) => !prev)}
                    aria-label="More options"
                    className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 transition cursor-pointer ${
                      toolsOpen
                        ? "bg-violet-600/25 border-violet-400 text-violet-300"
                        : "bg-slate-800/90 border-white/10 text-slate-300 hover:text-white"
                    }`}
                  >
                    {toolsOpen ? (
                      <X className="w-5 h-5" />
                    ) : (
                      <Plus className="w-5 h-5" />
                    )}
                  </button>

                  <input
                    type="text"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={
                      replyTarget
                        ? "Write a reply..."
                        : "Write a message..."
                    }
                    className="flex-1 min-w-0 px-4 py-2.5 bg-slate-800/85 border border-white/10 focus:border-violet-400/70 rounded-full text-[15px] text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/20 transition"
                  />

                  <button
                    type="submit"
                    disabled={!text.trim() || sending}
                    aria-label="Send message"
                    className="w-10 h-10 rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-40 text-white flex items-center justify-center shrink-0 shadow-md shadow-violet-600/25 transition cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              )}
            </div>
          </>
        )}
      </section>

      {/* Modals */}
      {showSketchModal && (
        <SketchPadModal
          onClose={() => setShowSketchModal(false)}
          onSendSketch={(dataUrl) => {
            setShowSketchModal(false);
            dispatchMessage({
              type: "sketch",
              content: "Sketch",
              mediaUrl: dataUrl,
            });
          }}
        />
      )}

      {showCameraModal && (
        <SnapCameraModal
          onClose={() => setShowCameraModal(false)}
          onCapture={(dataUrl) => {
            setShowCameraModal(false);
            dispatchMessage({
              type: "image",
              content: "Snap",
              mediaUrl: dataUrl,
            });
          }}
        />
      )}

      {showStickerModal && (
        <StickerPickerModal
          onClose={() => setShowStickerModal(false)}
          onSelectSticker={(sticker) => {
            setShowStickerModal(false);
            const isUrlOrGif =
              typeof sticker === "string" &&
              (sticker.startsWith("http") ||
                sticker.startsWith("data:") ||
                isGifUrlOrData(sticker));
            if (isUrlOrGif) {
              dispatchMessage({
                type: isGifUrlOrData(sticker) ? "gif" : "sticker",
                content: isGifUrlOrData(sticker) ? "GIF" : "Sticker",
                mediaUrl: sticker,
              });
            } else {
              dispatchMessage({ type: "sticker", content: sticker });
            }
          }}
        />
      )}
    </div>
  );
}
