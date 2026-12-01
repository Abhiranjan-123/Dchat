"use client";

import { useState, useRef } from "react";
import axios from "axios";
import { API_BASE_URL } from "../config/api";
import { Camera, X, Check, Loader2, Trash2, User, AtSign } from "lucide-react";

const compressImageToDataUrl = (file, maxSize = 600, quality = 0.85) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let { width, height } = img;
        if (width > height && width > maxSize) {
          height = Math.round((height * maxSize) / width);
          width = maxSize;
        } else if (height >= width && height > maxSize) {
          width = Math.round((width * maxSize) / height);
          height = maxSize;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

export default function ProfileSettingsModal({
  user,
  onClose,
  onUserUpdate,
  onProfileUpdated,
}) {
  const userId = String(user?.id || user?._id || "");
  const [name, setName] = useState(user?.name || "");
  const [username, setUsername] = useState(user?.username || "");
  const [profilePic, setProfilePic] = useState(user?.profilePic || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const fileRef = useRef(null);

  const handlePhotoPick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const compressed = await compressImageToDataUrl(file, 600, 0.85);
      setProfilePic(compressed);
    } catch {
      setError("Photo process nahi ho payi, doosri image try karein.");
    }
    e.target.value = "";
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!userId) {
      setError("User session missing. Please login again.");
      return;
    }

    const cleanName = name.trim();
    const cleanUsername = username
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._]/g, "");

    if (!cleanName) {
      setError("Naam khali nahi ho sakta.");
      return;
    }
    if (cleanUsername.length < 3) {
      setError("Username kam se kam 3 characters ka rakhein.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    const payload = {
      name: cleanName,
      username: cleanUsername,
      profilePic: profilePic || "",
      avatar: profilePic || "",
    };

    try {
      const { data } = await axios.put(
        `${API_BASE_URL}/auth/profile/${userId}`,
        payload,
        {
          withCredentials: true,
          maxBodyLength: Infinity,
          maxContentLength: Infinity,
        }
      );

      const serverUser = data?.user || data?.data?.user || {};
      const updatedUser = {
        ...user,
        ...serverUser,
        id: userId,
        _id: userId,
        name: serverUser.name || cleanName,
        username: serverUser.username || cleanUsername,
        profilePic:
          serverUser.profilePic !== undefined
            ? serverUser.profilePic
            : profilePic || "",
      };

      try {
        window.sessionStorage.setItem(
          "dchat_device_session_v1",
          JSON.stringify(updatedUser)
        );
        const rawSession = window.localStorage.getItem("dchat_auth_session");
        const parsed = rawSession ? JSON.parse(rawSession) : {};
        window.localStorage.setItem(
          "dchat_auth_session",
          JSON.stringify({ ...parsed, user: updatedUser, savedAt: Date.now() })
        );
      } catch {
        // Ignore storage error
      }

      onUserUpdate?.(updatedUser);
      onProfileUpdated?.(updatedUser);
      setSuccess("Profile photo & details update ho gaye!");
      setTimeout(() => onClose?.(), 450);
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          err?.message ||
          "Profile update fail ho gaya."
      );
    } finally {
      setSaving(false);
    }
  };

  const initial = (name || username || "U").trim().charAt(0).toUpperCase();

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-white/15 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">Edit Profile</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-5">
          <div className="flex flex-col items-center gap-3">
            <div className="relative">
              <div className="w-24 h-24 rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 border-2 border-violet-400/50 overflow-hidden flex items-center justify-center text-2xl font-bold text-white shadow-lg">
                {profilePic ? (
                  <img
                    src={profilePic}
                    alt={name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  initial
                )}
              </div>

              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                title="Change profile photo"
                className="absolute bottom-0 right-0 p-2 rounded-full bg-violet-600 hover:bg-violet-500 text-white border-2 border-slate-900 shadow-md cursor-pointer"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoPick}
              className="hidden"
            />

            <div className="flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="text-violet-400 hover:text-violet-300 font-medium cursor-pointer"
              >
                Upload Photo
              </button>
              {profilePic && (
                <button
                  type="button"
                  onClick={() => setProfilePic("")}
                  className="text-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-violet-400" />
              <span>Name</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Apna naam likhein"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800/90 border border-white/10 focus:border-violet-500 focus:outline-none text-sm text-white"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300 flex items-center gap-1.5">
              <AtSign className="w-3.5 h-3.5 text-violet-400" />
              <span>Username</span>
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) =>
                setUsername(
                  e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, "")
                )
              }
              placeholder="username"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800/90 border border-white/10 focus:border-violet-500 focus:outline-none text-sm text-white"
            />
          </div>

          {error && (
            <p className="text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          {success && (
            <p className="text-xs text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded-xl px-3 py-2">
              {success}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>{saving ? "Saving..." : "Save"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
