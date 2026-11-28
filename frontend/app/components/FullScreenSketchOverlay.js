"use client";

import { useState, useEffect } from "react";
import { X, Sparkles, PenTool } from "lucide-react";

export default function FullScreenSketchOverlay({
  sketchUrl,
  senderLabel = "Sketch",
  onClose,
  onReplySketch,
}) {
  const [secondsLeft, setSecondsLeft] = useState(10);

  useEffect(() => {
    if (!sketchUrl) return;
    setSecondsLeft(10);

    const countdown = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(countdown);
          onClose?.();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(countdown);
  }, [sketchUrl, onClose]);

  if (!sketchUrl) return null;

  const progressPercent = (secondsLeft / 10) * 100;

  return (
    <div className="fixed inset-0 z-[90] bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-center p-4 sm:p-8">
      {/* Top Bar */}
      <div className="w-full max-w-4xl flex items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2 text-indigo-300 text-sm font-semibold min-w-0">
          <Sparkles className="w-4 h-4 text-indigo-400 animate-pulse shrink-0" />
          <span className="truncate">
            {senderLabel} • Full Screen ({secondsLeft}s)
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onReplySketch && (
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onReplySketch();
              }}
              className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg cursor-pointer transition"
            >
              <PenTool className="w-3.5 h-3.5" /> Reply with Sketch
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
          >
            <X className="w-4 h-4" /> Close
          </button>
        </div>
      </div>

      {/* 10s Progress Bar */}
      <div className="w-full max-w-4xl h-1.5 bg-slate-800 rounded-full overflow-hidden mb-5">
        <div
          style={{ width: `${progressPercent}%` }}
          className="h-full bg-gradient-to-r from-indigo-500 via-cyan-400 to-fuchsia-500 transition-all duration-1000 ease-linear"
        />
      </div>

      {/* Full Screen Sketch Canvas Display */}
      <div className="flex-1 w-full max-w-4xl flex items-center justify-center overflow-hidden">
        <img
          src={sketchUrl}
          alt="Full screen sketch"
          className="max-h-full max-w-full object-contain rounded-2xl border border-indigo-500/30 shadow-2xl bg-slate-900"
        />
      </div>
    </div>
  );
}