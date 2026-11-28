"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import axios from "axios";
import { io } from "socket.io-client";
import SketchPadModal from "./SketchPadModal";
import FullScreenSketchOverlay from "./FullScreenSketchOverlay";
import StickerPickerModal from "./StickerPickerModal";
import SnapCameraModal from "./SnapCameraModal";
import {
  Send,
  PenTool,
  Mic,
  Square,
  Paperclip,
  FileText,
  Users,
  MessageSquare,
  Ban,
  Unlock,
  Smile,
  Video,
  Sparkles,
  Pencil,
  Trash2,
  Check,
  X,
  Loader2,
} from "lucide-react";

const SOCKET_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api").replace(
  /\/api\/?$/,
  ""
);
const MSG_API = `${process.env.NEXT_PUBLIC_API_URL}/messages`;
const FRIENDS_API = `${process.env.NEXT_PUBLIC_API_URL}/friends`;

const QUICK_EMOJIS = ["👍", "❤️", "😂", "🔥", "😮", "👏"];

const SNAP_FILTER_MAP = {
  Normal: "none",
  Vibrant: "saturate(1.65) contrast(1.12)",
  Neon: "hue-rotate(265deg) saturate(1.8) contrast(1.2)",
  Retro: "sepia(0.75) contrast(1.08)",
  "Cool Cyber": "hue-rotate(180deg) saturate(1.35)",
};

export default function ChatWorkspace({ user, friends, onOpenFriends, onSync }) {
  const [selectedFriend, setSelectedFriend] = useState(null);
  const [messages, setMessages] = useState([]);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [blockedByThem, setBlockedByThem] = useState(false);
  const [blockLoading, setBlockLoading] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);
  const [text, setText] = useState("");
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [sending, setSending] = useState(false);

  // Per-message Edit & Reaction state
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editDraftText, setEditDraftText] = useState("");
  const [openReactionMsgId, setOpenReactionMsgId] = useState(null);

  const [showSketchModal, setShowSketchModal] = useState(false);
  const [showStickerModal, setShowStickerModal] = useState(false);
  const [showSnapModal, setShowSnapModal] = useState(false);
  const [activeFullSketch, setActiveFullSketch] = useState(null); // { url, label, key, canReply }

  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);

  const fileInputRef = useRef(null);
  const socketRef = useRef(null);
  const bottomRef = useRef(null);
  const selectedFriendRef = useRef(null);
  const blockedStateRef = useRef({ blockedByMe: false, blockedByThem: false });
  const seenSketchIdsRef = useRef(new Set());

  useEffect(() => {
    selectedFriendRef.current = selectedFriend;
  }, [selectedFriend]);

  useEffect(() => {
    blockedStateRef.current = { blockedByMe, blockedByThem };
  }, [blockedByMe, blockedByThem]);

  useEffect(() => {
    if (!selectedFriend && friends.length > 0) {
      setSelectedFriend(friends[0]);
    } else if (selectedFriend) {
      const updated = friends.find((f) => f.id === selectedFriend.id);
      if (updated) {
        setSelectedFriend(updated);
      } else {
        setSelectedFriend(friends[0] || null);
      }
    }
  }, [friends, selectedFriend]);

  const triggerFullScreenSketch = useCallback(
    (url, label = "Sketch", canReply = false) => {
      if (!url) return;
      setActiveFullSketch({
        url,
        label,
        canReply,
        key: `${Date.now()}-${Math.random()}`,
      });
    },
    []
  );

  const fetchConversation = useCallback(
    async ({ silent = false } = {}) => {
      const active = selectedFriendRef.current;
      if (!user?.id || !active?.id) {
        setMessages([]);
        return;
      }
      if (!silent) setLoadingMsgs(true);
      try {
        const { data } = await axios.get(`${MSG_API}/${user.id}/${active.id}`);
        const isBlockedNow = Boolean(data.blockedByMe || data.blockedByThem);
        setBlockedByMe(Boolean(data.blockedByMe));
        setBlockedByThem(Boolean(data.blockedByThem));

        if (isBlockedNow) {
          setMessages([]);
          return;
        }

        const incomingList = data.messages || [];
        incomingList.forEach((m) => {
          if (m.type === "sketch" && m._id) {
            seenSketchIdsRef.current.add(m._id);
          }
        });

        setMessages(incomingList);
      } catch {
        if (!silent) setMessages([]);
      } finally {
        if (!silent) setLoadingMsgs(false);
      }
    },
    [user?.id]
  );

  useEffect(() => {
    if (!user?.id) return;
    const socket = io(SOCKET_URL, { withCredentials: true });
    socketRef.current = socket;

    socket.emit("join_user", user.id);

    socket.on("new_message", (incoming) => {
      if (blockedStateRef.current.blockedByMe || blockedStateRef.current.blockedByThem) {
        return;
      }

      // Receiver ke pure screen par 10s sketch overlay + Reply with Sketch option
      if (
        incoming.type === "sketch" &&
        incoming.sender !== user.id &&
        incoming._id &&
        !seenSketchIdsRef.current.has(incoming._id)
      ) {
        seenSketchIdsRef.current.add(incoming._id);
        triggerFullScreenSketch(
          incoming.attachmentData,
          `${selectedFriendRef.current?.name || "Friend"} sent a Sketch`,
          true
        );
      }

      const active = selectedFriendRef.current;
      if (!active) return;
      const matchesConversation =
        (incoming.sender === user.id && incoming.receiver === active.id) ||
        (incoming.sender === active.id && incoming.receiver === user.id);

      if (matchesConversation) {
        setMessages((prev) => {
          if (prev.some((m) => m._id === incoming._id)) return prev;
          return [...prev, incoming];
        });
      }
    });

    socket.on("message_updated", (updatedMsg) => {
      const active = selectedFriendRef.current;
      if (!active) return;
      const matchesConversation =
        (updatedMsg.sender === user.id && updatedMsg.receiver === active.id) ||
        (updatedMsg.sender === active.id && updatedMsg.receiver === user.id);
      if (!matchesConversation) return;

      setMessages((prev) =>
        prev.map((m) => (m._id === updatedMsg._id ? updatedMsg : m))
      );
    });

    socket.on("message_deleted", ({ messageId, sender, receiver }) => {
      const active = selectedFriendRef.current;
      if (!active) return;
      const matchesConversation =
        (sender === user.id && receiver === active.id) ||
        (sender === active.id && receiver === user.id);
      if (!matchesConversation) return;

      setMessages((prev) => prev.filter((m) => m._id !== messageId));
    });

    socket.on("conversation_deleted", ({ userId: a, friendId: b }) => {
      const active = selectedFriendRef.current;
      if (!active) return;
      const matchesConversation =
        (a === user.id && b === active.id) || (a === active.id && b === user.id);
      if (matchesConversation) {
        setMessages([]);
      }
    });

    socket.on("block_status_changed", () => {
      fetchConversation({ silent: false });
      onSync?.();
    });

    return () => {
      socket.disconnect();
    };
  }, [user?.id, fetchConversation, onSync, triggerFullScreenSketch]);

  useEffect(() => {
    setEditingMsgId(null);
    setOpenReactionMsgId(null);
    fetchConversation({ silent: false });
    if (!selectedFriend?.id) return;

    const interval = setInterval(() => {
      fetchConversation({ silent: true });
    }, 2500);

    return () => clearInterval(interval);
  }, [selectedFriend?.id, fetchConversation]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const isBlockedEitherWay = blockedByMe || blockedByThem;

  const handleToggleBlock = async () => {
    if (!selectedFriend?.id || blockLoading) return;
    setBlockLoading(true);
    try {
      if (blockedByMe) {
        await axios.post(`${FRIENDS_API}/unblock/${selectedFriend.id}`, {
          userId: user.id,
        });
        setBlockedByMe(false);
        await fetchConversation({ silent: false });
      } else {
        await axios.post(`${FRIENDS_API}/block/${selectedFriend.id}`, {
          userId: user.id,
        });
        setBlockedByMe(true);
        setMessages([]);
      }
      onSync?.();
    } finally {
      setBlockLoading(false);
    }
  };

  const handleDeleteEntireChat = async () => {
    if (!selectedFriend?.id || clearingChat) return;
    setClearingChat(true);
    try {
      await axios.delete(`${MSG_API}/conversation/${user.id}/${selectedFriend.id}`);
      setMessages([]);
    } catch (err) {
      alert(err.response?.data?.message || "Failed to delete chat for everyone.");
    } finally {
      setClearingChat(false);
    }
  };

  const handleDeleteSingleMessage = async (messageId) => {
    try {
      await axios.delete(`${MSG_API}/${messageId}`, {
        data: { userId: user.id },
      });
      setMessages((prev) => prev.filter((m) => m._id !== messageId));
    } catch (err) {
      alert(err.response?.data?.message || "Failed to delete message.");
    }
  };

  const handleSaveEditMessage = async (messageId) => {
    if (!editDraftText.trim()) return;
    try {
      const { data } = await axios.put(`${MSG_API}/edit/${messageId}`, {
        userId: user.id,
        text: editDraftText.trim(),
      });
      setMessages((prev) =>
        prev.map((m) => (m._id === messageId ? data.message : m))
      );
      setEditingMsgId(null);
      setEditDraftText("");
    } catch (err) {
      alert(err.response?.data?.message || "Failed to edit message.");
    }
  };

  const handleReactMessage = async (messageId, emoji) => {
    try {
      const { data } = await axios.post(`${MSG_API}/react/${messageId}`, {
        userId: user.id,
        emoji,
      });
      setMessages((prev) =>
        prev.map((m) => (m._id === messageId ? data.message : m))
      );
      setOpenReactionMsgId(null);
    } catch (err) {
      alert(err.response?.data?.message || "Failed to react.");
    }
  };

  const postMessage = async ({
    type = "text",
    textContent = "",
    attachmentData = "",
    fileName = "",
    mimeType = "",
    filterName = "",
  }) => {
    if (!selectedFriend?.id || isBlockedEitherWay) return;
    setSending(true);
    try {
      const { data } = await axios.post(`${MSG_API}/send`, {
        senderId: user.id,
        receiverId: selectedFriend.id,
        type,
        text: textContent,
        attachmentData,
        fileName,
        mimeType,
        filterName,
      });

      const created = data.message;
      if (created?.type === "sketch" && created?._id) {
        seenSketchIdsRef.current.add(created._id);
      }

      if (!blockedStateRef.current.blockedByMe && !blockedStateRef.current.blockedByThem) {
        setMessages((prev) => {
          if (prev.some((m) => m._id === created._id)) return prev;
          return [...prev, created];
        });
      }
    } catch (err) {
      alert(err.response?.data?.message || "You blocked the user.");
    } finally {
      setSending(false);
    }
  };

  const handleTextSubmit = async (e) => {
    e.preventDefault();
    if (!text.trim() || sending || isBlockedEitherWay) return;
    const messageText = text.trim();
    setText("");
    await postMessage({ type: "text", textContent: messageText });
  };

  const handleSendSketch = async (dataUrl) => {
    setShowSketchModal(false);
    await postMessage({
      type: "sketch",
      attachmentData: dataUrl,
      fileName: "sketch.png",
      mimeType: "image/png",
    });
  };

  const handleSendSticker = async ({ url, label }) => {
    setShowStickerModal(false);
    await postMessage({
      type: "sticker",
      attachmentData: url,
      fileName: `${label}.gif`,
      mimeType: "image/gif",
      textContent: label,
    });
  };

  const handleSendSnap = async ({ dataUrl, filterName, mimeType }) => {
    setShowSnapModal(false);
    await postMessage({
      type: "snap",
      attachmentData: dataUrl,
      fileName: "snap.webm",
      mimeType,
      filterName,
    });
  };

  const handleMediaSelect = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || isBlockedEitherWay) return;

    if (file.size > 15 * 1024 * 1024) {
      alert("File must be under 15MB.");
      return;
    }

    const reader = new FileReader();
    reader.onloadend = async () => {
      const msgType = file.type.startsWith("audio/") ? "audio" : "media";
      await postMessage({
        type: msgType,
        attachmentData: reader.result,
        fileName: file.name,
        mimeType: file.type,
      });
    };
    reader.readAsDataURL(file);
  };

  const toggleAudioRecording = async () => {
    if (isBlockedEitherWay) return;
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const reader = new FileReader();
        reader.onloadend = () => {
          postMessage({
            type: "audio",
            attachmentData: reader.result,
            fileName: "voice-note.webm",
            mimeType: "audio/webm",
          });
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecording(true);
    } catch {
      alert("Microphone access denied or unavailable.");
    }
  };

  const renderMessageContent = (msg) => {
    if (editingMsgId === msg._id) {
      return (
        <div className="space-y-2 min-w-[200px]">
          <input
            type="text"
            value={editDraftText}
            onChange={(e) => setEditDraftText(e.target.value)}
            placeholder="Edit message..."
            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950/60 border border-white/25 text-xs sm:text-sm text-white focus:outline-none"
          />
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => handleSaveEditMessage(msg._id)}
              className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3 h-3" /> Save
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingMsgId(null);
                setEditDraftText("");
              }}
              className="px-2 py-1 rounded bg-black/30 hover:bg-black/50 text-[11px] flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3 h-3" /> Cancel
            </button>
          </div>
        </div>
      );
    }

    if (msg.type === "sketch") {
      return (
        <button
          type="button"
          onClick={() =>
            triggerFullScreenSketch(
              msg.attachmentData,
              "Replay Sketch (10s)",
              msg.sender !== user.id
            )
          }
          className="text-left group cursor-pointer block"
          title="Click to view full screen for 10 seconds"
        >
          <img
            src={msg.attachmentData}
            alt="Sketch"
            className="max-w-xs sm:max-w-sm rounded-xl border border-indigo-400/30 bg-slate-950 group-hover:opacity-90 transition"
          />
          <span className="text-[11px] text-indigo-200 flex items-center gap-1 mt-1">
            <Sparkles className="w-3 h-3" /> Tap to view full screen (10s)
          </span>
        </button>
      );
    }

    if (msg.type === "sticker") {
      return (
        <div className="space-y-1">
          <img
            src={msg.attachmentData}
            alt={msg.fileName || "GIF Sticker"}
            className="w-36 h-36 sm:w-40 sm:h-40 object-contain rounded-xl"
          />
          {msg.text && <span className="text-[10px] opacity-75 block">{msg.text}</span>}
        </div>
      );
    }

    if (msg.type === "snap") {
      const cssFilter = SNAP_FILTER_MAP[msg.filterName] || "none";
      return (
        <div className="space-y-1">
          <video
            controls
            src={msg.attachmentData}
            style={{ filter: cssFilter }}
            className="max-w-xs sm:max-w-sm rounded-xl border border-white/15 bg-black"
          />
          <span className="text-[10px] uppercase tracking-wider opacity-80 block">
            Snap • {msg.filterName || "Normal"}
          </span>
        </div>
      );
    }

    if (msg.type === "media" && msg.mimeType?.startsWith("image/")) {
      return (
        <img
          src={msg.attachmentData}
          alt={msg.fileName || "Shared image"}
          className="max-w-xs sm:max-w-sm rounded-xl border border-white/10 bg-slate-950"
        />
      );
    }

    if (msg.type === "audio" || msg.mimeType?.startsWith("audio/")) {
      return <audio controls src={msg.attachmentData} className="max-w-[240px] sm:max-w-xs" />;
    }

    if (msg.type === "media" && msg.mimeType?.startsWith("video/")) {
      return (
        <video
          controls
          src={msg.attachmentData}
          className="max-w-xs sm:max-w-sm rounded-xl border border-white/10"
        />
      );
    }

    if (msg.type === "media") {
      return (
        <a
          href={msg.attachmentData}
          download={msg.fileName || "attachment"}
          className="flex items-center gap-2 px-3 py-2 rounded-xl bg-black/25 hover:bg-black/40 text-xs underline"
        >
          <FileText className="w-4 h-4 shrink-0" />
          <span className="truncate max-w-[200px]">{msg.fileName || "Download File"}</span>
        </a>
      );
    }

    return <p className="text-sm whitespace-pre-wrap break-words">{msg.text}</p>;
  };

  return (
    <div className="flex-1 grid grid-cols-1 md:grid-cols-12 min-h-0 bg-slate-950">
      {/* Friends Sidebar */}
      <aside className="md:col-span-4 lg:col-span-3 bg-slate-900/70 border-b md:border-b-0 md:border-r border-slate-800 flex flex-col max-h-56 md:max-h-none overflow-y-auto">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Chats ({friends.length})
          </span>
          <button
            type="button"
            onClick={onOpenFriends}
            className="text-xs text-indigo-400 hover:underline cursor-pointer"
          >
            + Manage
          </button>
        </div>

        {friends.length === 0 ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-xs text-slate-400">
              No friends in your list yet. Search users in the top bar or open Friends to connect.
            </p>
            <button
              type="button"
              onClick={onOpenFriends}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Users className="w-4 h-4" /> Find Friends
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/60">
            {friends.map((friend) => {
              const active = selectedFriend?.id === friend.id;
              return (
                <button
                  key={friend.id}
                  type="button"
                  onClick={() => setSelectedFriend(friend)}
                  className={`w-full px-4 py-3 flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                    active ? "bg-indigo-600/20 border-l-2 border-indigo-500" : "hover:bg-slate-800/60"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-indigo-600 overflow-hidden flex items-center justify-center text-sm font-bold uppercase shrink-0">
                      {friend.profilePic ? (
                        <img src={friend.profilePic} alt={friend.name} className="w-full h-full object-cover" />
                      ) : (
                        friend.name?.charAt(0)
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{friend.name}</p>
                      <p className="text-xs text-slate-400 truncate">@{friend.username}</p>
                    </div>
                  </div>
                  {friend.isBlocked && (
                    <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-semibold shrink-0">
                      Blocked
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* Active Chat Area */}
      <section className="md:col-span-8 lg:col-span-9 flex flex-col min-h-[420px]">
        {!selectedFriend ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-400 space-y-2">
            <MessageSquare className="w-10 h-10 text-indigo-400/70" />
            <p className="text-sm font-medium text-slate-200">Select a friend to start chatting</p>
            <p className="text-xs text-slate-400">
              Send text, 10s live sketches, GIF stickers, filtered snaps, voice notes, and media.
            </p>
          </div>
        ) : (
          <>
            {/* Chat Header */}
            <div className="px-4 sm:px-5 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-full bg-indigo-600 overflow-hidden flex items-center justify-center text-xs font-bold uppercase shrink-0">
                  {selectedFriend.profilePic ? (
                    <img
                      src={selectedFriend.profilePic}
                      alt={selectedFriend.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    selectedFriend.name?.charAt(0)
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-white truncate">{selectedFriend.name}</p>
                  <p className="text-xs text-indigo-400 truncate">@{selectedFriend.username}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={clearingChat || messages.length === 0}
                  onClick={handleDeleteEntireChat}
                  title="Delete entire conversation for everyone"
                  className="px-3 py-1.5 rounded-xl bg-red-600/15 hover:bg-red-600/30 disabled:opacity-40 text-red-300 border border-red-500/30 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                >
                  {clearingChat ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">Delete Chat for Everyone</span>
                  <span className="sm:hidden">Delete All</span>
                </button>

                <button
                  type="button"
                  disabled={blockLoading}
                  onClick={handleToggleBlock}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                    blockedByMe
                      ? "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30"
                      : "bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border-rose-500/30"
                  }`}
                >
                  {blockLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : blockedByMe ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" /> Unblock
                    </>
                  ) : (
                    <>
                      <Ban className="w-3.5 h-3.5" /> Block
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Messages Stream */}
            <div className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-4 bg-slate-950">
              {loadingMsgs ? (
                <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-sm">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                  Loading messages...
                </div>
              ) : isBlockedEitherWay ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  {blockedByMe
                    ? "You blocked the user. Messages are hidden until you unblock."
                    : "No messages available right now."}
                </div>
              ) : messages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  No messages yet. Draw a 10s sketch, send a GIF sticker, or record a filtered snap!
                </div>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.sender === user.id;
                  const groupedReactions = (msg.reactions || []).reduce((acc, r) => {
                    acc[r.emoji] = (acc[r.emoji] || 0) + 1;
                    return acc;
                  }, {});

                  return (
                    <div
                      key={msg._id}
                      className={`group flex flex-col ${isMine ? "items-end" : "items-start"}`}
                    >
                      <div className="relative flex items-center gap-1.5 max-w-[85%] sm:max-w-md">
                        {/* Action toolbar: React, Edit, Delete */}
                        <div
                          className={`order-1 ${
                            isMine ? "order-first" : "order-last"
                          } flex items-center gap-1 opacity-80 sm:opacity-0 group-hover:opacity-100 transition`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setOpenReactionMsgId((prev) => (prev === msg._id ? null : msg._id))
                            }
                            title="React"
                            className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 cursor-pointer"
                          >
                            <Smile className="w-3.5 h-3.5" />
                          </button>

                          {isMine && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsgId(msg._id);
                                setEditDraftText(msg.text || "");
                              }}
                              title="Edit message"
                              className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleDeleteSingleMessage(msg._id)}
                            title="Delete message for everyone"
                            className="p-1 rounded-lg bg-slate-800 hover:bg-red-500/20 text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {openReactionMsgId === msg._id && (
                          <div
                            className={`absolute -top-9 ${
                              isMine ? "right-0" : "left-0"
                            } z-20 px-2 py-1 rounded-full bg-slate-800 border border-slate-700 shadow-xl flex items-center gap-1`}
                          >
                            {QUICK_EMOJIS.map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => handleReactMessage(msg._id, em)}
                                className="hover:scale-125 transition text-sm cursor-pointer px-0.5"
                              >
                                {em}
                              </button>
                            ))}
                          </div>
                        )}

                        <div
                          className={`px-3.5 py-2.5 rounded-2xl shadow ${
                            isMine
                              ? "bg-indigo-600 text-white rounded-br-sm"
                              : "bg-slate-800 text-slate-100 rounded-bl-sm"
                          }`}
                        >
                          {renderMessageContent(msg)}
                          <div className="flex items-center justify-end gap-1.5 text-[10px] opacity-65 mt-1">
                            {msg.edited && <span>(edited)</span>}
                            <span>
                              {new Date(msg.createdAt).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                        </div>
                      </div>

                      {Object.keys(groupedReactions).length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 mt-1 px-1">
                          {Object.entries(groupedReactions).map(([emoji, count]) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => handleReactMessage(msg._id, emoji)}
                              className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 hover:border-indigo-500 text-xs flex items-center gap-1 cursor-pointer"
                            >
                              <span>{emoji}</span>
                              <span className="text-[10px] text-slate-300 font-semibold">{count}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* Blocked Composer vs Full Composer */}
            {blockedByMe ? (
              <div className="p-3 sm:p-4 bg-slate-900 border-t border-slate-800 flex items-center justify-between gap-3">
                <div className="flex-1 px-4 py-2.5 bg-slate-800/80 border border-rose-500/30 rounded-xl text-xs sm:text-sm text-rose-300">
                  You blocked the user
                </div>
                <button
                  type="button"
                  disabled={blockLoading}
                  onClick={handleToggleBlock}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition cursor-pointer shrink-0"
                >
                  {blockLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Unlock className="w-4 h-4" />
                  )}
                  Unblock
                </button>
              </div>
            ) : blockedByThem ? (
              <div className="p-3 sm:p-4 bg-slate-900 border-t border-slate-800">
                <div className="w-full px-4 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-xs sm:text-sm text-slate-400">
                  You cannot send messages to this user right now.
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleTextSubmit}
                className="p-2.5 sm:p-4 bg-slate-900 border-t border-slate-800 flex items-center gap-1.5 sm:gap-2"
              >
                <button
                  type="button"
                  onClick={() => setShowSketchModal(true)}
                  title="Draw Full-Screen Sketch (10s)"
                  className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-400 transition cursor-pointer shrink-0"
                >
                  <PenTool className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowStickerModal(true)}
                  title="GIF Stickers"
                  className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-400 transition cursor-pointer shrink-0"
                >
                  <Smile className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowSnapModal(true)}
                  title="Record Filtered Snap"
                  className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-fuchsia-400 transition cursor-pointer shrink-0"
                >
                  <Video className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                <button
                  type="button"
                  onClick={toggleAudioRecording}
                  title={recording ? "Stop Recording" : "Record Voice Note"}
                  className={`p-2.5 rounded-xl transition cursor-pointer shrink-0 ${
                    recording
                      ? "bg-rose-600 text-white animate-pulse"
                      : "bg-slate-800 hover:bg-slate-700 text-slate-300"
                  }`}
                >
                  {recording ? (
                    <Square className="w-4 h-4 sm:w-5 sm:h-5" />
                  ) : (
                    <Mic className="w-4 h-4 sm:w-5 sm:h-5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Attach Media / File"
                  className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer shrink-0"
                >
                  <Paperclip className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.txt"
                  onChange={handleMediaSelect}
                  className="hidden"
                />

                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={recording ? "Recording voice note..." : "Type a message..."}
                  disabled={recording}
                  className="flex-1 min-w-0 px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
                />

                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="p-2.5 sm:px-4 sm:py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-1.5 transition cursor-pointer shrink-0"
                >
                  {sending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            )}
          </>
        )}
      </section>

      {showSketchModal && (
        <SketchPadModal
          onClose={() => setShowSketchModal(false)}
          onSendSketch={handleSendSketch}
        />
      )}

      {showStickerModal && (
        <StickerPickerModal
          onClose={() => setShowStickerModal(false)}
          onSendSticker={handleSendSticker}
        />
      )}

      {showSnapModal && (
        <SnapCameraModal
          onClose={() => setShowSnapModal(false)}
          onSendSnap={handleSendSnap}
        />
      )}

      {activeFullSketch && (
        <FullScreenSketchOverlay
          key={activeFullSketch.key}
          sketchUrl={activeFullSketch.url}
          senderLabel={activeFullSketch.label}
          onClose={() => setActiveFullSketch(null)}
          onReplySketch={
            activeFullSketch.canReply ? () => setShowSketchModal(true) : null
          }
        />
      )}
    </div>
  );
}