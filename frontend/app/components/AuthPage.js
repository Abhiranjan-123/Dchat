"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import axios from "axios";
import { API_BASE_URL } from "../config/api";
import {
  Palette,
  Mail,
  Lock,
  User,
  AtSign,
  ArrowRight,
  Loader2,
  Eye,
  EyeOff,
} from "lucide-react";

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";

const normalizeAuthUser = (data) => {
  const u = data?.user || data?.data?.user || data?.data || data;
  if (!u || (!u.id && !u._id)) return null;
  const resolvedId = u.id || u._id;
  return {
    id: resolvedId,
    _id: resolvedId,
    name: u.name || u.fullName || u.username || "User",
    username: u.username || "",
    email: u.email || "",
    profilePic: u.profilePic || u.avatar || "",
    token: data?.token || u.token || "",
  };
};

export default function AuthPage({ onAuthSuccess }) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState("");

  const googleBtnRef = useRef(null);

  const handleGoogleCredentialResponse = useCallback(
    async (response) => {
      if (!response?.credential) {
        setError("Google authentication failed. Please try again.");
        return;
      }

      setGoogleLoading(true);
      setError("");

      try {
        const { data } = await axios.post(`${API_BASE_URL}/auth/google`, {
          credential: response.credential,
          idToken: response.credential,
        });

        const authedUser = normalizeAuthUser(data);
        if (!authedUser) {
          setError("Could not verify Google account with server.");
          return;
        }

        onAuthSuccess?.(authedUser);
      } catch (err) {
        setError(
          err?.response?.data?.message ||
            "Google sign-in is not configured on backend yet (/api/auth/google)."
        );
      } finally {
        setGoogleLoading(false);
      }
    },
    [onAuthSuccess]
  );

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || typeof window === "undefined") return;

    const renderGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      try {
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: handleGoogleCredentialResponse,
        });
        googleBtnRef.current.innerHTML = "";
        window.google.accounts.id.renderButton(googleBtnRef.current, {
          theme: "filled_black",
          size: "large",
          shape: "pill",
          text: mode === "login" ? "signin_with" : "signup_with",
          width: 320,
        });
      } catch {
        // ignore GIS render error
      }
    };

    if (window.google?.accounts?.id) {
      renderGoogleButton();
      return;
    }

    const existingScript = document.getElementById("google-gis-script");
    if (existingScript) {
      existingScript.addEventListener("load", renderGoogleButton);
      return () =>
        existingScript.removeEventListener("load", renderGoogleButton);
    }

    const script = document.createElement("script");
    script.id = "google-gis-script";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleButton;
    document.body.appendChild(script);

    return () => {
      script.onload = null;
    };
  }, [mode, handleGoogleCredentialResponse]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const cleanLoginOrEmail = email.trim();
    const cleanUsername = username.trim().replace(/^@+/, "").toLowerCase();
    const cleanName = name.trim();

    if (mode === "register" && confirmPassword && password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      let data;

      if (mode === "login") {
        const res = await axios.post(`${API_BASE_URL}/auth/login`, {
          identifier: cleanLoginOrEmail,
          email: cleanLoginOrEmail,
          username: cleanLoginOrEmail,
          password,
        });
        data = res.data;
      } else {
        const signupPayload = {
          name: cleanName,
          username: cleanUsername,
          email: cleanLoginOrEmail,
          password,
          confirmPassword: confirmPassword || password,
        };

        try {
          const res = await axios.post(
            `${API_BASE_URL}/auth/signup`,
            signupPayload
          );
          data = res.data;
        } catch (signupErr) {
          if (signupErr?.response?.status === 404) {
            const res = await axios.post(
              `${API_BASE_URL}/auth/register`,
              signupPayload
            );
            data = res.data;
          } else {
            throw signupErr;
          }
        }
      }

      const authedUser = normalizeAuthUser(data);
      if (!authedUser) {
        setError("Invalid server response during authentication.");
        return;
      }

      onAuthSuccess?.(authedUser);
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          "Authentication failed. Check credentials or server status."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#070b14] text-slate-100 flex items-center justify-center p-4 relative overflow-hidden">
      <div className="w-80 h-80 rounded-full bg-violet-600/20 blur-3xl -top-20 -left-20 absolute pointer-events-none" />
      <div className="w-80 h-80 rounded-full bg-indigo-600/20 blur-3xl -bottom-20 -right-20 absolute pointer-events-none" />

      <div className="w-full max-w-md bg-slate-900/85 backdrop-blur-xl border border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="p-3 bg-gradient-to-br from-violet-600 to-indigo-600 rounded-2xl shadow-lg shadow-violet-600/25 mb-3">
            <Palette className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Dchat
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {mode === "login"
              ? "Sign in to your account to continue"
              : "Create your account to get started"}
          </p>
        </div>

        <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-800/80 border border-white/10 mb-5">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError("");
            }}
            className={`py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
              mode === "login"
                ? "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError("");
            }}
            className={`py-2 rounded-xl text-sm font-semibold transition cursor-pointer ${
              mode === "register"
                ? "bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Sign Up
          </button>
        </div>

        {error && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs sm:text-sm text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "register" && (
            <>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full Name"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-800/80 border border-white/10 focus:border-violet-400/70 rounded-xl text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>

              <div className="relative">
                <AtSign className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username (e.g. abhiranjan)"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-800/80 border border-white/10 focus:border-violet-400/70 rounded-xl text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>
            </>
          )}

          <div className="relative">
            <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type={mode === "login" ? "text" : "email"}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={
                mode === "login" ? "Email or Username" : "Email Address"
              }
              className="w-full pl-10 pr-4 py-2.5 bg-slate-800/80 border border-white/10 focus:border-violet-400/70 rounded-xl text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
            />
          </div>

          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type={showPassword ? "text" : "password"}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="w-full pl-10 pr-10 py-2.5 bg-slate-800/80 border border-white/10 focus:border-violet-400/70 rounded-xl text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label="Toggle password visibility"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>

          {mode === "register" && (
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPassword ? "text" : "password"}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm Password"
                className="w-full pl-10 pr-4 py-2.5 bg-slate-800/80 border border-white/10 focus:border-violet-400/70 rounded-xl text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading || googleLoading}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-violet-600/25 transition cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Please wait...</span>
              </>
            ) : (
              <>
                <span>{mode === "login" ? "Login" : "Create Account"}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-white/10" />
          <span className="text-xs uppercase tracking-wider text-slate-400">
            or
          </span>
          <div className="h-px flex-1 bg-white/10" />
        </div>

        <div className="flex flex-col items-center justify-center min-h-[44px]">
          {googleLoading ? (
            <div className="flex items-center gap-2 text-xs text-slate-300 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
              <span>Signing in with Google...</span>
            </div>
          ) : GOOGLE_CLIENT_ID ? (
            <div ref={googleBtnRef} className="flex justify-center" />
          ) : (
            <button
              type="button"
              onClick={() =>
                setError(
                  "Add NEXT_PUBLIC_GOOGLE_CLIENT_ID in Vercel Environment Variables to enable Login with Google."
                )
              }
              className="w-full py-2.5 px-4 rounded-xl bg-slate-800/90 hover:bg-slate-700/90 border border-white/15 text-sm font-medium text-white flex items-center justify-center gap-2.5 transition cursor-pointer"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M12 5c1.6 0 3 .6 4.1 1.7l3.1-3.1C17.3 1.8 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z"
                />
                <path
                  fill="#4285F4"
                  d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.7-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.3 14.8c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3L1.6 7.4C.6 9.4 0 11.6 0 14s.6 4.6 1.6 6.6l3.7-2.8z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5l-3.7 2.8C3.5 19.8 7.4 23 12 23z"
                />
              </svg>
              <span>Continue with Google</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
