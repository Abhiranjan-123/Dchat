"use client";

import { useState, useRef, useEffect } from "react";
import { X, Eraser, Pencil, Undo2, Trash2, Send } from "lucide-react";

const COLORS = ["#ffffff", "#6366f1", "#22d3ee", "#f43f5e", "#facc15", "#34d399"];

export default function SketchPadModal({ onClose, onSendSketch }) {
  const canvasRef = useRef(null);
  const [drawing, setDrawing] = useState(false);
  const [color, setColor] = useState("#6366f1");
  const [size, setSize] = useState(4);
  const [isEraser, setIsEraser] = useState(false);
  const [history, setHistory] = useState([]);

  const saveSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/png");
    setHistory((prev) => [...prev.slice(-19), dataUrl]);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHistory([canvas.toDataURL("image/png")]);
  }, []);

  const getCoords = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  const startDraw = (e) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const { x, y } = getCoords(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    setDrawing(true);
  };

  const draw = (e) => {
    if (!drawing) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const { x, y } = getCoords(e);

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = isEraser ? size * 3 : size;
    ctx.strokeStyle = isEraser ? "#0f172a" : color;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDraw = () => {
    if (!drawing) return;
    setDrawing(false);
    saveSnapshot();
  };

  const handleUndo = () => {
    if (history.length <= 1) return;
    const nextHistory = history.slice(0, -1);
    const prevImgData = nextHistory[nextHistory.length - 1];
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
    };
    img.src = prevImgData;
    setHistory(nextHistory);
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    saveSnapshot();
  };

  const handleSend = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/png");
    onSendSketch(dataUrl);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-800/70 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-bold text-white">Draw & Send Sketch</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-5 py-3 bg-slate-950/60 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setIsEraser(false);
                  setColor(c);
                }}
                style={{ backgroundColor: c }}
                className={`w-6 h-6 rounded-full border-2 transition cursor-pointer ${
                  !isEraser && color === c ? "border-indigo-400 scale-110" : "border-slate-700"
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsEraser(false)}
              title="Pen"
              className={`p-2 rounded-lg text-xs cursor-pointer ${
                !isEraser ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300"
              }`}
            >
              <Pencil className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsEraser(true)}
              title="Eraser"
              className={`p-2 rounded-lg text-xs cursor-pointer ${
                isEraser ? "bg-indigo-600 text-white" : "bg-slate-800 text-slate-300"
              }`}
            >
              <Eraser className="w-4 h-4" />
            </button>
            <input
              type="range"
              min="2"
              max="14"
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              title="Brush Size"
              className="w-20 accent-indigo-500 cursor-pointer"
            />
            <button
              type="button"
              onClick={handleUndo}
              disabled={history.length <= 1}
              title="Undo"
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleClear}
              title="Clear Canvas"
              className="p-2 rounded-lg bg-slate-800 hover:bg-red-500/20 text-slate-300 hover:text-red-400 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Drawing Surface */}
        <div className="p-4 bg-slate-950 flex justify-center">
          <canvas
            ref={canvasRef}
            width={640}
            height={360}
            onMouseDown={startDraw}
            onMouseMove={draw}
            onMouseUp={stopDraw}
            onMouseLeave={stopDraw}
            onTouchStart={startDraw}
            onTouchMove={draw}
            onTouchEnd={stopDraw}
            className="w-full max-h-[340px] rounded-xl border border-slate-800 touch-none cursor-crosshair bg-slate-900"
          />
        </div>

        <div className="px-5 py-3.5 bg-slate-900 border-t border-slate-800 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSend}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-4 h-4" /> Send Sketch
          </button>
        </div>
      </div>
    </div>
  );
}