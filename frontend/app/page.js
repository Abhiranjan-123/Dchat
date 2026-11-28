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
} from "lucide-react";

const FRIENDS_API = `${API_BASE_URL}/friends`;
const SESSION_KEY = "dchat_device_session_v1";

export default function HomePage() {
  const [user, setUser] = useState(null);
  const [hydrated, setHydrated] = useState(false);

  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showFriendsModal, setShowFriendsModal] = useState(false);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);

  const [friends, setFriends] = useState([]);
  const [requests, setRequests] = useState([]);

  const [navQuery, setNavQuery] = useState("");
  const [navResults, setNavResults] = useState([]);
  const [navSearchOpen, setNavSearchOpen] = useState(false);
  const [navSearching, setNavSearching] = useState(false);
  const [actionId, setActionId] = useState(null);
  const [navMessage, setNavMessage] = useState("");

  const searchBoxRef = useRef(null);
  const notifBoxRef = useRef(null);

  const clearSession = useCallback(() => {
    setUser(null);
    setFriends([]);
    setRequests([]);
    setShowProfileModal(false);
    setShowFriendsModal(false);
    setShowNotifDropdown(false);
    if (typeof window !== "undefined") {
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem("dchat_user");
    }
  }, []);

  const saveSession = useCallback((nextUser) => {
    setUser(nextUser);
    if (typeof window !== "undefined") {
      if (nextUser) {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(nextUser));
      } else {
        sessionStorage.removeItem(SESSION_KEY);
      }
      localStorage.removeItem("dchat_user");
    }
  }, []);

  // Restore session on same phone/tab reload; prompt login on new phone/device
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_KEY);
      if (saved) {
        setUser(JSON.parse(saved));
      }
    } catch {
      sessionStorage.removeItem(SESSION_KEY);
    } finally {
      setHydrated(true);
    }
  }, []);

  // Expire session when navigating away from the link or closing/leaving the page
  useEffect(() => {
    const handleLeaveLink = () => {
      try {
        sessionStorage.removeItem(SESSION_KEY);
        localStorage.removeItem("dchat_user");
      } catch {
        // ignore storage errors on unload
      }
    };

    window.addEventListener("pagehide", handleLeaveLink);
    window.addEventListener("beforeunload", handleLeaveLink);

    return () => {
      window.removeEventListener("pagehide", handleLeaveLink);
      window.removeEventListener("beforeunload", handleLeaveLink);
    };
  }, []);

  const refreshSocialData = useCallback(async () => {
    if (!user?.id) return;
    try {
      const [friendsRes, reqRes] = await Promise.all([
        axios.get(`${FRIENDS_API}/list/${user.id}`),
        axios.get(`${FRIENDS_API}/requests/${user.id}`),
      ]);
      setFriends(friendsRes.data.friends || []);
      setRequests(reqRes.data.requests || []);
    } catch {
      // ignore transient network errors
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    refreshSocialData();

    const interval = setInterval(() => {
      refreshSocialData();
    }, 3000);

    return () => clearInterval(interval);
  }, [refreshSocialData, user?.id]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target)) {
        setNavSearchOpen(false);
      }
      if (notifBoxRef.current && !notifBoxRef.current.contains(e.target)) {
        setShowNotifDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!user?.id || !navQuery.trim()) {
      setNavResults([]);
      setNavMessage("");
      return;
    }

    setNavSearchOpen(true);
    setNavSearching(true);
    setNavMessage("");

    const timer = setTimeout(async () => {
      try {
        const { data } = await axios.get(`${FRIENDS_API}/search`, {
          params: { q: navQuery.trim(), userId: user.id },
        });
        setNavResults(data.users || []);
      } catch {
        setNavResults([]);
      } finally {
        setNavSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [navQuery, user?.id]);

  const handleNavSendRequest = async (targetId) => {
    setActionId(targetId);
    setNavMessage("");
    try {
      const { data } = await axios.post(`${FRIENDS_API}/request/${targetId}`, {
        senderId: user.id,
      });
      setNavMessage(data.message);
      setNavResults((prev) =>
        prev.map((person) =>
          person.id === targetId ? { ...person, relation: data.relation || "outgoing" } : person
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
        userId: user.id,
        action,
      });
      await refreshSocialData();
    } finally {
      setActionId(null);
    }
  };

  if (!hydrated) {
    return (
      <div className="h-screen bg-slate-950 text-slate-300 flex items-center justify-center gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
        Loading session...
      </div>
    );
  }

  if (!user) {
    return <AuthPage onAuthSuccess={saveSession} />;
  }

  return (
    <div className="h-screen bg-slate-950 text-white flex flex-col overflow-hidden">
      <header className="h-16 px-3 sm:px-6 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 sm:gap-4 shrink-0 relative z-30">
        <div className="flex items-center gap-2 shrink-0">
          <div className="p-2 bg-indigo-600 rounded-lg">
            <Palette className="w-5 h-5 text-white" />
          </div>
          <span className="text-xl font-bold tracking-tight hidden sm:inline">Dchat</span>
        </div>

        <div ref={searchBoxRef} className="relative flex-1 max-w-md">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={navQuery}
              onFocus={() => navQuery.trim() && setNavSearchOpen(true)}
              onChange={(e) => setNavQuery(e.target.value)}
              placeholder="Find users by name or @username..."
              className="w-full pl-9 pr-8 py-2 bg-slate-800/90 border border-slate-700/80 focus:border-indigo-500 rounded-full text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none transition"
            />
            {navQuery && (
              <button
                type="button"
                onClick={() => {
                  setNavQuery("");
                  setNavSearchOpen(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {navSearchOpen && navQuery.trim() && (
            <div className="absolute left-0 right-0 mt-2 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden z-50">
              {navMessage && (
                <div className="px-4 py-2 bg-indigo-500/10 border-b border-slate-800 text-xs text-indigo-300">
                  {navMessage}
                </div>
              )}

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/80">
                {navSearching ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                    Searching...
                  </div>
                ) : navResults.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">
                    No users found for &ldquo;{navQuery}&rdquo;
                  </div>
                ) : (
                  navResults.map((person) => (
                    <div
                      key={person.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-800/50 transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-indigo-600 overflow-hidden flex items-center justify-center text-xs font-bold uppercase shrink-0">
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
                          <p className="text-xs sm:text-sm font-semibold text-white truncate">
                            {person.name}
                          </p>
                          <p className="text-[11px] text-indigo-400 truncate">
                            @{person.username}
                          </p>
                        </div>
                      </div>

                      {person.relation === "blocked" ? (
                        <span className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-300 text-[11px] font-semibold shrink-0">
                          Blocked
                        </span>
                      ) : person.relation === "friends" ? (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 text-[11px] font-semibold flex items-center gap-1 shrink-0">
                          <UserCheck className="w-3.5 h-3.5" /> Friends
                        </span>
                      ) : person.relation === "outgoing" ? (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-300 text-[11px] font-semibold flex items-center gap-1 shrink-0">
                          <Clock className="w-3.5 h-3.5" /> Requested
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={actionId === person.id}
                          onClick={() => handleNavSendRequest(person.id)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer shrink-0"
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
            title="View Friends"
            className="px-2.5 sm:px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700/70 rounded-full text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition cursor-pointer"
          >
            <Users className="w-4 h-4 text-indigo-400" />
            <span>{friends.length}</span>
            <span className="hidden md:inline text-slate-400">Friends</span>
          </button>

          <div ref={notifBoxRef} className="relative">
            <button
              type="button"
              onClick={() => setShowNotifDropdown((prev) => !prev)}
              title="Friend Notifications"
              className="relative p-2.5 bg-slate-800 hover:bg-slate-700 rounded-full text-slate-300 hover:text-white transition cursor-pointer"
            >
              <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
              {requests.length > 0 && (
                <span className="-top-0.5 -right-0.5 absolute min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center">
                  {requests.length}
                </span>
              )}
            </button>

            {showNotifDropdown && (
              <div className="absolute right-0 mt-2 w-80 bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden z-50">
                <div className="px-4 py-3 bg-slate-800/70 border-b border-slate-800 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                    Notifications ({requests.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNotifDropdown(false);
                      setShowFriendsModal(true);
                    }}
                    className="text-xs font-semibold text-indigo-400 hover:underline cursor-pointer"
                  >
                    Manage All
                  </button>
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/80">
                  {requests.length === 0 ? (
                    <div className="py-8 px-4 text-center text-xs text-slate-400">
                      No new friend notifications right now.
                    </div>
                  ) : (
                    requests.map((reqItem) => (
                      <div
                        key={reqItem.requestId}
                        className="p-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">
                            {reqItem.from.name}
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            @{reqItem.from.username} sent a friend request
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={actionId === reqItem.requestId}
                            onClick={() => handleNavRespondRequest(reqItem.requestId, "accept")}
                            title="Accept"
                            className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={actionId === reqItem.requestId}
                            onClick={() => handleNavRespondRequest(reqItem.requestId, "reject")}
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

          <button
            type="button"
            onClick={() => setShowProfileModal(true)}
            title="Profile Settings"
            className="w-10 h-10 rounded-full bg-indigo-600 border-2 border-indigo-400 overflow-hidden flex items-center justify-center font-bold text-sm uppercase cursor-pointer hover:ring-2 hover:ring-indigo-400/50 transition"
          >
            {user.profilePic ? (
              <img src={user.profilePic} alt={user.name} className="w-full h-full object-cover" />
            ) : (
              user.name?.charAt(0)
            )}
          </button>

          <button
            type="button"
            onClick={clearSession}
            title="Logout"
            className="p-2 text-slate-400 hover:text-red-400 transition cursor-pointer"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>

      <ChatWorkspace
        user={user}
        friends={friends}
        onOpenFriends={() => setShowFriendsModal(true)}
        onSync={refreshSocialData}
      />

      {showProfileModal && (
        <ProfileSettingsModal
          user={user}
          onClose={() => setShowProfileModal(false)}
          onUserUpdate={(updatedUser) => saveSession(updatedUser)}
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