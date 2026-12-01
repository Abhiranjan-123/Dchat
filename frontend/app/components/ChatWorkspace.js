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
  Sparkles,
} from "lucide-react";

const REACTION_EMOJIS = ["❤️", "😂", "🔥", "👍"];
const SKETCH_SLIDESHOW_SECONDS = 8;

const normalizeId = (val) => {
  if (!val) return "";
  if (typeof val === "object") return String(val._id || val.id || "");
  return String(val);
};

const normalizeReactions = (raw) => {
  const map = {};
  for (const e of REACTION_EMOJIS) map[e] = [];

  if (Array.isArray(raw?.reactions)) {
    for (const item of raw.reactions) {
      const emoji = item?.emoji;
      const uid = normalizeId(item?.userId || item?.user);
      if (emoji && uid) {
        if (!map[emoji]) map[emoji] = [];
        if (!map[emoji].includes(uid)) map[emoji].push(uid);
      }
    }
  } else if (raw?.reactions && typeof raw.reactions === "object") {
    for (const [emoji, users] of Object.entries(raw.reactions)) {
      if (Array.isArray(users)) {
        map[emoji] = users.map(normalizeId).filter(Boolean);
      }
    }
  }

  return map;
};

const normalizeMsg = (m) => {
  if (!m) return null;
  const rawType = (m.type || "text").toLowerCase().trim();
  const resolvedText = m.text ?? m.content ?? "";
  const resolvedMedia =
    m.attachmentData ||
    m.mediaUrl ||
    m.imageUrl ||
    m.image ||
    m.sketch ||
    m.sketchUrl ||
    m.sketchData ||
    m.audioUrl ||
    m.videoUrl ||
    ((rawType === "sketch" || rawType === "image" || rawType === "gif") &&
    typeof resolvedText === "string" &&
    (resolvedText.startsWith("data:") || resolvedText.startsWith("http"))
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
  const deletedFor = Array.isArray(m.deletedFor)
    ? m.deletedFor.map(normalizeId).filter(Boolean)
    : [];

  return {
    id:
      normalizeId(m.id || m._id) ||
      `${normalizeId(m.senderId || m.sender)}-${Date.now()}-${Math.random()}`,
    senderId: normalizeId(m.senderId || m.sender),
    receiverId: normalizeId(m.receiverId || m.receiver),
    senderName: m.senderName || m.sender?.name || "",
    type: rawType,
    text: resolvedText,
    content: resolvedText,
    mediaUrl: resolvedMedia,
    attachmentData: resolvedMedia,
    duration: m.duration || 0,
    replyTo,
    reactions,
    deletedFor,
    deletedForEveryone: Boolean(m.deletedForEveryone),
    createdAt: m.createdAt || new Date().toISOString(),
  };
};

const isMessageBetweenUsers = (msg, uidA, uidB) => {
  if (!msg || !uidA || !uidB) return false;
  const a = String(uidA);
  const b = String(uidB);
  const s = String(msg.senderId || "");
  const r = String(msg.receiverId || "");
  if (!s || !r) return true;
  return (s === a && r === b) || (s === b && r === a);
};

// Dedicated isolated storage key per (currentUser, specificFriend)
const getSpecificFriendSpaceKey = (currentUserId, friendId) => {
  if (!currentUserId || !friendId) return "";
  return `dchat_friend_space_${String(currentUserId)}__${String(friendId)}`;
};

const readFriendSpaceMessages = (currentUserId, friendId) => {
  if (typeof window === "undefined") return [];
  const key = getSpecificFriendSpaceKey(currentUserId, friendId);
  if (!key) return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed
          .map(normalizeMsg)
          .filter((m) => m && isMessageBetweenUsers(m, currentUserId, friendId))
      : [];
  } catch {
    return [];
  }
};

const writeFriendSpaceMessages = (currentUserId, friendId, msgs) => {
  if (typeof window === "undefined") return;
  const key = getSpecificFriendSpaceKey(currentUserId, friendId);
  if (!key) return;
  try {
    const scoped = (Array.isArray(msgs) ? msgs : [])
      .map(normalizeMsg)
      .filter((m) => m && isMessageBetweenUsers(m, currentUserId, friendId))
      .slice(-120);
    window.localStorage.setItem(key, JSON.stringify(scoped));
  } catch {
    // Ignore quota errors on large base64 items
  }
};

const mergeMessageLists = (existingList, incomingList, currentUserId, friendId) => {
  const byId = new Map();
  for (const item of existingList || []) {
    const norm = normalizeMsg(item);
    if (norm?.id && isMessageBetweenUsers(norm, currentUserId, friendId)) {
      byId.set(norm.id, norm);
    }
  }
  for (const item of incomingList || []) {
    const next = normalizeMsg(item);
    if (!next?.id || !isMessageBetweenUsers(next, currentUserId, friendId)) {
      continue;
    }
    const prev = byId.get(next.id);
    if (!prev) {
      byId.set(next.id, next);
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
      byId.set(next.id, {
        ...prev,
        ...next,
        mediaUrl: next.mediaUrl || prev.mediaUrl,
        attachmentData: next.attachmentData || prev.attachmentData,
        reactions: mergedReactions,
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
      input.sketchData ||
      input.attachmentData ||
      input.mediaUrl ||
      input.url ||
      ""
    )
      .toString()
      .trim();
  }
  return "";
};

const compressImageDataUrl = (dataUrl, maxDim = 800, quality = 0.75) =>
  new Promise((resolve) => {
    if (
      typeof window === "undefined" ||
      typeof dataUrl !== "string" ||
      !dataUrl.startsWith("data:image/") ||
      dataUrl.startsWith("data:image/gif")
    ) {
      resolve(dataUrl);
      return;
    }

    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });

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

  // 8-second full-screen sketch slideshow state for receiver
  const [sketchSlides, setSketchSlides] = useState([]);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [slideSecondsLeft, setSlideSecondsLeft] = useState(
    SKETCH_SLIDESHOW_SECONDS
  );
  const [showcaseReplyText, setShowcaseReplyText] = useState("");
  const [sketchReplyContext, setSketchReplyContext] = useState(null);

  // 10-second auto-show banner/card on sender's screen when receiver replies
  const [autoReplyBanner, setAutoReplyBanner] = useState(null);
  const [replyCountdown, setReplyCountdown] = useState(0);

  // Message & chat action states
  const [openReactionMsgId, setOpenReactionMsgId] = useState(null);
  const [openMenuMsgId, setOpenMenuMsgId] = useState(null);
  const [openChatMenuFriendId, setOpenChatMenuFriendId] = useState(null);

  // Delete confirmation modal
  const [deletePrompt, setDeletePrompt] = useState(null);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  // Mobile friend switcher & `+` menu
  const [mobileFriendPickerOpen, setMobileFriendPickerOpen] = useState(false);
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
  const hiddenIdsRef = useRef(new Set());
  const seenSketchIdsRef = useRef(new Set());
  const seenReplyIdsRef = useRef(new Set());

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

  const openSketchInSlideshow = useCallback((sketchMsg) => {
    const src =
      sketchMsg?.attachmentData ||
      sketchMsg?.mediaUrl ||
      sketchMsg?.imageUrl ||
      sketchMsg?.image ||
      sketchMsg?.sketch ||
      "";
    if (!src) return;

    const slideId =
      sketchMsg.id ||
      `${sketchMsg.senderId || "s"}-${Date.now()}-${Math.random()}`;
    if (seenSketchIdsRef.current.has(slideId)) return;
    seenSketchIdsRef.current.add(slideId);

    const normalizedSlide = {
      ...sketchMsg,
      id: slideId,
      slideSrc: src,
    };

    setShowcaseReplyText("");
    setSlideSecondsLeft(SKETCH_SLIDESHOW_SECONDS);
    setSketchSlides((prev) => {
      const next = [...prev, normalizedSlide];
      setActiveSlideIdx(next.length - 1);
      return next;
    });
  }, []);

  const closeCurrentSlide = useCallback(() => {
    setShowcaseReplyText("");
    setSlideSecondsLeft(SKETCH_SLIDESHOW_SECONDS);
    setSketchSlides((prev) => {
      if (prev.length <= 1) {
        setActiveSlideIdx(0);
        return [];
      }
      const next = prev.filter((_, i) => i !== activeSlideIdx);
      setActiveSlideIdx((idx) => Math.min(idx, next.length - 1));
      return next;
    });
  }, [activeSlideIdx]);

  const currentSlide = sketchSlides[activeSlideIdx] || null;

  useEffect(() => {
    if (!currentSlide || showSketchModal) return;
    setSlideSecondsLeft(SKETCH_SLIDESHOW_SECONDS);

    const timer = setInterval(() => {
      setSlideSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          closeCurrentSlide();
          return SKETCH_SLIDESHOW_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [currentSlide?.id, showSketchModal, closeCurrentSlide]);

  useEffect(() => {
    if (!autoReplyBanner) {
      setReplyCountdown(0);
      return;
    }
    setReplyCountdown(10);
    const interval = setInterval(() => {
      setReplyCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setAutoReplyBanner(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [autoReplyBanner]);

  // Persist messages strictly inside this specific friend's chat space
  useEffect(() => {
    if (!currentUserId || !activeFriendId) return;
    writeFriendSpaceMessages(currentUserId, activeFriendId, messages);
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
      const targetId = normalizeId(friendObj?.id || friendObj?._id);
      setActiveFriend(friendObj);
      setMessages(readFriendSpaceMessages(currentUserId, targetId));
      setMobileFriendPickerOpen(false);
      setOpenMenuMsgId(null);
      setOpenReactionMsgId(null);
      setOpenChatMenuFriendId(null);
      setReplyTarget(null);
      onSelectFriend?.(friendObj);
    },
    [currentUserId, onSelectFriend]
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

  const upsertMessageInFriendSpace = useCallback(
    (rawMsg, targetFriendId) => {
      const msg = normalizeMsg(rawMsg);
      if (!msg || !targetFriendId) return;
      if (!isMessageBetweenUsers(msg, currentUserId, targetFriendId)) return;

      const prevSpace = readFriendSpaceMessages(currentUserId, targetFriendId);
      const mergedSpace = mergeMessageLists(
        prevSpace,
        [msg],
        currentUserId,
        targetFriendId
      );
      writeFriendSpaceMessages(currentUserId, targetFriendId, mergedSpace);

      if (targetFriendId === activeFriendId) {
        setMessages(mergedSpace);
      }
    },
    [currentUserId, activeFriendId]
  );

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
      socket.emit("join_user", currentUserId);
    };

    socket.on("connect", registerUser);
    registerUser();

    const handleIncoming = (raw) => {
      const msg = normalizeMsg(raw);
      if (!msg) return;

      const peerId =
        msg.senderId === currentUserId ? msg.receiverId : msg.senderId;
      if (peerId) {
        upsertMessageInFriendSpace(msg, peerId);
      }

      const currentFriend = activeFriendRef.current;
      const currentFriendId = normalizeId(
        currentFriend?.id || currentFriend?._id
      );
      const isCurrentChat =
        currentFriendId && isMessageBetweenUsers(msg, currentUserId, currentFriendId);

      if (msg.senderId && msg.senderId !== currentUserId) {
        const senderObj = friends.find(
          (f) => normalizeId(f.id || f._id) === msg.senderId
        );
        const senderLabel =
          senderObj?.name ||
          senderObj?.username ||
          raw?.senderName ||
          msg.senderName ||
          "Friend";

        const incomingMedia =
          msg.attachmentData ||
          msg.mediaUrl ||
          raw?.imageUrl ||
          raw?.image ||
          raw?.sketch ||
          "";

        if ((msg.type === "sketch" || raw?.isSketch) && incomingMedia) {
          openSketchInSlideshow({
            ...msg,
            attachmentData: incomingMedia,
            mediaUrl: incomingMedia,
            senderName: senderLabel,
          });
        }

        if (msg.replyTo && !seenReplyIdsRef.current.has(msg.id)) {
          seenReplyIdsRef.current.add(msg.id);
          setAutoReplyBanner({
            ...msg,
            senderName: senderLabel,
          });
        }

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

    const handleMessageUpdated = (raw) => {
      const updated = normalizeMsg(raw);
      if (!updated?.id) return;
      const peerId =
        updated.senderId === currentUserId
          ? updated.receiverId
          : updated.senderId;
      if (peerId) {
        upsertMessageInFriendSpace(updated, peerId);
      }
    };

    const handleMessageDeleted = (data) => {
      const msgId = normalizeId(data?.messageId || data?.id || data?._id);
      if (!msgId) return;
      const scope = data?.scope || (data?.forEveryone ? "everyone" : "me");

      if (scope === "everyone" || data?.deletedForEveryone) {
        setMessages((prev) => prev.filter((m) => m.id !== msgId));
      } else {
        const targetUserId = normalizeId(data?.userId);
        if (!targetUserId || targetUserId === currentUserId) {
          hiddenIdsRef.current.add(msgId);
          setMessages((prev) => prev.filter((m) => m.id !== msgId));
        }
      }
    };

    const handleConversationDeleted = (data) => {
      const uA = normalizeId(data?.userId);
      const uB = normalizeId(data?.friendId);
      const peerId = uA === currentUserId ? uB : uB === currentUserId ? uA : "";
      if (peerId) {
        writeFriendSpaceMessages(currentUserId, peerId, []);
        if (peerId === normalizeId(activeFriendRef.current?.id || activeFriendRef.current?._id)) {
          setMessages([]);
        }
      }
    };

    socket.on("receive_message", handleIncoming);
    socket.on("new_message", handleIncoming);
    socket.on("message_updated", handleMessageUpdated);
    socket.on("message_deleted", handleMessageDeleted);
    socket.on("conversation_deleted", handleConversationDeleted);

    return () => {
      socket.off("connect", registerUser);
      socket.off("receive_message", handleIncoming);
      socket.off("new_message", handleIncoming);
      socket.off("message_updated", handleMessageUpdated);
      socket.off("message_deleted", handleMessageDeleted);
      socket.off("conversation_deleted", handleConversationDeleted);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [
    currentUserId,
    friends,
    upsertMessageInFriendSpace,
    onNotify,
    openSketchInSlideshow,
  ]);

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
        const normalized = list
          .map(normalizeMsg)
          .filter((m) => m && isMessageBetweenUsers(m, currentUserId, activeFriendId));

        const newestSketch = [...normalized]
          .reverse()
          .find(
            (m) =>
              m.type === "sketch" &&
              m.senderId &&
              m.senderId !== currentUserId &&
              (m.attachmentData || m.mediaUrl) &&
              !seenSketchIdsRef.current.has(m.id)
          );

        if (newestSketch) {
          const ageMs = Date.now() - new Date(newestSketch.createdAt).getTime();
          if (ageMs >= 0 && ageMs < 25000) {
            const senderObj = friends.find(
              (f) => normalizeId(f.id || f._id) === newestSketch.senderId
            );
            openSketchInSlideshow({
              ...newestSketch,
              senderName:
                senderObj?.name ||
                senderObj?.username ||
                activeFriend?.name ||
                "Friend",
            });
          }
        }

        setMessages((prev) => {
          const merged = mergeMessageLists(
            prev,
            normalized,
            currentUserId,
            activeFriendId
          );
          writeFriendSpaceMessages(currentUserId, activeFriendId, merged);
          return merged;
        });
      } catch {
        const cached = readFriendSpaceMessages(currentUserId, activeFriendId);
        if (cached.length > 0) {
          setMessages((prev) =>
            mergeMessageLists(prev, cached, currentUserId, activeFriendId)
          );
        } else if (showLoader) {
          setMessages([]);
        }
      } finally {
        if (showLoader) setLoadingMsgs(false);
      }
    },
    [
      currentUserId,
      activeFriendId,
      friends,
      activeFriend?.name,
      openSketchInSlideshow,
    ]
  );

  useEffect(() => {
    setSendError("");
    const cached = readFriendSpaceMessages(currentUserId, activeFriendId);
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
      if (!e.target.closest?.("[data-chat-menu-container]")) {
        setOpenChatMenuFriendId(null);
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
    async ({
      type = "text",
      content = "",
      mediaUrl = "",
      duration = 0,
      targetFriend = null,
      explicitReply = undefined,
    }) => {
      const recipient = targetFriend || activeFriend;
      const recipientId = normalizeId(recipient?.id || recipient?._id);

      if (!currentUserId || !recipientId) {
        setSendError("Please select a friend first.");
        return;
      }
      if (type === "text" && !content.trim()) return;

      let finalMedia = extractMediaData(mediaUrl);
      if (
        (type === "audio" ||
          type === "video" ||
          type === "image" ||
          type === "gif" ||
          type === "sketch") &&
        !finalMedia
      ) {
        setSendError(`Unable to send ${type}: empty media data.`);
        return;
      }

      if (type === "image" || type === "sketch") {
        finalMedia = await compressImageDataUrl(finalMedia, 800, 0.75);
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

      const activeReplySource =
        explicitReply !== undefined ? explicitReply : replyTarget;

      const formattedReply = activeReplySource
        ? {
            id: activeReplySource.id || "",
            senderId: activeReplySource.senderId || "",
            senderName:
              activeReplySource.senderName ||
              (activeReplySource.senderId === currentUserId
                ? user?.name || "You"
                : recipient?.name || recipient?.username || "Friend"),
            type: activeReplySource.type || "text",
            text: getReplyPreviewLabel(activeReplySource),
            mediaUrl: activeReplySource.mediaUrl || "",
          }
        : null;

      const payload = {
        senderId: currentUserId,
        receiverId: recipientId,
        type,
        text: finalText,
        content: finalText,
        attachmentData: finalMedia || "",
        mediaUrl: finalMedia || "",
        imageUrl: type === "sketch" || type === "image" ? finalMedia : undefined,
        sketchData: type === "sketch" ? finalMedia : undefined,
        audioUrl: type === "audio" ? finalMedia : undefined,
        videoUrl: type === "video" ? finalMedia : undefined,
        duration,
        replyTo: formattedReply,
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
          senderId:
            savedRaw.sender || savedRaw.senderId || payload.senderId,
          receiverId:
            savedRaw.receiver || savedRaw.receiverId || payload.receiverId,
          text: savedRaw.text ?? savedRaw.content ?? payload.text,
          mediaUrl:
            savedRaw.attachmentData ||
            savedRaw.mediaUrl ||
            payload.mediaUrl ||
            finalMedia,
          replyTo: savedRaw.replyTo || formattedReply,
        });

        if (socketRef.current?.connected) {
          socketRef.current.emit("send_message", savedMsg);
        }

        upsertMessageInFriendSpace(savedMsg, recipientId);

        if (type === "text" && explicitReply === undefined) setText("");
        if (explicitReply === undefined) setReplyTarget(null);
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
      activeFriend,
      user?.name,
      replyTarget,
      upsertMessageInFriendSpace,
    ]
  );

  const handleSlideshowReplySubmit = (e) => {
    e.preventDefault();
    const trimmed = showcaseReplyText.trim();
    if (!trimmed || !currentSlide) return;

    const senderFriendObj =
      friends.find(
        (f) => normalizeId(f.id || f._id) === currentSlide.senderId
      ) || {
        id: currentSlide.senderId,
        name: currentSlide.senderName || "Friend",
      };

    dispatchMessage({
      type: "text",
      content: trimmed,
      targetFriend: senderFriendObj,
      explicitReply: {
        id: currentSlide.id,
        senderId: currentSlide.senderId,
        senderName: currentSlide.senderName || "Friend",
        type: "sketch",
        text: "Sketch",
        mediaUrl: currentSlide.slideSrc || "",
      },
    });

    closeCurrentSlide();
  };

  const openSketchReplyPad = useCallback(
    (targetMsg, targetFriendObj = null) => {
      const friendTarget =
        targetFriendObj ||
        friends.find(
          (f) => normalizeId(f.id || f._id) === targetMsg?.senderId
        ) ||
        activeFriend;

      setSketchReplyContext({
        targetFriend: friendTarget,
        replyMeta: {
          id: targetMsg?.id || "",
          senderId: targetMsg?.senderId || "",
          senderName: targetMsg?.senderName || friendTarget?.name || "Friend",
          type: targetMsg?.type || "sketch",
          text: getReplyPreviewLabel(targetMsg),
          mediaUrl: targetMsg?.slideSrc || targetMsg?.mediaUrl || "",
        },
        closeSlideshowOnSend: Boolean(targetMsg?.slideSrc),
      });
      setShowSketchModal(true);
    },
    [friends, activeFriend]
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

      const ctx = sketchReplyContext;
      setShowSketchModal(false);
      setToolsOpen(false);
      setSketchReplyContext(null);

      if (ctx) {
        dispatchMessage({
          type: "sketch",
          content: "Sketch Reply",
          mediaUrl: dataUrl,
          targetFriend: ctx.targetFriend,
          explicitReply: ctx.replyMeta,
        });
        if (ctx.closeSlideshowOnSend) {
          closeCurrentSlide();
        }
        return;
      }

      dispatchMessage({
        type: "sketch",
        content: "Sketch",
        mediaUrl: dataUrl,
      });
    },
    [sketchReplyContext, dispatchMessage, closeCurrentSlide]
  );

  const handleToggleEmojiReaction = useCallback(
    async (msg, emoji = "❤️") => {
      if (!msg?.id || !currentUserId || msg.deletedForEveryone) return;
      setOpenReactionMsgId(null);
      setOpenMenuMsgId(null);

      try {
        const { data } = await axios.post(
          `${API_BASE_URL}/messages/react/${msg.id}`,
          { userId: currentUserId, emoji }
        );
        if (data?.message && activeFriendId) {
          upsertMessageInFriendSpace(data.message, activeFriendId);
        }
      } catch {
        const currentUsers = msg.reactions?.[emoji] || [];
        const exists = currentUsers.includes(currentUserId);
        const updatedList = exists
          ? currentUsers.filter((id) => id !== currentUserId)
          : [...currentUsers, currentUserId];
        setMessages((prev) =>
          prev.map((item) =>
            item.id === msg.id
              ? {
                  ...item,
                  reactions: { ...(item.reactions || {}), [emoji]: updatedList },
                }
              : item
          )
        );
      }
    },
    [currentUserId, activeFriendId, upsertMessageInFriendSpace]
  );

  const executeDeleteMessage = useCallback(
    async (msg, mode = "me") => {
      if (!msg?.id || !currentUserId) return;
      setDeletePrompt(null);
      setOpenMenuMsgId(null);

      if (mode === "everyone") {
        setMessages((prev) => prev.filter((item) => item.id !== msg.id));
        try {
          await axios.delete(`${API_BASE_URL}/messages/${msg.id}`, {
            data: { userId: currentUserId, scope: "everyone", forEveryone: true },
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
          // Hidden locally
        }
      }
    },
    [currentUserId]
  );

  const executeDeleteSpecificChat = useCallback(
    async (friendObj, mode = "me") => {
      const targetId = normalizeId(friendObj?.id || friendObj?._id);
      if (!currentUserId || !targetId) return;
      setDeletePrompt(null);
      setOpenChatMenuFriendId(null);

      if (targetId === activeFriendId) {
        setMessages([]);
      }
      writeFriendSpaceMessages(currentUserId, targetId, []);

      try {
        await axios.delete(
          `${API_BASE_URL}/messages/conversation/${currentUserId}/${targetId}`,
          {
            data: { userId: currentUserId, scope: mode },
          }
        );
      } catch {
        // Keep local state cleared
      }
    },
    [currentUserId, activeFriendId]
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
        // ignore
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

    if (!isGif && file.size > 12 * 1024 * 1024) {
      setSendError("Photo size zyada bada hai. 12MB se chhoti photo chunein.");
      e.target.value = "";
      return;
    }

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
    if (file.size > 15 * 1024 * 1024) {
      setSendError("Video 15MB se chhota rakhein.");
      e.target.value = "";
      return;
    }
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
    () =>
      messages.filter(
        (m) =>
          !shouldHideForMe(m) &&
          isMessageBetweenUsers(m, currentUserId, activeFriendId)
      ),
    [messages, shouldHideForMe, currentUserId, activeFriendId]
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
      m.attachmentData ||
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
        <button
          type="button"
          onClick={() =>
            openSketchInSlideshow({ ...m, senderName: senderDisplayName })
          }
          className="block text-left cursor-pointer group/sketch"
          title="Open 8s Full-Screen Sketch Slideshow"
        >
          <img
            src={src}
            alt="Sketch"
            className="rounded-xl max-h-72 w-auto max-w-full object-contain bg-white group-hover/sketch:opacity-95 transition"
          />
        </button>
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
      {/* 10-Second Auto-Shown Reply Showcase Card on Sender's Screen */}
      {autoReplyBanner && (
        <div className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-50 rounded-2xl bg-gradient-to-br from-slate-900/95 via-indigo-950/95 to-slate-900/95 border border-violet-400/40 shadow-2xl overflow-hidden backdrop-blur-xl">
          <div className="p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-300">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>Reply from {autoReplyBanner.senderName}</span>
                <span className="px-1.5 py-0.5 rounded-full bg-white/10 text-[10px] text-white">
                  {replyCountdown}s
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAutoReplyBanner(null)}
                title="Cut"
                className="p-1 rounded-full bg-white/10 hover:bg-rose-500/80 text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {autoReplyBanner.replyTo && (
              <p className="text-[11px] text-slate-400 truncate border-l-2 border-violet-400 pl-2">
                In reply to: {autoReplyBanner.replyTo.text}
              </p>
            )}

            {autoReplyBanner.type === "sketch" &&
            (autoReplyBanner.attachmentData || autoReplyBanner.mediaUrl) ? (
              <img
                src={autoReplyBanner.attachmentData || autoReplyBanner.mediaUrl}
                alt="Sketch Reply"
                className="rounded-xl max-h-40 w-auto object-contain bg-white"
              />
            ) : (
              <p className="text-sm text-white break-words">
                {autoReplyBanner.text || "Sent a media reply"}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAutoReplyBanner(null)}
                className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-slate-200 cursor-pointer"
              >
                Cut
              </button>
              <button
                type="button"
                onClick={() => {
                  const banner = autoReplyBanner;
                  setAutoReplyBanner(null);
                  openSketchReplyPad(banner);
                }}
                className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center gap-1 cursor-pointer"
              >
                <Brush className="w-3 h-3" />
                <span>Sketch Reply</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setReplyTarget(autoReplyBanner);
                  setAutoReplyBanner(null);
                }}
                className="px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white cursor-pointer"
              >
                Reply
              </button>
            </div>
          </div>
          <div className="h-1 w-full bg-white/10">
            <div
              className="h-full bg-gradient-to-r from-violet-400 to-fuchsia-400 transition-all duration-1000"
              style={{ width: `${(replyCountdown / 10) * 100}%` }}
            />
          </div>
        </div>
      )}

      {/* 8-Second Full-Screen Sketch Slideshow Modal */}
      {currentSlide && !showSketchModal && (
        <div className="fixed inset-0 z-50 w-screen h-screen bg-black/95 backdrop-blur-md flex flex-col justify-between overflow-hidden">
          <div className="px-4 sm:px-6 py-3.5 bg-slate-950/90 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-semibold text-white truncate">
                Sketch from {currentSlide.senderName || "Friend"}
              </p>
              <p className="text-xs text-violet-300">
                Slideshow closes in {slideSecondsLeft}s
                {sketchSlides.length > 1
                  ? ` (${activeSlideIdx + 1} / ${sketchSlides.length})`
                  : ""}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="px-2.5 py-1 rounded-full bg-white/10 text-xs font-semibold text-white">
                {slideSecondsLeft}s
              </span>
              <button
                type="button"
                onClick={closeCurrentSlide}
                className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>Cut</span>
              </button>
            </div>
          </div>

          <div className="h-1 w-full bg-white/10 shrink-0">
            <div
              className="h-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-all duration-1000"
              style={{
                width: `${(slideSecondsLeft / SKETCH_SLIDESHOW_SECONDS) * 100}%`,
              }}
            />
          </div>

          <div className="flex-1 min-h-0 w-full flex items-center justify-center p-3 sm:p-6 bg-[#050811]">
            <img
              src={currentSlide.slideSrc}
              alt="Full Screen Sketch Slideshow"
              className="w-full h-full object-contain rounded-xl bg-white shadow-2xl"
            />
          </div>

          <form
            onSubmit={handleSlideshowReplySubmit}
            className="px-3 sm:px-6 py-3.5 bg-slate-950/90 border-t border-white/10 flex items-center gap-2 shrink-0"
          >
            <button
              type="button"
              onClick={() => openSketchReplyPad(currentSlide)}
              className="px-3.5 py-2.5 rounded-full bg-slate-800 hover:bg-slate-700 border border-violet-400/40 text-violet-200 text-xs sm:text-sm font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Brush className="w-4 h-4 text-violet-400" />
              <span>Sketch Reply</span>
            </button>
            <input
              type="text"
              value={showcaseReplyText}
              onChange={(e) => setShowcaseReplyText(e.target.value)}
              placeholder={`Reply to ${currentSlide.senderName || "friend"}'s sketch...`}
              className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-slate-800/90 border border-white/15 focus:border-violet-500 focus:outline-none text-sm text-white placeholder-slate-400"
            />
            <button
              type="submit"
              disabled={!showcaseReplyText.trim() || sending}
              className="px-5 py-2.5 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-40 text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <CornerUpLeft className="w-4 h-4" />
              <span>Reply</span>
            </button>
          </form>
        </div>
      )}

      {/* Desktop Friend Chat Spaces Sidebar */}
      <aside className="hidden md:flex w-80 flex-col bg-slate-900/60 border-r border-white/10 shrink-0">
        <div className="p-4 border-b border-white/10 flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-wide text-slate-200 uppercase">
            Friend Spaces ({sortedFriends.length})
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
              const isChatMenuOpen = openChatMenuFriendId === fId;
              const spaceCount = readFriendSpaceMessages(
                currentUserId,
                fId
              ).length;

              return (
                <div
                  key={fId}
                  data-chat-menu-container
                  className={`relative px-4 py-3 flex items-center justify-between gap-2 transition ${
                    isSelected
                      ? "bg-violet-600/20 border-l-2 border-violet-400"
                      : "hover:bg-white/5"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectSpecificChat(f)}
                    className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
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
                      <div className="flex items-center justify-between gap-1.5">
                        <p className="text-sm font-semibold text-white truncate">
                          {f.name}
                        </p>
                        {spaceCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-white/10 text-[10px] text-slate-300 shrink-0">
                            {spaceCount}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 truncate">
                        @{f.username}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenChatMenuFriendId((prev) =>
                        prev === fId ? null : fId
                      );
                    }}
                    title="Chat space options"
                    className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {isChatMenuOpen && (
                    <div className="absolute right-3 top-12 z-30 w-44 rounded-xl bg-slate-900 border border-white/15 shadow-2xl py-1 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setDeletePrompt({
                            kind: "chat",
                            friend: f,
                            mode: "me",
                          })
                        }
                        className="w-full px-3 py-2 text-left text-slate-200 hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-slate-400" />
                        <span>Clear space for me</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeletePrompt({
                            kind: "chat",
                            friend: f,
                            mode: "everyone",
                          })
                        }
                        className="w-full px-3 py-2 text-left text-rose-300 hover:bg-rose-500/15 flex items-center gap-2 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                        <span>Delete for everyone</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Mobile Specific Friend Space Switcher Overlay */}
      {mobileFriendPickerOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex flex-col">
          <div className="h-14 px-4 bg-slate-900 border-b border-white/10 flex items-center justify-between">
            <span className="text-base font-semibold text-white">
              Select Friend Space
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
                  <div
                    key={fId}
                    className="px-4 py-3.5 flex items-center justify-between gap-2 hover:bg-white/5"
                  >
                    <button
                      type="button"
                      onClick={() => selectSpecificChat(f)}
                      className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer"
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

                    <button
                      type="button"
                      onClick={() =>
                        setDeletePrompt({
                          kind: "chat",
                          friend: f,
                          mode: "everyone",
                        })
                      }
                      title="Delete chat for everyone"
                      className="p-2 rounded-full text-rose-300 hover:bg-rose-500/15 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Main Friend-Specific Chat Space */}
      <section className="flex-1 flex flex-col min-w-0 min-h-0">
        {!activeFriend ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-violet-600/15 border border-violet-500/30 flex items-center justify-center">
              <MessageSquare className="w-7 h-7 text-violet-400" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-semibold text-white">
                Select a Friend Chat Space
              </h3>
              <p className="text-sm text-slate-400 max-w-xs">
                Pick a friend to open their dedicated message space.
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
            <div className="h-14 px-3 sm:px-5 bg-slate-900/65 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileFriendPickerOpen(true)}
                  title="Switch Friend Space"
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
                  <div className="flex items-center gap-2">
                    <p className="text-sm sm:text-base font-semibold text-white truncate leading-tight">
                      {activeFriend.name}
                    </p>
                    <span className="hidden sm:inline-block px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-400/25 text-[10px] font-medium text-violet-300 shrink-0">
                      Dedicated Space
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 truncate">
                    @{activeFriend.username}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setDeletePrompt({
                      kind: "chat",
                      friend: activeFriend,
                      mode: "everyone",
                    })
                  }
                  title="Delete chat for everyone"
                  className="px-2.5 py-1.5 rounded-full bg-slate-800/90 hover:bg-rose-500/20 border border-white/10 text-xs font-medium text-rose-300 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Delete Chat</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMobileFriendPickerOpen(true)}
                  className="md:hidden px-3 py-1.5 rounded-full bg-slate-800/90 hover:bg-slate-700 border border-white/10 text-xs font-medium text-violet-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Spaces</span>
                </button>
              </div>
            </div>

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
                  <span>Loading {activeFriend.name}&apos;s chat space...</span>
                </div>
              ) : visibleMessages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-sm text-slate-400 text-center px-4">
                  Dedicated space for {activeFriend.name}. Messages here stay
                  isolated to this chat.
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
                            title="React with 4 emojis"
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
                            onClick={() => openSketchReplyPad(m)}
                            title="Reply in Sketch"
                            className="p-1.5 rounded-full text-slate-400 hover:text-violet-300 hover:bg-white/10 transition cursor-pointer"
                          >
                            <Brush className="w-3.5 h-3.5" />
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
                                  setDeletePrompt({
                                    kind: "message",
                                    msg: m,
                                    mode: "me",
                                  })
                                }
                                className="w-full px-3 py-2 text-left text-slate-200 hover:bg-white/10 flex items-center gap-2 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-slate-400" />
                                <span>Delete for me</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeletePrompt({
                                    kind: "message",
                                    msg: m,
                                    mode: "everyone",
                                  })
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
                            title="React with 4 emojis"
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
                            onClick={() => openSketchReplyPad(m)}
                            title="Reply in Sketch"
                            className="p-1.5 rounded-full text-slate-400 hover:text-violet-300 hover:bg-white/10 transition cursor-pointer"
                          >
                            <Brush className="w-3.5 h-3.5" />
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
                                  setDeletePrompt({
                                    kind: "message",
                                    msg: m,
                                    mode: "me",
                                  })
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
                        setSketchReplyContext(null);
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
                  placeholder={`Message ${activeFriend.name}'s space...`}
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
              {deletePrompt.kind === "chat"
                ? deletePrompt.mode === "everyone"
                  ? "Delete this chat for everyone?"
                  : "Clear this friend's chat space for me?"
                : deletePrompt.mode === "everyone"
                ? "Delete message for everyone?"
                : "Delete message for me?"}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {deletePrompt.kind === "chat"
                ? deletePrompt.mode === "everyone"
                  ? "All messages in this friend's chat space will be deleted for both sides."
                  : "Only this friend's chat space will be cleared from your view."
                : deletePrompt.mode === "everyone"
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
                onClick={() => {
                  if (deletePrompt.kind === "chat") {
                    executeDeleteSpecificChat(
                      deletePrompt.friend,
                      deletePrompt.mode
                    );
                  } else {
                    executeDeleteMessage(deletePrompt.msg, deletePrompt.mode);
                  }
                }}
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
          onClose={() => {
            setShowSketchModal(false);
            setSketchReplyContext(null);
          }}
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
