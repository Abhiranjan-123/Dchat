"use client";

import { useState } from "react";
import { X, Smile, Send } from "lucide-react";

const STICKER_PACK = [
  {
    id: "party",
    label: "Party Vibe",
    tag: "fun",
    url: "https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif",
  },
  {
    id: "thumbsup",
    label: "Nice!",
    tag: "react",
    url: "https://media.giphy.com/media/111ebonMs90YLu/giphy.gif",
  },
  {
    id: "mindblown",
    label: "Mind Blown",
    tag: "react",
    url: "https://media.giphy.com/media/26ufdipQqU2lhNA4g/giphy.gif",
  },
  {
    id: "dance",
    label: "Dance Mode",
    tag: "fun",
    url: "https://media.giphy.com/media/blSTtZehjAZ8I/giphy.gif",
  },
  {
    id: "love",
    label: "Heart Love",
    tag: "love",
    url: "https://media.giphy.com/media/3o7abKhOpu0NwenH3O/giphy.gif",
  },
  {
    id: "laugh",
    label: "LOL",
    tag: "fun",
    url: "https://media.giphy.com/media/10JhviFuU2gWD6/giphy.gif",
  },
];

export default function StickerPickerModal({ onClose, onSendSticker }) {
  const [filterTag, setFilterTag] = useState("all");
  const [customGifUrl, setCustomGifUrl] = useState("");

  const visibleStickers =
    filterTag === "all" ? STICKER_PACK : STICKER_PACK.filter((s) => s.tag === filterTag);

  const handleCustomSubmit = (e) => {
    e.preventDefault();
    const clean = customGifUrl.trim();
    if (!clean) return;
    onSendSticker({
      url: clean,
      label: "Custom GIF Sticker",
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-800/70 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Smile className="w-4 h-4 text-amber-400" />
            <h3 className="text-base font-bold text-white">GIF Stickers</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-3 flex items-center gap-2">
          {["all", "fun", "react", "love"].map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setFilterTag(tag)}
              className={`px-3 py-1 rounded-full text-xs font-semibold capitalize cursor-pointer transition ${
                filterTag === tag
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              {tag}
            </button>
          ))}
        </div>

        <div className="p-5 grid grid-cols-3 gap-3 max-h-64 overflow-y-auto">
          {visibleStickers.map((sticker) => (
            <button
              key={sticker.id}
              type="button"
              onClick={() => onSendSticker({ url: sticker.url, label: sticker.label })}
              className="group p-2 rounded-xl bg-slate-800/70 hover:bg-slate-800 border border-slate-700/70 hover:border-indigo-500 flex flex-col items-center gap-1.5 transition cursor-pointer"
            >
              <img
                src={sticker.url}
                alt={sticker.label}
                className="w-20 h-20 object-contain rounded-lg group-hover:scale-105 transition"
              />
              <span className="text-[11px] text-slate-300 font-medium truncate w-full text-center">
                {sticker.label}
              </span>
            </button>
          ))}
        </div>

        <form
          onSubmit={handleCustomSubmit}
          className="px-5 py-3.5 bg-slate-950/70 border-t border-slate-800 flex items-center gap-2"
        >
          <input
            type="url"
            value={customGifUrl}
            onChange={(e) => setCustomGifUrl(e.target.value)}
            placeholder="Or paste any .gif link..."
            className="flex-1 px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={!customGifUrl.trim()}
            className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" /> Send
          </button>
        </form>
      </div>
    </div>
  );
}