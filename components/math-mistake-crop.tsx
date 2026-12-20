"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Crop } from "lucide-react";
import { encodeMathPhoto, errorText, fullPhoto, mathPhotoUrl, type PhotoCrop } from "./math-mistake-client";
import { Modal } from "./ui";

const corners = {
  "top-left": "左上角", "top-right": "右上角", "bottom-left": "左下角", "bottom-right": "右下角"
} as const;
type Corner = keyof typeof corners;
type Point = { x: number; y: number };
type Drag = { pointerId: number; start: Point; crop: PhotoCrop; mode: Corner | "draw" | "move" };
const minimum = .04;
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));

function resize(crop: PhotoCrop, corner: Corner, dx: number, dy: number): PhotoCrop {
  const left = corner.endsWith("left");
  const top = corner.startsWith("top");
  return {
    left: left ? clamp(crop.left + dx, 0, crop.right - minimum) : crop.left,
    top: top ? clamp(crop.top + dy, 0, crop.bottom - minimum) : crop.top,
    right: left ? crop.right : clamp(crop.right + dx, crop.left + minimum, 1),
    bottom: top ? crop.bottom : clamp(crop.bottom + dy, crop.top + minimum, 1)
  };
}

export function MathMistakeCrop({ file, purpose, onClose, onCrop }: {
  file: File; purpose: "question" | "diagram" | "grading"; onClose: () => void; onCrop: (data: string) => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<Drag | null>(null);
  const [url, setUrl] = useState("");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [crop, setCrop] = useState(fullPhoto);

  useEffect(() => {
    try {
      const src = mathPhotoUrl(file);
      setUrl(src);
      return () => URL.revokeObjectURL(src);
    } catch (error) {
      setError(errorText(error));
    }
  }, [file]);

  function point(event: PointerEvent): Point {
    const box = surface.current!.getBoundingClientRect();
    return { x: clamp((event.clientX - box.left) / box.width, 0, 1), y: clamp((event.clientY - box.top) / box.height, 0, 1) };
  }

  function begin(event: PointerEvent, corner?: Corner) {
    if (!ready || !event.isPrimary || event.button !== 0 || !surface.current) return;
    event.preventDefault();
    event.stopPropagation();
    const start = point(event);
    const isInside = start.x > crop.left && start.x < crop.right && start.y > crop.top && start.y < crop.bottom;
    drag.current = { pointerId: event.pointerId, crop, start, mode: corner ?? (crop !== fullPhoto && isInside ? "move" : "draw") };
    surface.current.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent) {
    const active = drag.current;
    if (!active || event.pointerId !== active.pointerId) return;
    const end = point(event);
    const dx = end.x - active.start.x;
    const dy = end.y - active.start.y;
    const box = active.crop;
    if (active.mode === "draw") {
      if (Math.abs(dx) < minimum || Math.abs(dy) < minimum) return;
      setCrop({
        left: Math.min(end.x, active.start.x), right: Math.max(end.x, active.start.x),
        top: Math.min(end.y, active.start.y), bottom: Math.max(end.y, active.start.y)
      });
    } else if (active.mode === "move") {
      const x = clamp(dx, -box.left, 1 - box.right);
      const y = clamp(dy, -box.top, 1 - box.bottom);
      setCrop({ left: box.left + x, top: box.top + y, right: box.right + x, bottom: box.bottom + y });
    } else {
      setCrop(resize(box, active.mode, dx, dy));
    }
  }

  function finish(event: PointerEvent) {
    if (event.pointerId === drag.current?.pointerId) drag.current = null;
  }

  function nudge(event: KeyboardEvent, corner: Corner) {
    const step = event.shiftKey ? .05 : .015;
    const directions: Record<string, Point> = {
      ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step }
    };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    setCrop(box => resize(box, corner, direction.x, direction.y));
  }

  function confirm() {
    if (!image.current || !ready) return;
    setError("");
    try {
      onCrop(encodeMathPhoto(image.current, crop));
    } catch (error) {
      setError(errorText(error));
    }
  }

  return <Modal title="裁剪照片" onClose={onClose} wide footer={
    <div className="mm-crop-actions">
      <button type="button" className="text-button" disabled={!ready} onClick={() => setCrop(fullPhoto)}>重置</button>
      <button type="button" className="button primary" disabled={!ready} onClick={confirm}><Crop size={18} />{purpose === "grading" ? "裁剪并分析" : purpose === "diagram" ? "使用配图" : "裁剪并识别"}</button>
    </div>
  }>
    <div className="mm-crop">
      <p className="mm-muted">{purpose === "grading" ? "拖动四角，只保留这道题的作答和计算过程。" : "拖动四角，只保留题干、选项和题图。"}</p>
      {error && <p className="mm-error" role="alert">{error}</p>}
      {url && <div className="mm-crop-surface" data-ready={ready} ref={surface} onPointerDown={event => begin(event)}
        onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
        <img ref={image} src={url} alt="待裁剪的原图" draggable={false}
          onLoad={() => setReady(true)} onError={() => setError("无法打开照片，请使用 JPEG 或 PNG 图片")} />
        {ready && <div className="mm-crop-area" style={{
          left: `${crop.left * 100}%`, top: `${crop.top * 100}%`,
          width: `${(crop.right - crop.left) * 100}%`, height: `${(crop.bottom - crop.top) * 100}%`
        }}>
          {Object.entries(corners).map(([position, label]) => <button key={position} type="button" className={`mm-crop-handle ${position}`}
            aria-label={`裁剪框${label}`} onPointerDown={event => begin(event, position as Corner)} onKeyDown={event => nudge(event, position as Corner)} />)}
        </div>}
      </div>}
    </div>
  </Modal>;
}
