import { useEffect, useRef } from "react";
import { useReducedMotion } from "@/lib/motion";

type Star = {
  /** Position as a share of the screen, so a rotated phone keeps its sky. */
  x: number;
  y: number;
  size: number;
  tint: number;
  /** The brightness moves from one random value to the next, each in its own random time. */
  from: number;
  to: number;
  since: number;
  lasts: number;
  shimmer: number;
};
type ShootingStar = {
  x: number;
  y: number;
  dx: number;
  dy: number;
  tail: number;
  start: number;
  lasts: number;
};

const TINTS = ["255,255,255", "214,226,255", "183,195,255", "255,236,214"];
const SPRITE = 64;
const AREA_PER_STAR = 4600;
/** Stars change slowly: 20 pictures a second are plenty, and spare the battery. */
const STARS_MS = 50;
const between = (min: number, max: number) => min + Math.random() * (max - min);

/** A soft round glow, with the thin rays that bright stars show. */
function drawSprite(rgb: string, rays: boolean) {
  const sprite = document.createElement("canvas");
  sprite.width = sprite.height = SPRITE;
  const pen = sprite.getContext("2d")!;
  const middle = SPRITE / 2;
  const glow = pen.createRadialGradient(middle, middle, 0, middle, middle, middle);
  glow.addColorStop(0, `rgba(${rgb},1)`);
  glow.addColorStop(0.1, `rgba(${rgb},0.95)`);
  glow.addColorStop(0.22, `rgba(${rgb},0.28)`);
  glow.addColorStop(0.5, `rgba(${rgb},0.07)`);
  glow.addColorStop(1, `rgba(${rgb},0)`);
  pen.fillStyle = glow;
  pen.fillRect(0, 0, SPRITE, SPRITE);
  if (rays) {
    for (const [width, height] of [
      [SPRITE, 1.6],
      [1.6, SPRITE],
    ]) {
      const ray =
        width > height
          ? pen.createLinearGradient(0, 0, SPRITE, 0)
          : pen.createLinearGradient(0, 0, 0, SPRITE);
      ray.addColorStop(0, `rgba(${rgb},0)`);
      ray.addColorStop(0.5, `rgba(${rgb},0.85)`);
      ray.addColorStop(1, `rgba(${rgb},0)`);
      pen.fillStyle = ray;
      pen.fillRect(middle - width / 2, middle - height / 2, width, height);
    }
  }
  return sprite;
}

function createStar(now: number): Star {
  // Mostly tiny stars, with a few large ones.
  const size = 0.55 + Math.random() ** 4 * 1.75;
  const brightness = between(0.15, 0.9);
  return {
    x: Math.random(),
    y: Math.random(),
    size,
    tint: Math.floor(Math.random() * TINTS.length),
    from: brightness,
    to: between(0.1, 1),
    since: now - between(0, 1500),
    lasts: between(1200, 4200),
    shimmer: Math.random() * Math.PI * 2,
  };
}

/** Gives a star its next brightness. About one time in four it goes out, then shines elsewhere. */
function nextBrightness(star: Star, now: number) {
  if (star.to === 0) {
    star.x = Math.random();
    star.y = Math.random();
  }
  star.from = star.to;
  star.to = star.from > 0 && Math.random() < 0.27 ? 0 : between(0.25, 1);
  star.since = now + (star.from === 0 ? between(200, 2600) : 0);
  star.lasts = between(500, 3200);
}

function createShootingStar(width: number, height: number, now: number): ShootingStar {
  const leftwards = Math.random() < 0.5;
  const angle = between(0.24, 0.72);
  const distance = Math.min(1100, Math.hypot(width, height) * between(0.5, 0.85));
  const x = width * (leftwards ? between(0.45, 1.05) : between(-0.05, 0.55));
  return {
    x,
    y: height * between(-0.02, 0.4),
    dx: Math.cos(angle) * distance * (leftwards ? -1 : 1),
    dy: Math.sin(angle) * distance,
    tail: between(0.26, 0.4),
    start: now,
    lasts: between(620, 980),
  };
}

function drawShootingStar(pen: CanvasRenderingContext2D, star: ShootingStar, now: number) {
  const progress = (now - star.start) / star.lasts;
  const strength = Math.sin(Math.min(1, progress) * Math.PI) ** 0.7;
  const head = [star.x + star.dx * progress, star.y + star.dy * progress];
  const end = Math.max(0, progress - star.tail);
  const tail = [star.x + star.dx * end, star.y + star.dy * end];
  const trail = pen.createLinearGradient(head[0], head[1], tail[0], tail[1]);
  trail.addColorStop(0, `rgba(255,255,255,${strength})`);
  trail.addColorStop(0.25, `rgba(183,205,255,${0.55 * strength})`);
  trail.addColorStop(1, "rgba(120,140,255,0)");
  pen.globalAlpha = 1;
  pen.strokeStyle = trail;
  pen.lineWidth = 2;
  pen.lineCap = "round";
  pen.beginPath();
  pen.moveTo(head[0], head[1]);
  pen.lineTo(tail[0], tail[1]);
  pen.stroke();
  return { x: head[0], y: head[1], strength };
}

/**
 * The night sky behind the dark theme: every star brightens, fades and goes out at its own random
 * pace, and now and then a shooting star crosses. It rests while the tab is hidden and stands
 * still for people who asked for less movement.
 */
export function Sky() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const still = useReducedMotion();

  useEffect(() => {
    const surface = canvas.current;
    const pen = surface?.getContext("2d");
    if (!surface || !pen) return;
    const plain = TINTS.map((rgb) => drawSprite(rgb, false));
    const bright = TINTS.map((rgb) => drawSprite(rgb, true));
    const stars: Star[] = [];
    let shooting: ShootingStar | null = null;
    let nextShooting = performance.now() + between(2500, 4500);
    let width = 0;
    let height = 0;
    let frame = 0;
    let timer = 0;

    const paint = (now: number) => {
      pen.clearRect(0, 0, width, height);
      for (const star of stars) {
        if (now > star.since + star.lasts) nextBrightness(star, now);
        const progress = Math.min(1, Math.max(0, (now - star.since) / star.lasts));
        const eased = progress * progress * (3 - 2 * progress);
        const flicker = 1 + 0.14 * Math.sin(now / 95 + star.shimmer) * Math.sin(now / 410);
        const light = Math.min(1, (star.from + (star.to - star.from) * eased) * flicker);
        if (light < 0.02) continue;
        const large = star.size > 1.15;
        // A star looks bigger as it shines, as it does to the eye.
        const box = star.size * (large ? 13 : 7) * (0.7 + 0.45 * light);
        pen.globalAlpha = light;
        pen.drawImage(
          (large ? bright : plain)[star.tint],
          star.x * width - box / 2,
          star.y * height - box / 2,
          box,
          box
        );
      }
      if (shooting) {
        const head = drawShootingStar(pen, shooting, now);
        pen.globalAlpha = head.strength;
        pen.drawImage(bright[0], head.x - 11, head.y - 11, 22, 22);
      }
    };

    const step = () => {
      const now = performance.now();
      if (shooting && now > shooting.start + shooting.lasts) {
        shooting = null;
        nextShooting = now + between(6000, 17000);
      } else if (!shooting && now > nextShooting) shooting = createShootingStar(width, height, now);
      paint(now);
      // A shooting star is fast, so it gets as many pictures as the screen can show.
      if (shooting) frame = requestAnimationFrame(step);
      else timer = window.setTimeout(step, STARS_MS);
    };
    const rest = () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };

    const resize = () => {
      width = surface.clientWidth;
      height = surface.clientHeight;
      // Soft lights gain nothing from the full sharpness of a phone screen.
      const density = Math.min(width < 640 ? 1.5 : 2, window.devicePixelRatio || 1);
      surface.width = Math.round(width * density);
      surface.height = Math.round(height * density);
      pen.setTransform(density, 0, 0, density, 0, 0);
      const wanted = Math.min(320, Math.round((width * height) / AREA_PER_STAR));
      while (stars.length < wanted) stars.push(createStar(performance.now()));
      stars.length = wanted;
      paint(performance.now());
    };

    // The canvas is hidden in the light theme, so nothing is drawn there.
    const update = () => {
      rest();
      const visible = !document.hidden && surface.clientWidth > 0;
      if (visible && !still) {
        // A tab that slept for an hour starts with a calm sky, not with a burst.
        if (nextShooting < performance.now())
          nextShooting = performance.now() + between(2000, 6000);
        step();
      }
    };
    const observer = new ResizeObserver(() => {
      if (surface.clientWidth) resize();
      update();
    });
    observer.observe(surface);
    document.addEventListener("visibilitychange", update);
    return () => {
      rest();
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [still]);

  return (
    <canvas
      ref={canvas}
      data-sky
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[-1] hidden h-lvh w-full dark:block"
    />
  );
}
