import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Phrase } from "../../content/hero";
import { heroFor, useStrings } from "../../content/localized";
import { useLocale } from "../../i18n";
import { pendulum as P } from "../../motion";
import {
  type ArmMode,
  angleFromPointer,
  clearAngle,
  clipPath,
  initialReveal,
  type Reveal,
  releaseVelocity,
  type Side,
  type Swing,
  scriptedAngle,
  stepSwing,
  swingLimit,
  updateReveal,
} from "./pendulum";
import "./hero.css";

function PhraseText({ phrase }: { phrase: Phrase }) {
  if (!phrase.accent) return <>{phrase.text}</>;
  const at = phrase.text.indexOf(phrase.accent);
  if (at < 0) return <>{phrase.text}</>;
  return (
    <>
      {phrase.text.slice(0, at)}
      <span className="mk-stage__accent">{phrase.accent}</span>
      {phrase.text.slice(at + phrase.accent.length)}
    </>
  );
}

interface Box {
  left: number;
  right: number;
  top: number;
}

/**
 * The full-bleed hero (owner brief §4, owner review 2026-12-01). An original take on a logo swinging
 * on a rope: the whole hero is the stage, and the rope line wipes one phrase, and its background, into
 * the next as it sweeps across. `children` is the bottom bar with the page's H1 and calls to action. The phrases are decorative and hidden from
 * assistive technology; the page's H1 and copy carry the meaning. Without JavaScript, or with reduced
 * motion, the first phrase rests and "Next message" swaps instantly.
 */
export function RopeHero({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const s = useStrings();
  const heroPhrases = heroFor(locale);
  const stage = useRef<HTMLDivElement>(null);
  const rope = useRef<HTMLDivElement>(null);
  const bob = useRef<HTMLButtonElement>(null);
  const nextRequest = useRef<() => void>(() => {});
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    const el = stage.current;
    const ropeEl = rope.current;
    const bobEl = bob.current;
    if (!el || !ropeEl || !bobEl) return;
    const layers = [...el.querySelectorAll<HTMLElement>("[data-layer]")];
    const count = layers.length;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

    let width = 0;
    let anchorX = 0;
    // The rope hangs from a point above the hero, so it enters from the top edge at an angle and a
    // modest swing is enough to sweep across the whole phrase.
    let anchorDrop = 0;
    let boxes: Box[] = [];
    let swing: Swing = { angle: 0, velocity: 0 };
    let reveal: Reveal = initialReveal();
    let shownIndex = -1;
    let mode: "free" | "drag" | "script" = "free";
    let samples: { t: number; angle: number }[] = [];
    let script = { t0: 0, from: 0, side: 1 as 1 | -1 };
    let announceOnChange = false;
    let lastTouch = Number.NEGATIVE_INFINITY;
    let simTime = 0;
    let last = 0;
    let frame = 0;
    let onScreen = true;
    const history: { t: number; a: number }[] = [];

    const measure = () => {
      const r = el.getBoundingClientRect();
      width = r.width;
      anchorX = r.width / 2;
      anchorDrop = Number.parseFloat(getComputedStyle(el).getPropertyValue("--mk-anchor-offset")) || 0;
      boxes = layers.map((layer) => {
        const p = layer.querySelector<HTMLElement>("[data-phrase]")?.getBoundingClientRect();
        if (!p) return { left: 0, right: 0, top: 1 };
        return {
          left: p.left - r.left - anchorX,
          right: p.right - r.left - anchorX,
          top: p.top - r.top + anchorDrop,
        };
      });
    };

    const clearFor = (i: number) => {
      const a = boxes[i % count];
      const b = boxes[(i + 1) % count];
      if (!a || !b) return P.maxAngle - 0.12;
      return clearAngle({
        left: Math.min(a.left, b.left),
        right: Math.max(a.right, b.right),
        top: Math.min(a.top, b.top),
      });
    };

    const applyRoles = () => {
      if (reveal.index === shownIndex) return;
      shownIndex = reveal.index;
      const next = (reveal.index + 1) % count;
      layers.forEach((layer, i) => {
        layer.dataset["role"] = i === reveal.index ? "base" : i === next ? "next" : "off";
      });
      if (announceOnChange) {
        announceOnChange = false;
        setAnnouncement(layers[reveal.index]?.textContent ?? "");
      }
    };

    const render = () => {
      ropeEl.style.transform = `rotate(${(-swing.angle).toFixed(4)}rad)`;
      applyRoles();
      const next = layers[(reveal.index + 1) % count];
      if (next) next.style.clipPath = clipPath(reveal, clearFor(reveal.index), anchorX, width, -anchorDrop);
    };

    const tick = (now: number) => {
      frame = 0;
      const t = now / 1000;
      const dt = last ? t - last : 0;
      last = t;
      const clear = clearFor(reveal.index);
      let armMode: ArmMode = "auto";
      let armSide: Side | undefined;

      if (mode === "script") {
        const s = scriptedAngle(t - script.t0, script.from, script.side, clear);
        swing = { angle: s.angle, velocity: 0 };
        armMode = s.mode;
        armSide = s.armSide === 0 ? undefined : s.armSide;
        if (s.done) mode = "free";
      } else if (mode === "free") {
        swing = stepSwing(swing, dt, simTime, t - lastTouch > P.idleAfter, swingLimit(clear));
      }
      simTime += Math.min(dt, P.maxFrame);

      history.push({ t, a: Math.abs(swing.angle) });
      while (history.length && (history[0]?.t ?? t) < t - P.settleAfter) history.shift();
      const peak = history.reduce((m, h) => Math.max(m, h.a), 0);
      const calm = mode === "free" && peak < P.settleAngleFactor * clear;

      reveal = updateReveal(reveal, {
        angle: swing.angle,
        clear,
        dt: Math.min(dt, P.maxFrame),
        now: t,
        calm,
        mode: armMode,
        count,
        ...(armSide === undefined ? {} : { armSide }),
      });
      render();
      if (onScreen && !document.hidden) frame = requestAnimationFrame(tick);
    };

    const start = () => {
      if (frame || reduce.matches || !onScreen || document.hidden) return;
      last = 0;
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };

    // Pointer: grab the mark, drag it, throw it.
    const pointerAngle = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return angleFromPointer(
        e.clientX - r.left - anchorX,
        e.clientY - r.top + anchorDrop,
        swingLimit(clearFor(reveal.index)),
      );
    };
    const onDown = (e: PointerEvent) => {
      if (reduce.matches || e.button !== 0) return;
      e.preventDefault();
      bobEl.setPointerCapture(e.pointerId);
      mode = "drag";
      el.dataset["dragging"] = "true";
      const t = performance.now() / 1000;
      lastTouch = t;
      swing = { angle: pointerAngle(e), velocity: 0 };
      samples = [{ t, angle: swing.angle }];
      start();
    };
    const onMove = (e: PointerEvent) => {
      if (mode !== "drag") return;
      const t = performance.now() / 1000;
      lastTouch = t;
      swing = { angle: pointerAngle(e), velocity: 0 };
      samples.push({ t, angle: swing.angle });
      if (samples.length > 24) samples.shift();
    };
    const onUp = (e: PointerEvent) => {
      if (mode !== "drag") return;
      if (bobEl.hasPointerCapture(e.pointerId)) bobEl.releasePointerCapture(e.pointerId);
      swing = { angle: swing.angle, velocity: releaseVelocity(samples) };
      lastTouch = performance.now() / 1000;
      mode = "free";
      delete el.dataset["dragging"];
    };

    nextRequest.current = () => {
      if (reduce.matches) {
        reveal = initialReveal((reveal.index + 1) % count);
        announceOnChange = true;
        render();
        return;
      }
      if (mode === "script") return;
      const t = performance.now() / 1000;
      lastTouch = t;
      announceOnChange = true;
      const side: 1 | -1 = reveal.armed !== 0 ? reveal.armed : swing.angle >= 0 ? 1 : -1;
      script = { t0: t, from: swing.angle, side };
      mode = "script";
      start();
    };

    const resize = new ResizeObserver(() => {
      measure();
      render();
    });
    resize.observe(el);
    const io = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? true;
      if (onScreen) start();
      else stop();
    });
    io.observe(el);
    const onVisibility = () => (document.hidden ? stop() : start());
    const onReduce = () => {
      if (reduce.matches) {
        stop();
        mode = "free";
        swing = { angle: 0, velocity: 0 };
        reveal = initialReveal(reveal.index);
        render();
      } else start();
    };
    document.addEventListener("visibilitychange", onVisibility);
    reduce.addEventListener("change", onReduce);
    bobEl.addEventListener("pointerdown", onDown);
    bobEl.addEventListener("pointermove", onMove);
    bobEl.addEventListener("pointerup", onUp);
    bobEl.addEventListener("pointercancel", onUp);

    measure();
    el.dataset["ready"] = "true";
    render();
    start();

    return () => {
      stop();
      resize.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      reduce.removeEventListener("change", onReduce);
      bobEl.removeEventListener("pointerdown", onDown);
      bobEl.removeEventListener("pointermove", onMove);
      bobEl.removeEventListener("pointerup", onUp);
      bobEl.removeEventListener("pointercancel", onUp);
      ropeEl.style.transform = "";
      for (const layer of layers) layer.style.clipPath = "";
      delete el.dataset["ready"];
      delete el.dataset["dragging"];
      nextRequest.current = () => {};
    };
  }, []);

  return (
    <section className="mk-hero" aria-labelledby="hero-title">
      <div ref={stage} className="mk-stage">
        {heroPhrases.map((p, i) => (
          <div
            key={p.text}
            className="mk-stage__layer"
            aria-hidden="true"
            data-layer=""
            data-kind={p.kind}
            data-tone={p.tone}
            data-role={i === 0 ? "base" : i === 1 ? "next" : "off"}
          >
            <p className="mk-stage__phrase" data-phrase="">
              <PhraseText phrase={p} />
            </p>
          </div>
        ))}
        <div ref={rope} className="mk-stage__rope">
          <span className="mk-stage__line" aria-hidden="true" />
          {/* The mark is the control: drag or throw it with a pointer; Enter or Space shows the next
              message from the keyboard (owner review: no separate buttons on the stage). */}
          <button
            ref={bob}
            type="button"
            className="mk-stage__bob"
            aria-label={s.hero.next}
            onClick={(e) => {
              // Pointer clicks end a drag; only keyboard activation (detail 0) advances.
              if (e.detail === 0) nextRequest.current();
            }}
          >
            <img src="/brand/wakeelk-mark.png" alt="" width={1000} height={600} draggable={false} />
          </button>
        </div>
      </div>
      {/* The page's h1 and lead stay for readers who cannot see the stage; there is no visible panel. */}
      <div className="mk-sr-only">{children}</div>
      <p className="mk-sr-only" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}
