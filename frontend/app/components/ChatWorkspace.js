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
  Heart,
  Trash2,
  MoreVertical,
} from "lucide-react";

const REACTION_EMOJIS = ["❤️", "😂", "🔥", "👍"];

const normalizeId = (val) => {
  if (!val) return "";
  if (typeof val === "object") return String(val._id || val.id || "");
  return String(val);
};

const normalizeReactions = (raw) => {
  const map = {};
  for (const e of REACTION_EMOJIS) {
    map[e] = [];
  }

  if (
    raw?.reactions &&
    typeof raw.reactions === "object" &&
    !Array.isArray(raw.reactions)
  ) {
    for (const [emoji, users] of Object.entries(raw.reactions)) {
      if (Array.isArray(users)) {
        map[emoji] = users.map(normalizeId).filter(Boolean);
      }
    }
  } else if (Array.isArray(raw?.reactions)) {
    for (const item of raw.reactions) {
      const emoji = item?.emoji;
      const uid = normalizeId(item?.userId || item?.user);
      if (emoji && uid) {
        if (!map[emoji]) map[emoji] = [];
        if (!map[emoji].includes(uid)) map[emoji].push(uid);
      }
    }
  }

  if (Array.isArray(raw?.likes) && raw.likes.length > 0) {
    const likeUsers = raw.likes.map(normalizeId).filter(Boolean);
    map["❤️"] = Array.from(new Set([...(map["❤️"] || []), ...likeUsers]));
  }

  return map;
};

const normalizeMsg = (m) => {
  if (!m) return null;
  const rawType = (m.type || "text").toLowerCase();
  const resolvedText = m.text ?? m.content ?? "";
  const resolvedMedia =
    m.mediaUrl ||
    m.imageUrl ||
    m.sketchUrl ||
    m.audioUrl ||
    m.videoUrl ||
    m.fileUrl ||
    (rawType === "sketch" &&
    typeof resolvedText === "string" &&
    resolvedText.startsWith("data:")
      ? resolvedText
      : "");

  const rawReply = m.replyTo || m.reply || null;
  const replyTo = rawReply
    ? {
        id: normalizeId(rawReply.id || rawReply._id || ""),
        senderId: normalizeId(
          rawReply.senderId || rawReply.sender?._id || rawReply.sender || ""
        ),
        senderName: rawReply.senderName || rawReply.sender?.name || "",
        type: (rawReply.type || "text").toLowerCase(),
        text: rawReply.text ?? rawReply.content ?? "",
        mediaUrl: rawReply.mediaUrl || rawReply.imageUrl || "",
      }
    : null;

  const reactions = normalizeReactions(m);
  const likes = reactions["❤️"] || [];

  const deletedFor = Array.isArray(m.deletedFor)
    ? m.deletedFor.map(normalizeId).filter(Boolean)
    : [];

  return {
    id:
      normalizeId(m.id || m._id) ||
      `${normalizeId(m.senderId || m.sender)}-${Date.now()}-${Math.random()}`,
    senderId: normalizeId(m.senderId || m.sender),
    receiverId: normalizeId(m.receiverId || m.receiver),
    type: rawType,
    text: resolvedText,
    content: resolvedText,
    mediaUrl: resolvedMedia,
    duration: m.duration || 0,
    replyTo,
    reactions,
    likes,
    deletedFor,
    deletedForEveryone: Boolean(m.deletedForEveryone || m.isDeletedEveryone),
    createdAt: m.createdAt || new Date().toISOString(),
  };
};

const getChatStorageKey = (uid1, uid2) => {
  if (!uid1 || !uid2) return "";
  const pair = [String(uid1), String(uid2)].sort().join("__");
  return `dchat_history_${pair}`;
};

const readCachedMessages = (uid1, uid2) => {
  if (typeof window === "undefined") return [];
  const key = getChatStorageKey(uid1, uid2);
  if (!key) return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map(normalizeMsg).filter(Boolean)
      : [];
  } catch {
    return [];
  }
};

const writeCachedMessages = (uid1, uid2, msgs) => {
  if (typeof window === "undefined") return;
  const key = getChatStorageKey(uid1, uid2);
  if (!key) return;
  try {
    const trimmed = Array.isArray(msgs) ? msgs.slice(-150) : [];
    window.localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors on large base64 media
  }
};

const mergeMessageLists = (existingList, incomingList) => {
  const byId = new Map();
  for (const item of existingList || []) {
    if (item?.id) byId.set(item.id, normalizeMsg(item));
  }
  for (const item of incomingList || []) {
    if (!item?.id) continue;
    const prev = byId.get(item.id);
    const next = normalizeMsg(item);
    if (!prev) {
      byId.set(item.id, next);
    } else {
      const mergedReactions = {};
      const allEmojis = new Set([
        ...Object.keys(prev.reactions || {}),
        ...Object.keys(next.reactions || {}),
      ]);
      for (const em of allEmojis) {
        const pArr = prev.reactions?.[em] || [];
        const nArr = next.reactions?.[em];
        mergedReactions[em] = Array.isArray(nArr) ? nArr : pArr;
      }
      byId.set(item.id, {
        ...prev,
        ...next,
        mediaUrl: next.mediaUrl || prev.mediaUrl,
        reactions: mergedReactions,
        likes: mergedReactions["❤️"] || next.likes || prev.likes || [],
        deletedFor: Array.from(
          new Set([...(prev.deletedFor || []), ...(next.deletedFor || [])])
        ),
        deletedForEveryone:
          next.deletedForEveryone || prev.deletedForEveryone,
      });
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
};

const extractMediaData = (input) => {
  if (!input) return "";
  if (typeof input === "string") return input.trim();
  if (typeof input === "object") {
    return (
      input.dataUrl ||
      input.image ||
      input.sketch ||
      input.audioUrl ||
      input.videoUrl ||
      input.mediaUrl ||
      input.url ||
      ""
    )
      .toString()
      .trim();
  }
  return "";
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
  if (msg.deletedForEveryone) return "This message was deleted";
  if (msg.type === "text") return msg.text || "Message";
  if (msg.type === "audio" || msg.type === "voice") return "Voice message";
  if (msg.type === "video") return "Video";
  if (msg.type === "gif") return "GIF";
  if (msg.type === "sketch") return "Sketch";
  if (msg.type === "sticker")
    return msg.text ? `Sticker ${msg.text}` : "Sticker";
  return msg.text || "Photo";
};

export default function ChatWorkspace({
  user,
  friends = [],
  selectedFriend = null,
  onSelectFriend,
  onOpenFriends,
  onNotify,
}) {
  const currentUserId = normalizeId(user?.id || user?._id);

  const [activeFriend, setActiveFriend] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [replyTarget, setReplyTarget] = useState(null);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");

  const [openReactionMsgId, setOpenReactionMsgId] = useState(null);
  const [openMenuMsgId, setOpenMenuMsgId] = useState(null);
  const [deletePrompt, setDeletePrompt] = useState(null);

  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const [mobileFriendPickerOpen, setMobileFriendPickerOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);

  const [showSketchModal, setShowSketchModal] = useState(false);
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [showStickerModal, setShowStickerModal] = useState(false);

  const socketRef = useRef(null);
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const videoInputRef = useRef(null);
  const toolsRef = useRef(null);
  const activeFriendRef = useRef(null);
  const hiddenIdsRef = useRef(new Set());

  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const audioStreamRef = useRef(null);
  const recordTimerRef = useRef(null);
  const recordSecondsRef = useRef(0);

  const activeFriendId = normalizeId(activeFriend?.id || activeFriend?._id);

  useEffect(() => {
    activeFriendRef.current = activeFriend;
  }, [activeFriend]);

  useEffect(() => {
    recordSecondsRef.current = recordSeconds;
  }, [recordSeconds]);

  useEffect(() => {
    if (!currentUserId || !activeFriendId) return;
    writeCachedMessages(currentUserId, activeFriendId, messages);
  }, [currentUserId, activeFriendId, messages]);

  useEffect(() => {
    const externalId = normalizeId(selectedFriend?.id || selectedFriend?._id);
    if (externalId) {
      const matched = friends.find(
        (f) => normalizeId(f.id || f._id) === externalId
      );
      setActiveFriend(matched || selectedFriend);
      return;
    }

    if (!activeFriend && friends.length > 0) {
      setActiveFriend(friends[0]);
    } else if (
      activeFriend &&
      friends.length > 0 &&
      !friends.some((f) => normalizeId(f.id || f._id) === activeFriendId)
    ) {
      setActiveFriend(friends[0]);
    } else if (friends.length === 0 && !externalId) {
      setActiveFriend(null);
    }
  }, [friends, selectedFriend, activeFriend, activeFriendId]);

  const selectSpecificChat = useCallback(
    (friendObj) => {
      setActiveFriend(friendObj);
      setMobileFriendPickerOpen(false);
      setOpenMenuMsgId(null);
      setOpenReactionMsgId(null);
      setReplyTarget(null);
      onSelectFriend?.(friendObj);
    },
    [onSelectFriend]
  );

  useEffect(() => {
    setReplyTarget(null);
    setOpenMenuMsgId(null);
    setOpenReactionMsgId(null);
  }, [activeFriendId]);

  const shouldHideForMe = useCallback(
    (msg) => {
      if (!msg || !currentUserId) return false;
      if (hiddenIdsRef.current.has(msg.id)) return true;
      return (
        Array.isArray(msg.deletedFor) && msg.deletedFor.includes(currentUserId)
      );
    },
    [currentUserId]
  );

  const upsertMessage = useCallback((rawMsg) => {
    const msg = normalizeMsg(rawMsg);
    if (!msg) return;
    setMessages((prev) => mergeMessageLists(prev, [msg]));
  }, []);

  useEffect(() => {
    if (!currentUserId) return;

    const socket = io(SOCKET_BASE_URL, {
      transports: ["polling", "websocket"],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      withCredentials: true,
    });

    socketRef.current = socket;

    const registerUser = () => {
      socket.emit("register", currentUserId);
      socket.emit("join", currentUserId);
    };

    socket.on("connect", registerUser);
    registerUser();

    const handleIncoming = (raw) => {
      const msg = normalizeMsg(raw);
      if (!msg) return;

      const peerId =
        msg.senderId === currentUserId ? msg.receiverId : msg.senderId;
      if (peerId) {
        const prevPeerCache = readCachedMessages(currentUserId, peerId);
        writeCachedMessages(
          currentUserId,
          peerId,
          mergeMessageLists(prevPeerCache, [msg])
        );
      }

      const currentFriend = activeFriendRef.current;
      const currentFriendId = normalizeId(
        currentFriend?.id || currentFriend?._id
      );
      const isCurrentChat =
        currentFriendId &&
        ((msg.senderId === currentUserId &&
          msg.receiverId === currentFriendId) ||
          (msg.senderId === currentFriendId &&
            msg.receiverId === currentUserId));

      if (isCurrentChat) {
        upsertMessage(msg);
      }

      if (msg.senderId && msg.senderId !== currentUserId) {
        const senderObj = friends.find(
          (f) => normalizeId(f.id || f._id) === msg.senderId
        );
        const senderLabel =
          senderObj?.name || senderObj?.username || "New Message";
        const preview = msg.deletedForEveryone
          ? "Message deleted"
          : msg.type === "text"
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

    const handleMessageLiked = (data) => {
      const msgId = normalizeId(data?.messageId || data?.id || data?._id);
      if (!msgId) return;
      const emoji = data?.emoji || "❤️";
      const actorId = normalizeId(data?.userId);
      const incomingReactions =
        data?.reactions && typeof data.reactions === "object"
          ? normalizeReactions({ reactions: data.reactions })
          : null;

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== msgId) return m;
          if (incomingReactions) {
            return {
              ...m,
              reactions: incomingReactions,
              likes: incomingReactions["❤️"] || [],
            };
          }
          if (!actorId) return m;
          const currentList = m.reactions?.[emoji] || [];
          const exists = currentList.includes(actorId);
          const updatedList = exists
            ? currentList.filter((id) => id !== actorId)
            : [...currentList, actorId];
          const updatedReactions = {
            ...(m.reactions || {}),
            [emoji]: updatedList,
          };
          return {
            ...m,
            reactions: updatedReactions,
            likes: updatedReactions["❤️"] || [],
          };
        })
      );
    };

    const handleMessageDeleted = (data) => {
      const msgId = normalizeId(data?.messageId || data?.id || data?._id);
      if (!msgId) return;
      const scope = data?.scope || (data?.forEveryone ? "everyone" : "me");

      if (scope === "everyone" || data?.deletedForEveryone) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  deletedForEveryone: true,
                  text: "",
                  content: "",
                  mediaUrl: "",
                }
              : m
          )
        );
      } else {
        const targetUserId = normalizeId(data?.userId);
        if (!targetUserId || targetUserId === currentUserId) {
          hiddenIdsRef.current.add(msgId);
          setMessages((prev) => prev.filter((m) => m.id !== msgId));
        }
      }
    };

    socket.on("receive_message", handleIncoming);
    socket.on("new_message", handleIncoming);
    socket.on("message_liked", handleMessageLiked);
    socket.on("message_deleted", handleMessageDeleted);

    return () => {
      socket.off("connect", registerUser);
      socket.off("receive_message", handleIncoming);
      socket.off("new_message", handleIncoming);
      socket.off("message_liked", handleMessageLiked);
      socket.off("message_deleted", handleMessageDeleted);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [currentUserId, friends, upsertMessage, onNotify]);

  const fetchMessages = useCallback(
    async (showLoader = false) => {
      if (!currentUserId || !activeFriendId) {
        setMessages([]);
        return;
      }
      if (showLoader) setLoadingMsgs(true);
      try {
        const { data } = await axios.get(
          `${API_BASE_URL}/messages/${currentUserId}/${activeFriendId}`
        );
        const list = Array.isArray(data) ? data : data.messages || [];
        const normalized = list.map(normalizeMsg).filter(Boolean);
        setMessages((prev) => mergeMessageLists(prev, normalized));
      } catch {
        const cached = readCachedMessages(currentUserId, activeFriendId);
        if (cached.length > 0) {
          setMessages((prev) => mergeMessageLists(prev, cached));
        } else if (showLoader) {
          setMessages([]);
        }
      } finally {
        if (showLoader) setLoadingMsgs(false);
      }
    },
    [currentUserId, activeFriendId]
  );

  useEffect(() => {
    setSendError("");
    const cached = readCachedMessages(currentUserId, activeFriendId);
    setMessages(cached);
    fetchMessages(cached.length === 0);
  }, [currentUserId, activeFriendId, fetchMessages]);

  useEffect(() => {
    if (!currentUserId || !activeFriendId) return;
    const timer = setInterval(() => {
      fetchMessages(false);
    }, 3000);
    return () => clearInterval(timer);
  }, [currentUserId, activeFriendId, fetchMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, activeFriendId]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target)) {
        setToolsOpen(false);
      }
      if (!e.target.closest?.("[data-msg-menu-container]")) {
        setOpenMenuMsgId(null);
        setOpenReactionMsgId(null);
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
      if (!currentUserId || !activeFriendId) {
        setSendError("Please select a friend first.");
        return;
      }
      if (type === "text" && !content.trim()) return;
      if (
        (type === "audio" ||
          type === "video" ||
          type === "image" ||
          type === "gif" ||
          type === "sketch") &&
        !mediaUrl
      ) {
        setSendError(`Unable to send ${type}: empty media data.`);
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
              replyTarget.senderId === currentUserId
                ? user.name || "You"
                : activeFriend?.name || activeFriend?.username || "Friend",
            type: replyTarget.type,
            text: getReplyPreviewLabel(replyTarget),
            mediaUrl: replyTarget.deletedForEveryone
              ? ""
              : replyTarget.mediaUrl || "",
          }
        : null;

      const payload = {
        senderId: currentUserId,
        receiverId: activeFriendId,
        type,
        text: finalText,
        content: finalText,
        mediaUrl,
        imageUrl: type === "sketch" || type === "image" ? mediaUrl : undefined,
        audioUrl: type === "audio" ? mediaUrl : undefined,
        videoUrl: type === "video" ? mediaUrl : undefined,
        duration,
        replyTo: formattedReply,
        replyToId: formattedReply?.id || undefined,
      };

      try {
        const { data } = await axios.post(
          `${API_BASE_URL}/messages/send`,
          payload,
          { maxBodyLength: Infinity, maxContentLength: Infinity }
        );
        const savedRaw = data?.message || data?.data || data || payload;
        const savedMsg = normalizeMsg({
          ...payload,
          ...savedRaw,
          type: savedRaw.type || payload.type,
          senderId: savedRaw.senderId || payload.senderId,
          receiverId: savedRaw.receiverId || payload.receiverId,
          text: savedRaw.text ?? savedRaw.content ?? payload.text,
          content: savedRaw.content ?? savedRaw.text ?? payload.content,
          mediaUrl:
            savedRaw.mediaUrl ||
            savedRaw.imageUrl ||
            savedRaw.sketchUrl ||
            savedRaw.audioUrl ||
            savedRaw.videoUrl ||
            payload.mediaUrl,
          replyTo: savedRaw.replyTo || formattedReply,
        });

        upsertMessage(savedMsg);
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
    [
      currentUserId,
      activeFriendId,
      activeFriend,
      user?.name,
      replyTarget,
      upsertMessage,
    ]
  );

  const handleToggleEmojiReaction = useCallback(
    async (msg, emoji = "❤️") => {
      if (!msg?.id || !currentUserId || msg.deletedForEveryone) return;
      setOpenReactionMsgId(null);
      setOpenMenuMsgId(null);

      const currentUsers = msg.reactions?.[emoji] || [];
      const alreadyReacted = currentUsers.includes(currentUserId);
      const updatedEmojiUsers = alreadyReacted
        ? currentUsers.filter((id) => id !== currentUserId)
        : [...currentUsers, currentUserId];

      const nextReactions = {
        ...(msg.reactions || {}),
        [emoji]: updatedEmojiUsers,
      };
      const nextLikes = nextReactions["❤️"] || [];

      setMessages((prev) =>
        prev.map((item) =>
          item.id === msg.id
            ? { ...item, reactions: nextReactions, likes: nextLikes }
            : item
        )
      );

      socketRef.current?.emit("like_message", {
        messageId: msg.id,
        userId: currentUserId,
        receiverId: activeFriendId,
        emoji,
        reactions: nextReactions,
        likes: nextLikes,
      });

      try {
        const { data } = await axios.post(
          `${API_BASE_URL}/messages/${msg.id}/like`,
          { userId: currentUserId, emoji }
        );
        if (data?.reactions || Array.isArray(data?.likes)) {
          const synced = normalizeReactions(data);
          setMessages((prev) =>
            prev.map((item) =>
              item.id === msg.id
                ? {
                    ...item,
                    reactions: synced,
                    likes: synced["❤️"] || [],
                  }
                : item
            )
          );
          socketRef.current?.emit("message_liked", {
            messageId: msg.id,
            userId: currentUserId,
            receiverId: activeFriendId,
            emoji,
            reactions: synced,
            likes: synced["❤️"] || [],
          });
        }
      } catch {
        // Optimistic emoji reaction remains active
      }
    },
    [currentUserId, activeFriendId]
  );

  const executeDeleteMessage = useCallback(
    async (msg, mode = "me") => {
      if (!msg?.id || !currentUserId) return;
      setDeletePrompt(null);
      setOpenMenuMsgId(null);

      if (mode === "everyone") {
        setMessages((prev) =>
          prev.map((item) =>
            item.id === msg.id
              ? {
                  ...item,
                  deletedForEveryone: true,
                  text: "",
                  content: "",
                  mediaUrl: "",
                }
              : item
          )
        );

        socketRef.current?.emit("delete_message", {
          messageId: msg.id,
          userId: currentUserId,
          receiverId: activeFriendId,
          scope: "everyone",
          forEveryone: true,
        });

        try {
          await axios.delete(`${API_BASE_URL}/messages/${msg.id}`, {
            data: {
              userId: currentUserId,
              scope: "everyone",
              forEveryone: true,
            },
          });
        } catch {
          // Keep UI updated
        }
      } else {
        hiddenIdsRef.current.add(msg.id);
        setMessages((prev) => prev.filter((item) => item.id !== msg.id));

        try {
          await axios.delete(`${API_BASE_URL}/messages/${msg.id}`, {
            data: { userId: currentUserId, scope: "me", forEveryone: false },
          });
        } catch {
          // Hidden locally for current user
        }
      }
    },
    [currentUserId, activeFriendId]
  );

  const handleSketchSend = useCallback(
    (sketchInput) => {
      const dataUrl = extractMediaData(sketchInput);
      if (!dataUrl) {
        setSendError(
          "Sketch could not be exported. Please draw and try again."
        );
        return;
      }
      setShowSketchModal(false);
      setToolsOpen(false);
      dispatchMessage({
        type: "sketch",
        content: "Sketch",
        mediaUrl: dataUrl,
      });
    },
    [dispatchMessage]
  );

  const startVoiceRecording = async () => {
    if (recording || sending || !activeFriendId) return;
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
    const isGif = file.type === "image/gif" || /\.gif$/i.test(file.name || "");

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

  const visibleMessages = useMemo(
    () => messages.filter((m) => !shouldHideForMe(m)),
    [messages, shouldHideForMe]
  );

  const sortedFriends = useMemo(() => friends, [friends]);

  const senderDisplayName = activeFriend?.name || activeFriend?.username || "F";
  const senderInitial = senderDisplayName.trim().charAt(0).toUpperCase() || "F";

  const renderQuotedReply = (reply, isMine) => {
    if (!reply) return null;
    const who =
      reply.senderName ||
      (reply.senderId === currentUserId
        ? user?.name || "You"
        : senderDisplayName);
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
    if (m.deletedForEveryone) {
      return (
        <span className="italic text-xs opacity-75">
          This message was deleted
        </span>
      );
    }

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

    if (m.type === "sketch") {
      return src ? (
        <img
          src={src}
          alt="Sketch"
          className="rounded-xl max-h-72 w-auto max-w-full object-contain bg-white"
        />
      ) : (
        <span className="text-xs italic opacity-80">Sketch unavailable</span>
      );
    }

    if (m.type === "image") {
      return (
        <img
          src={src}
          alt="Photo"
          className="rounded-xl max-h-72 w-auto max-w-full object-contain"
        />
      );
    }

    if (m.type === "audio" || m.type === "voice") {
      return (
        <div className="flex flex-col gap-1 min-w-[210px] max-w-full">
          <audio controls preload="metadata" src={src} className="w-full h-9" />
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
          <img src={val} alt="Sticker" className="w-28 h-28 object-contain" />
        );
      }
      return <span className="text-4xl leading-none block">{val}</span>;
    }

    return <span>{m.text}</span>;
  };

  const renderEmojiPickerPopover = (m, alignClass = "right-0") => {
    if (openReactionMsgId !== m.id) return null;
    return (
      <div
        className={`absolute bottom-8 ${alignClass} z-30 flex items-center gap-1 px-2 py-1.5 rounded-full bg-slate-900/95 border border-white/15 shadow-2xl`}
      >
        {REACTION_EMOJIS.map((emoji) => {
          const active = (m.reactions?.[emoji] || []).includes(currentUserId);
          return (
            <button
              key={emoji}
              type="button"
              onClick={() => handleToggleEmojiReaction(m, emoji)}
              className={`w-7 h-7 rounded-full flex items-center justify-center text-sm transition cursor-pointer ${
                active
                  ? "bg-violet-600/40 ring-1 ring-violet-400 scale-110"
                  : "hover:bg-white/10"
              }`}
            >
              {emoji}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex-1 flex min-h-0 bg-[#070b14] relative">
      {/* Desktop Specific Chat Sidebar */}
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
              const fId = normalizeId(f.id || f._id);
              const isSelected = activeFriendId === fId;
              return (
                <button
                  key={fId}
                  type="button"
                  onClick={() => selectSpecificChat(f)}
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

      {/* Mobile Specific Chat Switcher Overlay */}
      {mobileFriendPickerOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex flex-col">
          <div className="h-14 px-4 bg-slate-900 border-b border-white/10 flex items-center justify-between">
            <span className="text-base font-semibold text-white">
              Select Chat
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
              sortedFriends.map((f) => {
                const fId = normalizeId(f.id || f._id);
                return (
                  <button
                    key={fId}
                    type="button"
                    onClick={() => selectSpecificChat(f)}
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
                );
              })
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
                  title="Switch Chat"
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
                <span>Chats</span>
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
              ) : visibleMessages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-sm text-slate-400 text-center px-4">
                  Say hi to {activeFriend.name} to start chatting.
                </div>
              ) : (
                visibleMessages.map((m, idx) => {
                  const isMine = m.senderId === currentUserId;
                  const activeReactions = REACTION_EMOJIS.filter(
                    (em) => (m.reactions?.[em] || []).length > 0
                  );
                  const isMenuOpen = openMenuMsgId === m.id;

                  return (
                    <div
                      key={m.id || idx}
                      className={`group flex items-end gap-2 ${
                        isMine ? "justify-end" : "justify-start"
                      }`}
                    >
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

                      {isMine && !m.deletedForEveryone && (
                        <div
                          data-msg-menu-container
                          className="relative flex items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition shrink-0"
                        >
                          {renderEmojiPickerPopover(m, "right-0")}

                          <button
                            type="button"
                            onClick={() =>
                              setOpenReactionMsgId((prev) =>
                                prev === m.id ? null : m.id
                              )
                            }
                            title="React with emoji"
                            className={`p-1.5 rounded-full hover:bg-white/10 transition cursor-pointer ${
                              activeReactions.length > 0
                                ? "text-rose-400"
                                : "text-slate-400 hover:text-white"
                            }`}
                          >
                            <Heart className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setReplyTarget(m)}
                            title="Reply"
                            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                          >
                            <CornerUpLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenMenuMsgId((prev) =>
                                prev === m.id ? null : m.id
                              )
                            }
                            title="Delete options"
                            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>

                          {isMenuOpen && (
                            <div className="absolute bottom-8 right-0 z-30 w-44 rounded-xl bg-slate-900 border border-white/15 shadow-2xl py-1 text-xs">
                              <button
                                type="button"
                                onClick={() =>
                                  setDeletePrompt({ msg: m, mode: "me" })
                                }
                                className="w-full px-3 py-2 text-left text-slate-200 hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-slate-400" />
                                <span>Delete for me</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeletePrompt({ msg: m, mode: "everyone" })
                                }
                                className="w-full px-3 py-2 text-left text-rose-300 hover:bg-rose-500/15 flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                                <span>Delete for everyone</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="relative max-w-[80%] sm:max-w-[65%]">
                        <div
                          onDoubleClick={() =>
                            !m.deletedForEveryone &&
                            handleToggleEmojiReaction(m, "❤️")
                          }
                          className={`rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed break-words shadow-sm ${
                            m.deletedForEveryone
                              ? "bg-slate-800/50 border border-white/10 text-slate-400"
                              : isMine
                              ? "bg-gradient-to-br from-violet-600 to-indigo-600 text-white rounded-br-sm"
                              : "bg-slate-800/90 border border-white/10 text-slate-100 rounded-bl-sm"
                          }`}
                        >
                          {!m.deletedForEveryone &&
                            renderQuotedReply(m.replyTo, isMine)}
                          {renderMessageBody(m)}
                        </div>

                        {!m.deletedForEveryone && activeReactions.length > 0 && (
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            {activeReactions.map((emoji) => {
                              const users = m.reactions[emoji] || [];
                              const iReacted = users.includes(currentUserId);
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() =>
                                    handleToggleEmojiReaction(m, emoji)
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                                    iReacted
                                      ? "bg-violet-600/30 border-violet-400/50 text-white"
                                      : "bg-slate-800/80 border-white/10 text-slate-300"
                                  }`}
                                >
                                  <span>{emoji}</span>
                                  <span>{users.length}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {!isMine && !m.deletedForEveryone && (
                        <div
                          data-msg-menu-container
                          className="relative flex items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition shrink-0"
                        >
                          {renderEmojiPickerPopover(m, "left-0")}

                          <button
                            type="button"
                            onClick={() =>
                              setOpenReactionMsgId((prev) =>
                                prev === m.id ? null : m.id
                              )
                            }
                            title="React with emoji"
                            className={`p-1.5 rounded-full hover:bg-white/10 transition cursor-pointer ${
                              activeReactions.length > 0
                                ? "text-rose-400"
                                : "text-slate-400 hover:text-white"
                            }`}
                          >
                            <Heart className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setReplyTarget(m)}
                            title="Reply"
                            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                          >
                            <CornerUpLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenMenuMsgId((prev) =>
                                prev === m.id ? null : m.id
                              )
                            }
                            title="Delete for me"
                            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>

                          {isMenuOpen && (
                            <div className="absolute bottom-8 left-0 z-30 w-40 rounded-xl bg-slate-900 border border-white/15 shadow-2xl py-1 text-xs">
                              <button
                                type="button"
                                onClick={() =>
                                  setDeletePrompt({ msg: m, mode: "me" })
                                }
                                className="w-full px-3 py-2 text-left text-slate-200 hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-slate-400" />
                                <span>Delete for me</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {replyTarget && (
              <div className="px-3 sm:px-5 py-2 bg-slate-900/95 border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
                <div className="min-w-0 border-l-2 border-violet-400 pl-2.5">
                  <p className="text-[11px] font-semibold text-violet-300 truncate">
                    Replying to{" "}
                    {replyTarget.senderId === currentUserId
                      ? user?.name || "You"
                      : senderDisplayName}
                  </p>
                  <p className="text-xs text-slate-300 truncate">
                    {getReplyPreviewLabel(replyTarget)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  title="Cancel reply"
                  className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {recording ? (
              <div className="px-3 sm:px-5 py-2.5 bg-slate-900/80 backdrop-blur-md border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                  <span className="text-xs sm:text-sm font-medium text-rose-300 truncate">
                    Recording {formatDuration(recordSeconds)}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={cancelVoiceRecording}
                    className="px-3 py-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={sendVoiceRecording}
                    disabled={sending}
                    className="px-3.5 py-1.5 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>Send</span>
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSendText}
                className="px-2.5 sm:px-4 py-2.5 bg-slate-900/75 backdrop-blur-md border-t border-white/10 flex items-center gap-1.5 sm:gap-2 shrink-0 relative"
                ref={toolsRef}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,.gif,image/gif"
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

                {toolsOpen && (
                  <div className="absolute bottom-16 left-2.5 sm:left-4 z-30 w-48 rounded-2xl bg-slate-900/95 backdrop-blur-xl border border-white/15 shadow-2xl p-1.5 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setToolsOpen(false);
                        setShowSketchModal(true);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs sm:text-sm text-slate-200 cursor-pointer"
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
                      className="w-full px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs sm:text-sm text-slate-200 cursor-pointer"
                    >
                      <Camera className="w-4 h-4 text-sky-400" />
                      <span>Camera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setToolsOpen(false);
                        setShowStickerModal(true);
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs sm:text-sm text-slate-200 cursor-pointer"
                    >
                      <Smile className="w-4 h-4 text-amber-400" />
                      <span>Sticker</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setToolsOpen(false);
                        fileInputRef.current?.click();
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs sm:text-sm text-slate-200 cursor-pointer"
                    >
                      <ImageIcon className="w-4 h-4 text-emerald-400" />
                      <span>Photo / GIF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setToolsOpen(false);
                        videoInputRef.current?.click();
                      }}
                      className="w-full px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs sm:text-sm text-slate-200 cursor-pointer"
                    >
                      <Film className="w-4 h-4 text-pink-400" />
                      <span>Video</span>
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setToolsOpen((prev) => !prev)}
                  title="More options"
                  className="p-2.5 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-200 transition cursor-pointer shrink-0"
                >
                  <Plus
                    className={`w-4 h-4 transition-transform ${
                      toolsOpen ? "rotate-45 text-violet-300" : ""
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={startVoiceRecording}
                  disabled={sending}
                  title="Record voice message"
                  className="p-2.5 rounded-full bg-slate-800/90 hover:bg-slate-700 text-slate-200 transition cursor-pointer shrink-0"
                >
                  <Mic className="w-4 h-4" />
                </button>

                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={`Message ${activeFriend.name}...`}
                  className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-slate-800/80 border border-white/10 focus:border-violet-500 focus:outline-none text-sm text-white placeholder-slate-400"
                />

                <button
                  type="submit"
                  disabled={!text.trim() || sending}
                  className="p-2.5 sm:px-4 sm:py-2.5 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-40 text-white text-sm font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            )}
          </>
        )}
      </section>

      {deletePrompt && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-white/15 p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-semibold text-white">
              {deletePrompt.mode === "everyone"
                ? "Delete message for everyone?"
                : "Delete message for me?"}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {deletePrompt.mode === "everyone"
                ? "This message will be removed for both you and your chat partner."
                : "This message will only be hidden from your chat view."}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletePrompt(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  executeDeleteMessage(deletePrompt.msg, deletePrompt.mode)
                }
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {showSketchModal && (
        <SketchPadModal
          onClose={() => setShowSketchModal(false)}
          onSendSketch={handleSketchSend}
          onSend={handleSketchSend}
          onSave={handleSketchSend}
        />
      )}

      {showCameraModal && (
        <SnapCameraModal
          onClose={() => setShowCameraModal(false)}
          onSend={(photoDataUrl) => {
            setShowCameraModal(false);
            dispatchMessage({
              type: "image",
              content: "Photo",
              mediaUrl: extractMediaData(photoDataUrl),
            });
          }}
        />
      )}

      {showStickerModal && (
        <StickerPickerModal
          onClose={() => setShowStickerModal(false)}
          onSelect={(stickerVal) => {
            setShowStickerModal(false);
            const raw =
              typeof stickerVal === "string"
                ? stickerVal
                : stickerVal?.emoji || stickerVal?.url || "";
            dispatchMessage({
              type: "sticker",
              content: raw,
              mediaUrl:
                raw.startsWith("data:") || raw.startsWith("http") ? raw : "",
            });
          }}
        />
      )}
    </div>
  );
}
