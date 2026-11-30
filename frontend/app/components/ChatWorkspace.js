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
  Users,
  MessageSquare,
  ChevronLeft,
  Loader2,
} from "lucide-react";

const normalizeMsg = (m) => {
  if (!m) return null;
  return {
    id:
      m.id ||
      m._id ||
      `${m.senderId || m.sender}-${Date.now()}-${Math.random()}`,
    senderId: m.senderId || m.sender?._id || m.sender,
    receiverId: m.receiverId || m.receiver?._id || m.receiver,
    type: m.type || "text",
    content: m.content ?? m.text ?? "",
    mediaUrl: m.mediaUrl || m.imageUrl || "",
    createdAt: m.createdAt || new Date().toISOString(),
  };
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
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");

  // Mobile: toggle friend switcher drawer only when user clicks Friends/Switch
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
  const toolsRef = useRef(null);
  const activeFriendRef = useRef(null);

  useEffect(() => {
    activeFriendRef.current = activeFriend;
  }, [activeFriend]);

  // Auto-select first friend when available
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
            ? msg.content
            : msg.type === "sketch"
            ? "Sent a sketch"
            : msg.type === "sticker"
            ? `Sent a sticker ${msg.content || ""}`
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

  // Fetch conversation messages
  useEffect(() => {
    setSendError("");
    fetchMessages(true);
  }, [fetchMessages]);

  // Fallback sync in case websocket drops or misses an event
  useEffect(() => {
    if (!user?.id || !activeFriend?.id) return;
    const timer = setInterval(() => {
      fetchMessages(false);
    }, 3000);
    return () => clearInterval(timer);
  }, [user?.id, activeFriend?.id, fetchMessages]);

  // Scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, activeFriend?.id]);

  // Close `+` tools popover on outside click
  useEffect(() => {
    const handleOutside = (e) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target)) {
        setToolsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const dispatchMessage = async ({
    type = "text",
    content = "",
    mediaUrl = "",
  }) => {
    if (!user?.id || !activeFriend?.id) return;
    if (type === "text" && !content.trim()) return;

    setSending(true);
    setSendError("");

    const payload = {
      senderId: user.id,
      receiverId: activeFriend.id,
      type,
      content: content.trim(),
      mediaUrl,
    };

    try {
      const { data } = await axios.post(`${API_BASE_URL}/messages/send`, payload);
      const savedRaw = data?.message || data?.data || data || payload;
      const savedMsg = normalizeMsg({
        ...payload,
        ...savedRaw,
        senderId: savedRaw.senderId || payload.senderId,
        receiverId: savedRaw.receiverId || payload.receiverId,
      });

      appendUniqueMessage(savedMsg);
      socketRef.current?.emit("send_message", savedMsg);
      if (type === "text") setText("");
    } catch (err) {
      const errMsg =
        err?.response?.data?.message ||
        err?.message ||
        "Message send failed. Check backend connection.";
      setSendError(errMsg);
    } finally {
      setSending(false);
    }
  };

  const handleSendText = (e) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    dispatchMessage({ type: "text", content: text });
  };

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        dispatchMessage({ type: "image", mediaUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
    setToolsOpen(false);
  };

  const sortedFriends = useMemo(() => friends, [friends]);

  return (
    <div className="flex-1 flex min-h-0 bg-[#070b14] relative">
      {/* Desktop Sidebar (Hidden on Phone View so phone chat stays clean & spacious) */}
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

      {/* Mobile Friend Switcher Overlay (Opens only when user taps Friends button in chat header) */}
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
            {/* Compact Chat Top Bar (No cluttered Manage bar on phone) */}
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

              {/* Single clean Friends switcher button on mobile */}
              <button
                type="button"
                onClick={() => setMobileFriendPickerOpen(true)}
                className="md:hidden px-3 py-1.5 rounded-full bg-slate-800/90 hover:bg-slate-700 border border-white/10 text-xs font-medium text-violet-300 flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Friends</span>
              </button>
            </div>

            {/* Messages Scrollable Area (Full width on phone with readable typography) */}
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
                      className={`flex ${isMine ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[85%] sm:max-w-[65%] rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed break-words shadow-sm ${
                          isMine
                            ? "bg-gradient-to-br from-violet-600 to-indigo-600 text-white rounded-br-sm"
                            : "bg-slate-800/90 border border-white/10 text-slate-100 rounded-bl-sm"
                        }`}
                      >
                        {m.type === "image" || m.type === "sketch" ? (
                          <img
                            src={m.mediaUrl || m.content}
                            alt={m.type}
                            className="rounded-xl max-h-72 w-auto object-contain"
                          />
                        ) : m.type === "sticker" ? (
                          <span className="text-4xl leading-none block">
                            {m.content}
                          </span>
                        ) : (
                          <span>{m.content}</span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Composer: Message Input + Send + `+` behind which extra tools live */}
            <div
              ref={toolsRef}
              className="p-2.5 sm:px-5 sm:py-3.5 bg-slate-900/85 backdrop-blur-xl border-t border-white/10 relative shrink-0"
            >
              {/* Pop-over menu behind `+` icon */}
              {toolsOpen && (
                <div className="mb-2.5 p-2 bg-slate-900/95 border border-white/15 rounded-2xl shadow-2xl flex items-center justify-around sm:justify-start sm:gap-2">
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
                    onClick={() => {
                      setToolsOpen(false);
                      setShowStickerModal(true);
                    }}
                    className="flex flex-col sm:flex-row items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-white/10 text-xs sm:text-sm font-medium text-slate-200 cursor-pointer"
                  >
                    <Smile className="w-4 h-4 text-amber-400" />
                    <span>Sticker</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex flex-col sm:flex-row items-center gap-1.5 px-3 py-2 rounded-xl hover:bg-white/10 text-xs sm:text-sm font-medium text-slate-200 cursor-pointer"
                  >
                    <ImageIcon className="w-4 h-4 text-sky-400" />
                    <span>Photo</span>
                  </button>
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="hidden"
              />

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
                  placeholder="Write a message..."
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
            dispatchMessage({ type: "sketch", mediaUrl: dataUrl });
          }}
        />
      )}

      {showCameraModal && (
        <SnapCameraModal
          onClose={() => setShowCameraModal(false)}
          onCapture={(dataUrl) => {
            setShowCameraModal(false);
            dispatchMessage({ type: "image", mediaUrl: dataUrl });
          }}
        />
      )}

      {showStickerModal && (
        <StickerPickerModal
          onClose={() => setShowStickerModal(false)}
          onSelectSticker={(sticker) => {
            setShowStickerModal(false);
            dispatchMessage({ type: "sticker", content: sticker });
          }}
        />
      )}
    </div>
  );
}
