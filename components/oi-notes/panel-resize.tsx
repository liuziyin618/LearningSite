"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";

type Widths = Record<string, number>;
export function usePanelWidths(owner: string, space: string, panels: readonly string[]) {
  const key = `oi-panel-widths:${owner}:${space}:1`,
    allowed = useRef(panels),
    [widths, setWidths] = useState<Widths>({}),
    current = useRef<Widths>({});
  useEffect(() => {
    let saved: Widths = {};
    try {
      const value = JSON.parse(localStorage.getItem(key) || "{}");
      for (const panel of allowed.current) {
        const width = value?.[panel];
        if (typeof width === "number" && Number.isFinite(width) && width >= 120 && width <= 1200) saved[panel] = width;
      }
    } catch {}
    current.current = saved;
    setWidths(saved);
  }, [key]);
  const change = useCallback(
    (panel: string, width: number | undefined, persist = true) => {
      if (!allowed.current.includes(panel)) return;
      const next = { ...current.current };
      if (width === undefined) delete next[panel];
      else if (Number.isFinite(width)) next[panel] = Math.round(width);
      current.current = next;
      setWidths(next);
      if (persist)
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {}
    },
    [key],
  );
  const style = Object.fromEntries(
    Object.entries(widths).map(([name, width]) => [`--saved-${name}`, `${width}px`]),
  ) as CSSProperties;
  return { widths, change, style };
}
export function panelWidth(selector: string) {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) return 0;
  const style = getComputedStyle(element);
  return style.display === "none" || style.visibility === "hidden" ? 0 : element.getBoundingClientRect().width;
}

type Drag = {
  pointer: number;
  x: number;
  width: number;
  original: number | undefined;
  latest: number | undefined;
  target: HTMLElement;
  moved: boolean;
};
export function PanelResize({
  label,
  target,
  className,
  value,
  min,
  max,
  direction = 1,
  onChange,
}: {
  label: string;
  target: string;
  className: string;
  value: number | undefined;
  min: number;
  max: () => number;
  direction?: 1 | -1;
  onChange: (width: number | undefined, persist?: boolean) => void;
}) {
  const drag = useRef<Drag | null>(null),
    latest = useRef({ min, max, onChange }),
    [active, setActive] = useState(false),
    [range, setRange] = useState({ min, max: min, now: min });
  latest.current = { min, max, onChange };
  const measure = useCallback(() => {
    const { min, max } = latest.current;
    const maximum = Math.max(min, Math.floor(max()));
    setRange({ min, max: maximum, now: Math.round(panelWidth(target) || min) });
  }, [target]);
  useEffect(() => {
    const element = document.querySelector(target);
    measure();
    const observer = new ResizeObserver(measure);
    if (element) observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [target, measure]);
  function limit(width: number) {
    const { min, max } = latest.current;
    return Math.round(Math.max(min, Math.min(Math.max(min, max()), width)));
  }
  function finish(commit: boolean) {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    setActive(false);
    document.documentElement.classList.remove("panel-resizing");
    if (state.target.hasPointerCapture(state.pointer)) state.target.releasePointerCapture(state.pointer);
    if (state.moved || !commit) latest.current.onChange(commit ? state.latest : state.original, true);
  }
  useEffect(() => {
    const cancel = () => finish(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && drag.current) {
        event.preventDefault();
        cancel();
      }
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", escape);
      if (drag.current) {
        drag.current = null;
        document.documentElement.classList.remove("panel-resizing");
      }
    };
  }, []);
  function start(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    const element = event.currentTarget;
    element.focus({ preventScroll: true });
    drag.current = {
      pointer: event.pointerId,
      x: event.clientX,
      width: panelWidth(target),
      original: value,
      latest: value,
      target: element,
      moved: false,
    };
    element.setPointerCapture(event.pointerId);
    setActive(true);
    document.documentElement.classList.add("panel-resizing");
  }
  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={range.min}
      aria-valuemax={range.max}
      aria-valuenow={range.now}
      tabIndex={0}
      title="拖动调整宽度；双击恢复默认；方向键微调"
      className={`panel-resize ${className} ${active ? "dragging" : ""}`}
      onPointerDown={start}
      onPointerMove={(event) => {
        const state = drag.current;
        if (!state || state.pointer !== event.pointerId) return;
        const delta = direction * (event.clientX - state.x);
        if (!state.moved && Math.abs(delta) < 2) return;
        state.moved = true;
        state.latest = limit(state.width + delta);
        latest.current.onChange(state.latest, false);
      }}
      onPointerUp={() => finish(true)}
      onPointerCancel={() => finish(false)}
      onLostPointerCapture={() => finish(true)}
      onDoubleClick={() => {
        finish(false);
        latest.current.onChange(undefined, true);
      }}
      onKeyDown={(event) => {
        let width: number | undefined;
        const step = event.shiftKey ? 40 : 10;
        if (event.key === "ArrowLeft") width = limit(panelWidth(target) - direction * step);
        else if (event.key === "ArrowRight") width = limit(panelWidth(target) + direction * step);
        else if (event.key === "Home") width = range.min;
        else if (event.key === "End") width = range.max;
        else return;
        event.preventDefault();
        latest.current.onChange(width, true);
      }}
    />
  );
}
