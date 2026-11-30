"use client";

import { useRef, useState, useEffect, useCallback } from "react";
import { X, Send, Undo2, Trash2 } from "lucide-react";

const COLORS = ["#ffffff", "#a78bfa", "#38bdf8", "#34d399", "#fbbf24", "#fb7185"];

export default function SketchPadModal({
  onClose,
  onSendSketch,
  onSend,
  onSave,
}) {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);

  const [drawing, setDrawing] = useState(false);
  const [color, setColor] = useState("#ffffff");
  const [lineWidth, setLineWidth] = useState(4);
  const [history, setHistory] = useState([]);

  const exportCanvasData = useCallback((canvas) => {
    try {
      // Compact JPEG keeps base64 payload small for fast socket/DB delivery
      const tempCanvas = document.createElement("canvas");
      tempCanvas.width = canvas.width;
      tempCanvas.height = canvas.height;
      const tCtx = tempCanvas.getContext("2d");
      tCtx.fillStyle = "#0b1020";
      tCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
      tCtx.drawImage(canvas, 0, 0);
      return tempCanvas.toDataURL("image/jpeg", 0.85);
    } catch {
      return canvas.toDataURL("image/png");
    }
  }, []);

  const saveSnapshot = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setHistory((prev) => [...prev.slice(-19), canvas.toDataURL("image/png")]);
  }, []);

  const initCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;

    const prevImage =
      canvas.width > 0 && canvas.height > 0
        ? canvas.toDataURL("image/png")
        : null;

    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (prevImage) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, rect.width, rect.height);
      };
      img.src = prevImage;
    }
  }, []);

  useEffect(() => {
    initCanvasSize();
    window.addEventListener("resize", initCanvasSize);
    return () => window.removeEventListener("resize", initCanvasSize);
  }, [initCanvasSize]);

  const getPoint = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches?.[0]?.clientX ?? e.clientX;
    const clientY = e.touches?.[0]?.clientY ?? e.clientY;
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  };

  const startDraw = (e) => {
    e.preventDefault();
    saveSnapshot();
    const ctx = canvasRef.current.getContext("2d");
    const pt = getPoint(e);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    setDrawing(true);
  };

  const moveDraw = (e) => {
    if (!drawing) return;
    e.preventDefault();
    const ctx = canvasRef.current.getContext("2d");
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const endDraw = () => {
    if (!drawing) return;
    const ctx = canvasRef.current.getContext("2d");
    ctx.closePath();
    setDrawing(false);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));

    const canvas = canvasRef.current;
    const container = containerRef.current;
    const ctx = canvas.getContext("2d");
    const rect = container.getBoundingClientRect();

    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = "#0b1020";
      ctx.fillRect(0, 0, rect.width, rect.height);
      ctx.drawImage(img, 0, 0, rect.width, rect.height);
    };
    img.src = last;
  };

  const handleClear = () => {
    saveSnapshot();
    const canvas = canvasRef.current;
    const container = containerRef.current;
    const ctx = canvas.getContext("2d");
    const rect = container.getBoundingClientRect();
    ctx.fillStyle = "#0b1020";
    ctx.fillRect(0, 0, rect.width, rect.height);
  };

  const handleSend = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const imageData = exportCanvasData(canvas);
    const handler = onSendSketch || onSend || onSave;
    handler?.(imageData);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col justify-between p-2 sm:p-6">
      {/* Top Bar: Cut/Close at top + brush controls */}
      <div className="w-full max-w-3xl mx-auto flex items-center justify-between gap-2 px-2 py-2 bg-slate-900/90 border border-white/10 rounded-2xl">
        <button
          type="button"
          onClick={onClose}
          title="Cut / Close Sketch"
          className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs sm:text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <X className="w-4 h-4" />
          <span>Cut</span>
        </button>

        <div className="flex items-center gap-1.5">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              style={{ backgroundColor: c }}
              aria-label={`Color ${c}`}
              className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full transition cursor-pointer ${
                color === c ? "ring-2 ring-white scale-110" : "opacity-75"
              }`}
            />
          ))}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleUndo}
            disabled={history.length === 0}
            title="Undo"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleClear}
            title="Clear"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Sketch Canvas: Full phone width & ~70% viewport height */}
      <div
        ref={containerRef}
        className="w-full max-w-3xl mx-auto h-[70dvh] rounded-2xl overflow-hidden border border-white/15 shadow-2xl bg-[#0b1020] touch-none"
      >
        <canvas
          ref={canvasRef}
          onMouseDown={startDraw}
          onMouseMove={moveDraw}
          onMouseUp={endDraw}
          onMouseLeave={endDraw}
          onTouchStart={startDraw}
          onTouchMove={moveDraw}
          onTouchEnd={endDraw}
          className="block w-full h-full cursor-crosshair"
        />
      </div>

      {/* Bottom Bar: Stroke size + Prominent Send button */}
      <div className="w-full max-w-3xl mx-auto flex items-center justify-between gap-3 px-2 py-2 bg-slate-900/90 border border-white/10 rounded-2xl">
        <div className="flex items-center gap-2 px-2">
          <span className="text-xs text-slate-400">Size</span>
          <input
            type="range"
            min="2"
            max="16"
            value={lineWidth}
            onChange={(e) => setLineWidth(Number(e.target.value))}
            className="w-20 sm:w-28 accent-violet-500 cursor-pointer"
          />
        </div>

        <button
          type="button"
          onClick={handleSend}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-sm font-semibold flex items-center gap-2 shadow-lg shadow-violet-600/25 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span>Send Sketch</span>
        </button>
      </div>
    </div>
  );
}
