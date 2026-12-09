import { useEffect, useRef } from "react";
import { drawFarm } from "./scene.js";

// Canvas that redraws when data changes; with `animate` it also runs a ~15 fps loop for leaf sway / water.
export default function FarmCanvas({ st, se, act, hour, compact = false, animate = false, height, fill = false }) {
  const ref = useRef(null);
  const data = useRef({});
  data.current = { st, se, act: act || st?.act || {}, hour, compact, fill, maxH: height || 600 };

  useEffect(() => {
    const cv = ref.current;
    let raf = 0, last = 0, stop = false;
    const paint = (now = performance.now()) => {
      const dpr = window.devicePixelRatio || 1;
      const w = cv.clientWidth;
      if (!data.current.compact && !data.current.fill) { // height follows width: 0.72 x width, 280-600 px
        const want = Math.round(Math.min(data.current.maxH, Math.max(280, w * 0.72)));
        if (cv.style.height !== `${want}px`) cv.style.height = `${want}px`;
      }
      const h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      }
      const ctx = cv.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawFarm(ctx, w, h, { ...data.current, t: now / 1000 });
    };
    const loop = (now) => {
      if (stop) return;
      if (now - last > 66) { last = now; paint(now); }
      raf = requestAnimationFrame(loop);
    };
    const ro = new ResizeObserver(() => paint());
    ro.observe(cv);
    if (animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) raf = requestAnimationFrame(loop);
    else paint();
    cv._paint = paint;
    return () => { stop = true; cancelAnimationFrame(raf); ro.disconnect(); };
  }, [animate]);

  useEffect(() => { if (!animate) ref.current?._paint?.(); });

  const style = compact ? { height: height || 96 } : fill ? { height: "100%" } : { height: 440 };   // replaced by the width-based height on first paint
  return <canvas ref={ref} className="farm-canvas" style={style}
    role="img" aria-label={st ? `แปลงผัก ${st.stage || ""} ผักรอด ${st.alive ?? 0} ต้น` : "แปลงผัก"} />;
}
