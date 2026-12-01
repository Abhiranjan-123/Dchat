"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import axios from "axios";
import AuthPage from "./components/AuthPage";
import ProfileSettingsModal from "./components/ProfileSettingsModal";
import FriendsModal from "./components/FriendsModal";
import ChatWorkspace from "./components/ChatWorkspace";
import { API_BASE_URL } from "./config/api";
import {
  Palette,
  Users,
  Bell,
  Search,
  LogOut,
  UserPlus,
  UserCheck,
  Clock,
  Check,
  X,
  Loader2,
  Settings,
  ChevronDown,
  Sparkles,
} from "lucide-react";

const FRIENDS_API = `${API_BASE_URL}/friends`;
const SESSION_KEY = "dchat_device_session_v1";

const normalizeUserItem = (item) => {
  if (!item) return null;
  const u = item.user || item;
  const uid = u.id || u._id;
  return {
    id: uid,
    _id: uid,
    name: u.name || u.fullName || u.username || "User",
    username: u.username || "",
    email: u.email || "",
    profilePic: u.profilePic || u.avatar || "",
    relation: item.relation || u.relation || "none",
  };
};

export default function HomePage() {
  const [user, setUser] = useState(null);
  const [hydrated, setHydrated] = useState(false);

  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showFriendsModal, setShowFriendsModal] = useState(false);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);

  const [friends, setFriends] = useState([]);
  const [requests, setRequests] = useState([]);
  const [bannerAlert, setBannerAlert] = useState(null);
  const [notifPermission, setNotifPermission] = useState("default");

  const [navQuery, setNavQuery] = useState("");
  const [navResults, setNavResults] = useState([]);
  const [navSearchOpen, setNavSearchOpen] = useState(false);
  const [navSearching, setNavSearching] = useState(false);
  const [actionId, setActionId] = useState(null);
  const [navMessage, setNavMessage] = useState("");

  const searchBoxRef = useRef(null);
  const notifBoxRef = useRef(null);
  const profileBoxRef = useRef(null);
  const prevRequestIdsRef = useRef(new Set());

  const currentUserId = user?.id || user?._id || "";

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotifPermission(Notification.permission);
    }
  }, []);

  const clearSession = useCallback(() => {
    setUser(null);
    setFriends([]);
    setRequests([]);
    setNavQuery("");
    setNavResults([]);
    setNavSearchOpen(false);
    setBannerAlert(null);
    setShowProfileModal(false);
    setShowFriendsModal(false);
    setShowNotifDropdown(false);
    setShowProfileMenu(false);
    if (typeof window !== "undefined") {
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem("dchat_user");
      localStorage.removeItem("dchat_auth_session");
    }
  }, []);

  const saveSession = useCallback((nextUser) => {
    if (!nextUser) {
      setUser(null);
      if (typeof window !== "undefined") {
        sessionStorage.removeItem(SESSION_KEY);
      }
      return;
    }

    const uid = nextUser.id || nextUser._id;
    const normalized = {
      ...nextUser,
      id: uid,
      _id: uid,
    };

    setUser(normalized);
    if (typeof window !== "undefined") {
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
        localStorage.setItem(
          "dchat_auth_session",
          JSON.stringify({ user: normalized, savedAt: Date.now() })
        );
        localStorage.removeItem("dchat_user");
      } catch {
        // ignore storage errors
      }
    }
  }, []);

  const requestNotificationAccess = useCallback(async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifPermission("unsupported");
      return "unsupported";
    }

    if (Notification.permission === "granted") {
      setNotifPermission("granted");
      return "granted";
    }

    if (Notification.permission !== "denied") {
      try {
        const perm = await Notification.requestPermission();
        setNotifPermission(perm);
        return perm;
      } catch {
        setNotifPermission(Notification.permission);
        return Notification.permission;
      }
    }

    setNotifPermission("denied");
    return "denied";
  }, []);

  const triggerPhoneNotification = useCallback(
    async (title, body) => {
      const alertObj = { id: Date.now(), title, body };
      setBannerAlert(alertObj);

      if (typeof window === "undefined" || !("Notification" in window)) return;

      let perm = Notification.permission;
      if (perm === "default") {
        perm = await requestNotificationAccess();
      }

      if (perm === "granted") {
        try {
          if ("serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg?.showNotification) {
              await reg.showNotification(title, {
                body,
                icon: "/favicon.ico",
                tag: `dchat-alert-${title}`,
              });
              return;
            }
          }
          new Notification(title, {
            body,
            icon: "/favicon.ico",
            tag: `dchat-alert-${title}`,
          });
        } catch {
          // fallback banner is already shown on screen
        }
      }
    },
    [requestNotificationAccess]
  );

  useEffect(() => {
    try {
      const savedSession = sessionStorage.getItem(SESSION_KEY);
      if (savedSession) {
        setUser(JSON.parse(savedSession));
      } else {
        const savedLocal = localStorage.getItem("dchat_auth_session");
        if (savedLocal) {
          const parsed = JSON.parse(savedLocal);
          if (parsed?.user) {
            setUser(parsed.user);
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(parsed.user));
          }
        }
      }
    } catch {
      sessionStorage.removeItem(SESSION_KEY);
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!currentUserId) return;
    requestNotificationAccess();
  }, [currentUserId, requestNotificationAccess]);

  useEffect(() => {
    if (!bannerAlert) return;
    const t = setTimeout(() => setBannerAlert(null), 4500);
    return () => clearTimeout(t);
  }, [bannerAlert]);

  const refreshSocialData = useCallback(async () => {
    if (!currentUserId) return;
    try {
      const [friendsRes, reqRes] = await Promise.all([
        axios.get(`${FRIENDS_API}/list/${currentUserId}`),
        axios.get(`${FRIENDS_API}/requests/${currentUserId}`),
      ]);
      const rawFriends = friendsRes.data.friends || friendsRes.data || [];
      const rawRequests = reqRes.data.requests || reqRes.data || [];

      setFriends(
        Array.isArray(rawFriends)
          ? rawFriends.map(normalizeUserItem).filter((u) => u && u.id)
          : []
      );

      if (Array.isArray(rawRequests)) {
        const currentIds = new Set(
          rawRequests.map((r) => r.requestId || r.id || r._id)
        );
        const brandNew = rawRequests.filter(
          (r) => !prevRequestIdsRef.current.has(r.requestId || r.id || r._id)
        );
        if (prevRequestIdsRef.current.size > 0 && brandNew.length > 0) {
          const senderName =
            brandNew[0]?.from?.name ||
            brandNew[0]?.from?.username ||
            "Someone";
          triggerPhoneNotification(
            "New Friend Request",
            `${senderName} sent you a friend request.`
          );
        }
        prevRequestIdsRef.current = currentIds;
        setRequests(rawRequests);
      }
    } catch {
      // transient network error ignored
    }
  }, [currentUserId, triggerPhoneNotification]);

  useEffect(() => {
    if (!currentUserId) return;
    refreshSocialData();

    const interval = setInterval(() => {
      refreshSocialData();
    }, 4000);

    return () => clearInterval(interval);
  }, [refreshSocialData, currentUserId]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target)) {
        setNavSearchOpen(false);
      }
      if (notifBoxRef.current && !notifBoxRef.current.contains(e.target)) {
        setShowNotifDropdown(false);
      }
      if (profileBoxRef.current && !profileBoxRef.current.contains(e.target)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = navQuery.trim();
    if (!currentUserId || !trimmed) {
      setNavResults([]);
      setNavSearchOpen(false);
      setNavSearching(false);
      setNavMessage("");
      return;
    }

    setNavSearchOpen(true);
    setNavSearching(true);
    setNavMessage("");

    const timer = setTimeout(async () => {
      try {
        const { data } = await axios.get(`${FRIENDS_API}/search`, {
          params: { q: trimmed, userId: currentUserId },
        });
        const rawList = data.users || data.results || data || [];
        const needle = trimmed.toLowerCase();

        const filtered = (Array.isArray(rawList) ? rawList : [])
          .map(normalizeUserItem)
          .filter((person) => {
            if (!person || !person.id || person.id === currentUserId) return false;
            return (
              person.name.toLowerCase().includes(needle) ||
              person.username.toLowerCase().includes(needle) ||
              person.email.toLowerCase().includes(needle)
            );
          });

        setNavResults(filtered);
      } catch {
        setNavResults([]);
      } finally {
        setNavSearching(false);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [navQuery, currentUserId]);

  const handleNavSendRequest = async (targetId) => {
    setActionId(targetId);
    setNavMessage("");
    try {
      const { data } = await axios.post(`${FRIENDS_API}/request/${targetId}`, {
        senderId: currentUserId,
      });
      setNavMessage(data.message || "Request sent.");
      setNavResults((prev) =>
        prev.map((person) =>
          person.id === targetId
            ? { ...person, relation: data.relation || "outgoing" }
            : person
        )
      );
      if (data.relation === "friends") {
        refreshSocialData();
      }
    } catch (err) {
      setNavMessage(err.response?.data?.message || "Failed to send request.");
    } finally {
      setActionId(null);
    }
  };

  const handleNavRespondRequest = async (requestId, action) => {
    setActionId(requestId);
    try {
      await axios.post(`${FRIENDS_API}/respond/${requestId}`, {
        userId: currentUserId,
        action,
      });
      await refreshSocialData();
    } finally {
      setActionId(null);
    }
  };

  if (!hydrated) {
    return (
      <div className="h-dvh bg-[#070b14] text-slate-300 flex items-center justify-center gap-2.5 text-sm tracking-wide">
        <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
        <span>Loading Dchat...</span>
      </div>
    );
  }

  if (!user) {
    return <AuthPage onAuthSuccess={saveSession} />;
  }

  return (
    <div className="h-dvh bg-[#070b14] text-slate-100 flex flex-col overflow-hidden selection:bg-violet-500/30 selection:text-violet-100">
      {bannerAlert && (
        <div className="fixed top-16 left-3 right-3 sm:left-auto sm:right-5 sm:w-96 z-50 bg-slate-900/95 backdrop-blur-xl border border-violet-400/50 rounded-2xl p-3.5 shadow-2xl flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-violet-600/25 border border-violet-400/30 shrink-0 mt-0.5">
              <Sparkles className="w-4 h-4 text-violet-300" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                {bannerAlert.title}
              </p>
              <p className="text-sm text-white mt-0.5 break-words leading-snug">
                {bannerAlert.body}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setBannerAlert(null)}
            aria-label="Dismiss alert"
            className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <header className="h-16 px-3 sm:px-6 bg-slate-900/80 backdrop-blur-xl border-b border-white/10 flex items-center justify-between gap-2 sm:gap-4 shrink-0 relative z-30">
        {/* Brand + Subtle Watermark right beside Dchat logo */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="p-2 bg-gradient-to-br from-violet-600 to-indigo-600 rounded-xl shadow-lg shadow-violet-600/20">
            <Palette className="w-5 h-5 text-white" />
          </div>
          <div className="hidden sm:flex items-baseline gap-1.5">
            <span className="text-lg sm:text-xl font-bold tracking-tight bg-gradient-to-r from-white to-slate-300 bg-clip-text text-transparent">
              Dchat
            </span>
            <span className="text-[11px] font-normal tracking-wide text-slate-400/50 select-none pointer-events-none">
              by Abhiranjan
            </span>
          </div>
        </div>

        <div ref={searchBoxRef} className="relative flex-1 max-w-md">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={navQuery}
              onFocus={() => {
                if (navQuery.trim()) setNavSearchOpen(true);
              }}
              onChange={(e) => setNavQuery(e.target.value)}
              placeholder="Search by name or @username..."
              className="w-full pl-9 pr-8 py-2 bg-slate-800/75 border border-white/10 focus:border-violet-400/70 rounded-full text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/20 transition"
            />
            {navQuery && (
              <button
                type="button"
                onClick={() => {
                  setNavQuery("");
                  setNavResults([]);
                  setNavSearchOpen(false);
                }}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {navSearchOpen && navQuery.trim() && (
            <div className="absolute left-0 right-0 mt-2 bg-slate-900/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden z-50">
              {navMessage && (
                <div className="px-4 py-2 bg-violet-500/15 border-b border-white/10 text-xs text-violet-200">
                  {navMessage}
                </div>
              )}

              <div className="max-h-72 overflow-y-auto divide-y divide-white/5">
                {navSearching ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
                    Searching...
                  </div>
                ) : navResults.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">
                    No matching user found for &ldquo;{navQuery.trim()}&rdquo;
                  </div>
                ) : (
                  navResults.map((person) => (
                    <div
                      key={person.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-white/5 transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 overflow-hidden flex items-center justify-center text-xs font-bold uppercase shrink-0">
                          {person.profilePic ? (
                            <img
                              src={person.profilePic}
                              alt={person.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            person.name?.charAt(0)
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white truncate">
                            {person.name}
                          </p>
                          <p className="text-xs text-violet-300/90 truncate">
                            @{person.username}
                          </p>
                        </div>
                      </div>

                      {person.relation === "blocked" ? (
                        <span className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-300 text-xs font-medium shrink-0">
                          Blocked
                        </span>
                      ) : person.relation === "friends" ? (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-xs font-medium flex items-center gap-1 shrink-0">
                          <UserCheck className="w-3.5 h-3.5" /> Friends
                        </span>
                      ) : person.relation === "outgoing" ? (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 text-xs font-medium flex items-center gap-1 shrink-0">
                          <Clock className="w-3.5 h-3.5" /> Requested
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={actionId === person.id}
                          onClick={() => handleNavSendRequest(person.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-medium flex items-center gap-1 transition cursor-pointer shrink-0"
                        >
                          {actionId === person.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <UserPlus className="w-3.5 h-3.5" />
                          )}
                          {person.relation === "incoming" ? "Accept" : "Add"}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setShowFriendsModal(true)}
            title="Friends & Requests"
            className="px-3 py-1.5 bg-slate-800/80 hover:bg-slate-700/80 border border-white/10 rounded-full text-xs sm:text-sm font-medium text-slate-200 flex items-center gap-1.5 transition cursor-pointer"
          >
            <Users className="w-4 h-4 text-violet-400" />
            <span>{friends.length}</span>
            <span className="hidden md:inline text-slate-400">Friends</span>
          </button>

          <div ref={notifBoxRef} className="relative">
            <button
              type="button"
              onClick={async () => {
                await requestNotificationAccess();
                setShowNotifDropdown((prev) => !prev);
              }}
              title="Notifications & Alerts"
              className="relative p-2.5 bg-slate-800/80 hover:bg-slate-700/80 border border-white/10 rounded-full text-slate-300 hover:text-white transition cursor-pointer"
            >
              <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
              {requests.length > 0 && (
                <span className="-top-0.5 -right-0.5 absolute min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                  {requests.length}
                </span>
              )}
            </button>

            {showNotifDropdown && (
              <div className="absolute right-0 mt-2 w-80 bg-slate-900/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden z-50">
                <div className="px-4 py-3 bg-white/5 border-b border-white/10 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                    Alerts & Requests ({requests.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNotifDropdown(false);
                      setShowFriendsModal(true);
                    }}
                    className="text-xs font-medium text-violet-400 hover:underline cursor-pointer"
                  >
                    Manage
                  </button>
                </div>

                <div className="px-4 py-2.5 bg-violet-500/10 border-b border-white/10 flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-300">
                    Alert Access:{" "}
                    <strong className="text-white capitalize">
                      {notifPermission}
                    </strong>
                  </span>
                  {notifPermission !== "granted" && (
                    <button
                      type="button"
                      onClick={requestNotificationAccess}
                      className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Allow Alert
                    </button>
                  )}
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-white/5">
                  {requests.length === 0 ? (
                    <div className="py-8 px-4 text-center text-xs text-slate-400">
                      No pending requests. New messages and requests will alert you here.
                    </div>
                  ) : (
                    requests.map((reqItem) => (
                      <div
                        key={reqItem.requestId}
                        className="p-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white truncate">
                            {reqItem.from.name}
                          </p>
                          <p className="text-xs text-slate-400 truncate">
                            @{reqItem.from.username}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={actionId === reqItem.requestId}
                            onClick={() =>
                              handleNavRespondRequest(reqItem.requestId, "accept")
                            }
                            title="Accept"
                            className="p-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={actionId === reqItem.requestId}
                            onClick={() =>
                              handleNavRespondRequest(reqItem.requestId, "reject")
                            }
                            title="Reject"
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <div ref={profileBoxRef} className="relative">
            <button
              type="button"
              onClick={() => setShowProfileMenu((prev) => !prev)}
              title="Account Menu"
              className="flex items-center gap-1 pl-0.5 pr-1.5 py-0.5 rounded-full bg-slate-800/80 hover:bg-slate-700/80 border border-white/15 transition cursor-pointer"
            >
              <span className="w-9 h-9 rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 overflow-hidden flex items-center justify-center font-bold text-sm uppercase">
                {user.profilePic ? (
                  <img
                    src={user.profilePic}
                    alt={user.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  user.name?.charAt(0)
                )}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {showProfileMenu && (
              <div className="absolute right-0 mt-2 w-56 bg-slate-900/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden z-50 py-1.5">
                <div className="px-3.5 py-2.5 border-b border-white/10">
                  <p className="text-sm font-semibold text-white truncate">
                    {user.name}
                  </p>
                  <p className="text-xs text-slate-400 truncate">
                    @{user.username}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowProfileMenu(false);
                    setShowProfileModal(true);
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-sm text-slate-200 hover:bg-white/5 flex items-center gap-2.5 transition cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-violet-400" />
                  <span>Profile Settings</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowProfileMenu(false);
                    clearSession();
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-sm text-rose-300 hover:bg-rose-500/10 flex items-center gap-2.5 transition cursor-pointer"
                >
                  <LogOut className="w-4 h-4 text-rose-400" />
                  <span>Logout</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <ChatWorkspace
        user={user}
        friends={friends}
        onOpenFriends={() => setShowFriendsModal(true)}
        onSync={refreshSocialData}
        onNotify={triggerPhoneNotification}
      />

      {showProfileModal && (
        <ProfileSettingsModal
          user={user}
          onClose={() => setShowProfileModal(false)}
          onUserUpdate={(updatedUser) => saveSession(updatedUser)}
          onProfileUpdated={(updatedUser) => saveSession(updatedUser)}
          onAccountDeleted={() => {
            setShowProfileModal(false);
            clearSession();
          }}
        />
      )}

      {showFriendsModal && (
        <FriendsModal
          user={user}
          onClose={() => {
            setShowFriendsModal(false);
            refreshSocialData();
          }}
          onSync={refreshSocialData}
        />
      )}
    </div>
  );
}
