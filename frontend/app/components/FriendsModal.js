"use client";

import { useState, useEffect, useCallback } from "react";
import axios from "axios";
import {
  X,
  Search,
  UserPlus,
  UserCheck,
  Clock,
  Check,
  UserMinus,
  Ban,
  Unlock,
  Users,
  Inbox,
  Loader2,
} from "lucide-react";

const FRIENDS_API = `${process.env.NEXT_PUBLIC_API_URL}/friends`;

export default function FriendsModal({ user, onClose, onSync }) {
  const [activeTab, setActiveTab] = useState("friends"); // 'friends' | 'requests' | 'search' | 'blocked'
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [requests, setRequests] = useState([]);
  const [friends, setFriends] = useState([]);
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [feedback, setFeedback] = useState({ type: "", text: "" });

  const loadFriendsAndRequests = useCallback(async () => {
    setLoading(true);
    try {
      const [friendsRes, reqRes] = await Promise.all([
        axios.get(`${FRIENDS_API}/list/${user.id}`),
        axios.get(`${FRIENDS_API}/requests/${user.id}`),
      ]);
      const loadedFriends = friendsRes.data.friends || [];
      const loadedBlocked = friendsRes.data.blockedUsers || [];
      const loadedRequests = reqRes.data.requests || [];
      setFriends(loadedFriends);
      setBlockedUsers(loadedBlocked);
      setRequests(loadedRequests);
      onSync?.();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Could not load friends data.",
      });
    } finally {
      setLoading(false);
    }
  }, [user.id, onSync]);

  const runSearch = useCallback(
    async (queryText = "") => {
      setLoading(true);
      setFeedback({ type: "", text: "" });
      try {
        const { data } = await axios.get(`${FRIENDS_API}/search`, {
          params: { q: queryText, userId: user.id },
        });
        setSearchResults(data.users || []);
      } catch (err) {
        setFeedback({
          type: "error",
          text: err.response?.data?.message || "Search failed.",
        });
      } finally {
        setLoading(false);
      }
    },
    [user.id]
  );

  useEffect(() => {
    loadFriendsAndRequests();
  }, [loadFriendsAndRequests]);

  useEffect(() => {
    if (activeTab !== "search") return;
    const timer = setTimeout(() => {
      runSearch(searchQuery);
    }, 250);
    return () => clearTimeout(timer);
  }, [activeTab, searchQuery, runSearch]);

  const handleSendRequest = async (targetId) => {
    setActionLoadingId(targetId);
    setFeedback({ type: "", text: "" });
    try {
      const { data } = await axios.post(`${FRIENDS_API}/request/${targetId}`, {
        senderId: user.id,
      });
      setFeedback({ type: "success", text: data.message });
      setSearchResults((prev) =>
        prev.map((person) =>
          person.id === targetId ? { ...person, relation: data.relation || "outgoing" } : person
        )
      );
      if (data.relation === "friends") {
        loadFriendsAndRequests();
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Could not send request.",
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleRespondRequest = async (requestId, action) => {
    setActionLoadingId(requestId);
    setFeedback({ type: "", text: "" });
    try {
      const { data } = await axios.post(`${FRIENDS_API}/respond/${requestId}`, {
        userId: user.id,
        action,
      });
      setFeedback({ type: "success", text: data.message });
      await loadFriendsAndRequests();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Action failed.",
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleBlockToggle = async (targetId, currentlyBlocked) => {
    setActionLoadingId(targetId);
    setFeedback({ type: "", text: "" });
    try {
      const endpoint = currentlyBlocked ? "unblock" : "block";
      const { data } = await axios.post(`${FRIENDS_API}/${endpoint}/${targetId}`, {
        userId: user.id,
      });
      setFeedback({ type: "success", text: data.message });
      await loadFriendsAndRequests();
      if (activeTab === "search") {
        await runSearch(searchQuery);
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Action failed.",
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleRemoveFriend = async (friendId) => {
    setActionLoadingId(friendId);
    setFeedback({ type: "", text: "" });
    try {
      const { data } = await axios.delete(`${FRIENDS_API}/remove/${friendId}`, {
        data: { userId: user.id },
      });
      setFeedback({ type: "success", text: data.message });
      await loadFriendsAndRequests();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err.response?.data?.message || "Could not remove friend.",
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const renderAvatar = (person) => (
    <div className="w-11 h-11 rounded-full bg-indigo-600 border border-indigo-400/50 overflow-hidden flex items-center justify-center font-bold text-sm uppercase shrink-0">
      {person.profilePic ? (
        <img src={person.profilePic} alt={person.name} className="w-full h-full object-cover" />
      ) : (
        person.name?.charAt(0) || "?"
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-4 bg-slate-800/60 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-white">Friends & Connections</h3>
            <p className="text-xs text-slate-400">Manage friends, requests, search, and blocked users</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-4 bg-slate-950/60 border-b border-slate-800 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setActiveTab("friends");
              setFeedback({ type: "", text: "" });
            }}
            className={`py-3 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer ${
              activeTab === "friends"
                ? "border-indigo-500 text-indigo-400 bg-slate-900"
                : "border-transparent text-slate-400 hover:text-white"
            }`}
          >
            <Users className="w-3.5 h-3.5" /> Friends ({friends.length})
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("requests");
              setFeedback({ type: "", text: "" });
            }}
            className={`py-3 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer ${
              activeTab === "requests"
                ? "border-indigo-500 text-indigo-400 bg-slate-900"
                : "border-transparent text-slate-400 hover:text-white"
            }`}
          >
            <Inbox className="w-3.5 h-3.5" /> Requests ({requests.length})
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("search");
              setFeedback({ type: "", text: "" });
            }}
            className={`py-3 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer ${
              activeTab === "search"
                ? "border-indigo-500 text-indigo-400 bg-slate-900"
                : "border-transparent text-slate-400 hover:text-white"
            }`}
          >
            <Search className="w-3.5 h-3.5" /> Find
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("blocked");
              setFeedback({ type: "", text: "" });
            }}
            className={`py-3 flex items-center justify-center gap-1 border-b-2 transition cursor-pointer ${
              activeTab === "blocked"
                ? "border-rose-500 text-rose-400 bg-slate-900"
                : "border-transparent text-slate-400 hover:text-rose-300"
            }`}
          >
            <Ban className="w-3.5 h-3.5" /> Blocked ({blockedUsers.length})
          </button>
        </div>

        {feedback.text && (
          <div
            className={`mx-6 mt-4 p-3 rounded-xl text-xs sm:text-sm border ${
              feedback.type === "success"
                ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-300"
                : "bg-red-500/10 border-red-500/40 text-red-400"
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="p-6 max-h-[65vh] overflow-y-auto space-y-3">
          {activeTab === "search" && (
            <div className="relative mb-3">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
              <input
                type="text"
                placeholder="Search by name or username..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>
          )}

          {loading ? (
            <div className="py-10 flex items-center justify-center text-slate-400 gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-indigo-400" />
              <span className="text-sm">Loading...</span>
            </div>
          ) : activeTab === "friends" ? (
            friends.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-sm text-slate-400">No friends added yet.</p>
                <button
                  type="button"
                  onClick={() => setActiveTab("search")}
                  className="text-xs font-semibold text-indigo-400 hover:underline cursor-pointer"
                >
                  Find users to connect →
                </button>
              </div>
            ) : (
              friends.map((friend) => (
                <div
                  key={friend.id}
                  className="p-3 rounded-xl bg-slate-800/60 border border-slate-800 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {renderAvatar(friend)}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{friend.name}</p>
                      <p className="text-xs text-indigo-400 truncate">@{friend.username}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={actionLoadingId === friend.id}
                      onClick={() => handleBlockToggle(friend.id, friend.isBlocked)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 transition cursor-pointer ${
                        friend.isBlocked
                          ? "bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30"
                          : "bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30"
                      }`}
                    >
                      {friend.isBlocked ? (
                        <>
                          <Unlock className="w-3.5 h-3.5" /> Unblock
                        </>
                      ) : (
                        <>
                          <Ban className="w-3.5 h-3.5" /> Block
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={actionLoadingId === friend.id}
                      onClick={() => handleRemoveFriend(friend.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-red-500/20 text-slate-300 hover:text-red-400 border border-slate-700 text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
                    >
                      <UserMinus className="w-3.5 h-3.5" /> Remove
                    </button>
                  </div>
                </div>
              ))
            )
          ) : activeTab === "requests" ? (
            requests.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-400">
                No pending friend requests.
              </p>
            ) : (
              requests.map((reqItem) => (
                <div
                  key={reqItem.requestId}
                  className="p-3 rounded-xl bg-slate-800/60 border border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {renderAvatar(reqItem.from)}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {reqItem.from.name}
                      </p>
                      <p className="text-xs text-indigo-400 truncate">@{reqItem.from.username}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={actionLoadingId === reqItem.requestId}
                      onClick={() => handleRespondRequest(reqItem.requestId, "accept")}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" /> Accept
                    </button>
                    <button
                      type="button"
                      disabled={actionLoadingId === reqItem.requestId}
                      onClick={() => handleRespondRequest(reqItem.requestId, "reject")}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))
            )
          ) : activeTab === "blocked" ? (
            blockedUsers.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-400">
                You haven&apos;t blocked anyone.
              </p>
            ) : (
              blockedUsers.map((person) => (
                <div
                  key={person.id}
                  className="p-3 rounded-xl bg-slate-800/60 border border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {renderAvatar(person)}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{person.name}</p>
                      <p className="text-xs text-rose-400 truncate">@{person.username}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={actionLoadingId === person.id}
                    onClick={() => handleBlockToggle(person.id, true)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 transition cursor-pointer shrink-0"
                  >
                    <Unlock className="w-3.5 h-3.5" /> Unblock
                  </button>
                </div>
              ))
            )
          ) : searchResults.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">
              No matching users found.
            </p>
          ) : (
            searchResults.map((person) => (
              <div
                key={person.id}
                className="p-3 rounded-xl bg-slate-800/60 border border-slate-800 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {renderAvatar(person)}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{person.name}</p>
                    <p className="text-xs text-indigo-400 truncate">@{person.username}</p>
                  </div>
                </div>

                {person.relation === "blocked" ? (
                  <button
                    type="button"
                    disabled={actionLoadingId === person.id}
                    onClick={() => handleBlockToggle(person.id, true)}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-semibold flex items-center gap-1 transition cursor-pointer shrink-0"
                  >
                    <Unlock className="w-3.5 h-3.5" /> Unblock
                  </button>
                ) : person.relation === "friends" ? (
                  <span className="px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs font-semibold flex items-center gap-1 shrink-0">
                    <UserCheck className="w-3.5 h-3.5" /> Friends
                  </span>
                ) : person.relation === "outgoing" ? (
                  <span className="px-3 py-1.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center gap-1 shrink-0">
                    <Clock className="w-3.5 h-3.5" /> Requested
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={actionLoadingId === person.id}
                    onClick={() => handleSendRequest(person.id)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer shrink-0"
                  >
                    {actionLoadingId === person.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <UserPlus className="w-3.5 h-3.5" />
                    )}
                    {person.relation === "incoming" ? "Accept Request" : "Add Friend"}
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}