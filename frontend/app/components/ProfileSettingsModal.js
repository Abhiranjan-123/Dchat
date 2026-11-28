"use client";

import { useState } from "react";
import axios from "axios";
import {
  X,
  Camera,
  User,
  Lock,
  Trash2,
  Globe,
  Code2,
  Briefcase,
  Share2,
  Check,
  Loader2,
  ShieldAlert,
  Mail,
} from "lucide-react";

const PROFILE_API = `${process.env.NEXT_PUBLIC_API_URL}/profile`;

export default function ProfileSettingsModal({ user, onClose, onUserUpdate, onAccountDeleted }) {
  const [activeTab, setActiveTab] = useState("profile");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: "", text: "" });

  // Profile & Social state
  const [name, setName] = useState(user.name || "");
  const [profilePic, setProfilePic] = useState(user.profilePic || "");
  const [socialLinks, setSocialLinks] = useState({
    instagram: user.socialLinks?.instagram || "",
    github: user.socialLinks?.github || "",
    linkedin: user.socialLinks?.linkedin || "",
    twitter: user.socialLinks?.twitter || "",
  });

  // Password state
  const [passwords, setPasswords] = useState({
    currentPassword: "",
    newPassword: "",
    confirmNewPassword: "",
  });

  // Delete OTP state
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");

  const handleImageUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setStatus({ type: "error", text: "Image must be under 3MB." });
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      setProfilePic(reader.result);
      setStatus({ type: "", text: "" });
    };
    reader.readAsDataURL(file);
  };

  const handleProfileSave = async (e) => {
    e.preventDefault();
    setLoading(true);
    setStatus({ type: "", text: "" });

    try {
      const { data } = await axios.put(`${PROFILE_API}/update/${user.id}`, {
        name,
        profilePic,
        socialLinks,
      });
      localStorage.setItem("dchat_user", JSON.stringify(data.user));
      onUserUpdate(data.user);
      setStatus({ type: "success", text: data.message });
    } catch (err) {
      setStatus({ type: "error", text: err.response?.data?.message || "Update failed." });
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setLoading(true);
    setStatus({ type: "", text: "" });

    try {
      const { data } = await axios.put(`${PROFILE_API}/change-password/${user.id}`, passwords);
      setPasswords({ currentPassword: "", newPassword: "", confirmNewPassword: "" });
      setStatus({ type: "success", text: data.message });
    } catch (err) {
      setStatus({ type: "error", text: err.response?.data?.message || "Password update failed." });
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async () => {
    setLoading(true);
    setStatus({ type: "", text: "" });

    try {
      const { data } = await axios.post(`${PROFILE_API}/send-delete-otp/${user.id}`);
      setOtpSent(true);
      setStatus({ type: "success", text: data.message });
    } catch (err) {
      setStatus({ type: "error", text: err.response?.data?.message || "Failed to send OTP." });
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmDelete = async (e) => {
    e.preventDefault();
    setLoading(true);
    setStatus({ type: "", text: "" });

    try {
      await axios.delete(`${PROFILE_API}/delete-account/${user.id}`, {
        data: { otp },
      });
      localStorage.removeItem("dchat_user");
      onAccountDeleted();
    } catch (err) {
      setStatus({ type: "error", text: err.response?.data?.message || "Invalid or expired OTP." });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-800/60 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold text-white">Profile Settings</h3>
            <p className="text-xs text-slate-400">@{user.username} • {user.email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-3 bg-slate-950/60 border-b border-slate-800 text-xs sm:text-sm font-semibold">
          <button
            type="button"
            onClick={() => {
              setActiveTab("profile");
              setStatus({ type: "", text: "" });
            }}
            className={`py-3 flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
              activeTab === "profile"
                ? "border-indigo-500 text-indigo-400 bg-slate-900"
                : "border-transparent text-slate-400 hover:text-white"
            }`}
          >
            <User className="w-4 h-4" /> Edit Profile
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("password");
              setStatus({ type: "", text: "" });
            }}
            className={`py-3 flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
              activeTab === "password"
                ? "border-indigo-500 text-indigo-400 bg-slate-900"
                : "border-transparent text-slate-400 hover:text-white"
            }`}
          >
            <Lock className="w-4 h-4" /> Password
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("delete");
              setStatus({ type: "", text: "" });
            }}
            className={`py-3 flex items-center justify-center gap-1.5 border-b-2 transition cursor-pointer ${
              activeTab === "delete"
                ? "border-red-500 text-red-400 bg-slate-900"
                : "border-transparent text-slate-400 hover:text-red-300"
            }`}
          >
            <Trash2 className="w-4 h-4" /> Delete
          </button>
        </div>

        {/* Status Banner */}
        {status.text && (
          <div
            className={`mx-6 mt-4 p-3 rounded-xl text-xs sm:text-sm border ${
              status.type === "success"
                ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-300"
                : "bg-red-500/10 border-red-500/40 text-red-400"
            }`}
          >
            {status.text}
          </div>
        )}

        {/* Tab 1: Edit Profile & Social Links */}
        {activeTab === "profile" && (
          <form onSubmit={handleProfileSave} className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
            {/* Avatar Upload */}
            <div className="flex flex-col items-center gap-2">
              <div className="relative group">
                <div className="w-24 h-24 rounded-full bg-indigo-600 border-2 border-indigo-400 overflow-hidden flex items-center justify-center text-3xl font-bold uppercase">
                  {profilePic ? (
                    <img src={profilePic} alt={name} className="w-full h-full object-cover" />
                  ) : (
                    name.charAt(0)
                  )}
                </div>
                <label className="absolute bottom-0 right-0 p-2 bg-indigo-600 hover:bg-indigo-500 rounded-full text-white shadow-lg cursor-pointer transition">
                  <Camera className="w-4 h-4" />
                  <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
                </label>
              </div>
              {profilePic && (
                <button
                  type="button"
                  onClick={() => setProfilePic("")}
                  className="text-xs text-slate-400 hover:text-red-400 cursor-pointer"
                >
                  Remove photo
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Display Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* Social Links */}
            <div className="space-y-2.5 pt-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Social Media Links</p>

              <div className="relative">
                <Share2 className="w-4 h-4 text-pink-400 absolute left-3.5 top-3" />
                <input
                  type="url"
                  placeholder="https://instagram.com/username"
                  value={socialLinks.instagram}
                  onChange={(e) => setSocialLinks({ ...socialLinks, instagram: e.target.value })}
                  className="w-full pl-10 pr-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="relative">
                <Code2 className="w-4 h-4 text-slate-300 absolute left-3.5 top-3" />
                <input
                  type="url"
                  placeholder="https://github.com/username"
                  value={socialLinks.github}
                  onChange={(e) => setSocialLinks({ ...socialLinks, github: e.target.value })}
                  className="w-full pl-10 pr-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="relative">
                <Briefcase className="w-4 h-4 text-sky-400 absolute left-3.5 top-3" />
                <input
                  type="url"
                  placeholder="https://linkedin.com/in/username"
                  value={socialLinks.linkedin}
                  onChange={(e) => setSocialLinks({ ...socialLinks, linkedin: e.target.value })}
                  className="w-full pl-10 pr-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="relative">
                <Globe className="w-4 h-4 text-cyan-400 absolute left-3.5 top-3" />
                <input
                  type="url"
                  placeholder="https://x.com/username"
                  value={socialLinks.twitter}
                  onChange={(e) => setSocialLinks({ ...socialLinks, twitter: e.target.value })}
                  className="w-full pl-10 pr-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Save Changes
            </button>
          </form>
        )}

        {/* Tab 2: Change Password */}
        {activeTab === "password" && (
          <form onSubmit={handlePasswordChange} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Current Password</label>
              <input
                type="password"
                required
                placeholder="••••••••"
                value={passwords.currentPassword}
                onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">New Password</label>
              <input
                type="password"
                required
                placeholder="At least 6 characters"
                value={passwords.newPassword}
                onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Confirm New Password</label>
              <input
                type="password"
                required
                placeholder="••••••••"
                value={passwords.confirmNewPassword}
                onChange={(e) => setPasswords({ ...passwords, confirmNewPassword: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              Update Password
            </button>
          </form>
        )}

        {/* Tab 3: Delete Account via Email OTP */}
        {activeTab === "delete" && (
          <div className="p-6 space-y-4">
            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-300 space-y-1">
                <p className="font-semibold text-red-400 text-sm">Permanent Account Deletion</p>
                <p>
                  This will permanently remove your profile, social links, and friend connections. We will send a 6-digit verification OTP to <strong>{user.email}</strong>.
                </p>
              </div>
            </div>

            {!otpSent ? (
              <button
                type="button"
                onClick={handleSendOtp}
                disabled={loading}
                className="w-full py-2.5 bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-semibold rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                Send OTP to My Email
              </button>
            ) : (
              <form onSubmit={handleConfirmDelete} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">Enter 6-Digit Email OTP</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    placeholder="123456"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-center text-lg font-bold tracking-[0.4em] focus:outline-none focus:border-red-500"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={loading}
                    className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-xs font-semibold rounded-xl text-slate-300 cursor-pointer"
                  >
                    Resend OTP
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 py-2.5 bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-semibold rounded-xl flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                    Permanently Delete Account
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}