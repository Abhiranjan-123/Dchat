"use client";

import { useState, useEffect, useRef } from "react";
import { X, Video, Square, Sparkles, Loader2 } from "lucide-react";

const FILTERS = [
  { id: "normal", label: "Normal", css: "none" },
  { id: "vibrant", label: "Vibrant", css: "saturate(1.65) contrast(1.12)" },
  { id: "neon", label: "Neon", css: "hue-rotate(265deg) saturate(1.8) contrast(1.2)" },
  { id: "retro", label: "Retro", css: "sepia(0.75) contrast(1.08)" },
  { id: "cool", label: "Cool Cyber", css: "hue-rotate(180deg) saturate(1.35)" },
];

export default function SnapCameraModal({ onClose, onSendSnap }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);

  const [selectedFilter, setSelectedFilter] = useState(FILTERS[0]);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  useEffect(() => {
    let active = true;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "user" }, audio: true })
      .then((stream) => {
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        setCameraReady(true);
      })
      .catch(() => {
        if (active) {
          setCameraError("Camera/mic permission denied or no webcam found.");
        }
      });

    return () => {
      active = false;
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0);
      return;
    }

    const timer = setInterval(() => {
      setRecordSeconds((prev) => {
        if (prev + 1 >= 10) {
          stopRecording();
          return 10;
        }
        return prev + 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [recording]);

  const startRecording = () => {
    if (!streamRef.current || recording) return;
    chunksRef.current = [];
    const options = MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")
      ? { mimeType: "video/webm;codecs=vp8,opus" }
      : undefined;

    const recorder = new MediaRecorder(streamRef.current, options);
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        chunksRef.current.push(e.data);
      }
    };

    recorder.onstop = () => {
      const mime = recorder.mimeType || "video/webm";
      const blob = new Blob(chunksRef.current, { type: mime });
      const reader = new FileReader();
      reader.onloadend = () => {
        onSendSnap({
          dataUrl: reader.result,
          filterName: selectedFilter.label,
          mimeType: mime,
        });
      };
      reader.readAsDataURL(blob);
    };

    recorder.start();
    recorderRef.current = recorder;
    setRecording(true);
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-800/70 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-fuchsia-400" />
            <h3 className="text-base font-bold text-white">Send a Snap (Short Video)</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 bg-slate-950">
          {cameraError ? (
            <div className="h-64 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center p-4 text-center text-xs text-rose-300">
              {cameraError}
            </div>
          ) : (
            <div className="relative rounded-xl overflow-hidden bg-slate-900 border border-slate-800 aspect-video flex items-center justify-center">
              {!cameraReady && (
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-400" /> Starting camera...
                </div>
              )}
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                style={{ filter: selectedFilter.css }}
                className="w-full h-full object-cover scale-x-[-1]"
              />
              {recording && (
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-rose-600 text-white text-xs font-bold flex items-center gap-1.5 animate-pulse">
                  REC • {recordSeconds}s / 10s
                </span>
              )}
              <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-lg bg-black/60 text-[11px] font-semibold text-slate-200">
                Filter: {selectedFilter.label}
              </span>
            </div>
          )}

          <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                disabled={recording}
                onClick={() => setSelectedFilter(f)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition ${
                  selectedFilter.id === f.id
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-900 border-t border-slate-800 flex items-center justify-between">
          <span className="text-xs text-slate-400">Max 10 sec short video snap</span>

          {!recording ? (
            <button
              type="button"
              disabled={!cameraReady}
              onClick={startRecording}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Video className="w-4 h-4" /> Record Snap
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-4 h-4" /> Stop & Send Snap
            </button>
          )}
        </div>
      </div>
    </div>
  );
}