/**
 * Canvas renderer. It only reads game state; all rules live in engine.ts.
 * Everything is drawn in the 1600x900 logical space and scaled to the screen.
 */
import { GATES, H, MINIMAP, PHASES, PHASE_MS, RUN_MS, W, phaseIndexAt } from "./config";
import { multiplier, type Fx, type GameState } from "./engine";
import { getPaletteColors, type PaletteMode } from "./palette";

export const COLORS = {
  bg: "#06121f",
  bgHi: "#0c2136",
  line: "rgba(126, 196, 255, 0.07)",
  sky: "#4cc2ff",
  white: "#f2f8ff",
  dim: "rgba(242, 248, 255, 0.55)",
  threat: getPaletteColors("default").threat,
  friendly: getPaletteColors("default").friendly,
  good: "#5dffb0",
  gold: "#ffd166",
} as const;

export const FONT = '"Bahnschrift", "DIN Alternate", "Segoe UI", system-ui, sans-serif';
const MONO = '"Cascadia Mono", "Consolas", ui-monospace, monospace';

const PHASE_NAMES = ["WARM-UP", "PRESSURE", "CHAOS"];
const PHASE_TIPS = ["", "FRIENDLY PINGS ARE SAFE - DON'T CALL THEM", "FASTER PINGS - KEEP GLANCING"];

interface Floater {
  x: number;
  y: number;
  text: string;
  color: string;
  born: number;
  size: number;
}
interface Burst {
  x: number;
  y: number;
  color: string;
  born: number;
  r: number;
}
interface GateFlash {
  color: string;
  born: number;
}

export interface DrawOptions {
  /** Wall-clock ms, for animation only. */
  now: number;
  /** Draw a ghost cursor (attract-mode demo). */
  cursor?: { x: number; y: number };
  /** Remaining countdown, if the run has not started yet. */
  countdownMs?: number;
  /** Hide the HUD numbers (attract mode shows its own overlay). */
  demo?: boolean;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private colors = { threat: COLORS.threat, friendly: COLORS.friendly };
  private scale = 1;
  private floaters: Floater[] = [];
  private bursts: Burst[] = [];
  private gateFlash: (GateFlash | null)[] = GATES.map(() => null);
  private edgeFlash = 0;
  private ghost = { x: W / 2, y: H / 2 };
  private shownScore = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D is not available");
    this.ctx = ctx;
  }

  setPalette(palette: PaletteMode): void {
    this.colors = getPaletteColors(palette);
  }

  /** Match the backing store to the element's on-screen size. */
  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, Math.round(rect.width * dpr));
    const h = Math.round((w * H) / W);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.scale = w / W;
  }

  /** Forget all transient effects (called when a new player starts). */
  reset(): void {
    this.floaters.length = 0;
    this.bursts.length = 0;
    this.gateFlash.fill(null);
    this.edgeFlash = 0;
    this.shownScore = 0;
  }

  /** Turn engine events into visual effects. */
  ingest(fx: Fx[], now: number): void {
    for (const f of fx) {
      const inward = this.inward(f);
      switch (f.type) {
        case "hit":
          this.bursts.push({ x: f.x, y: f.y, color: COLORS.sky, born: now, r: 46 });
          this.floaters.push({ x: f.x, y: f.y - 30, text: `+${f.points}`, color: COLORS.white, born: now, size: 26 });
          break;
        case "miss":
          this.bursts.push({ x: f.x, y: f.y, color: COLORS.dim, born: now, r: 18 });
          if (f.points) this.floaters.push({ x: f.x, y: f.y - 16, text: `${f.points}`, color: COLORS.dim, born: now, size: 20 });
          break;
        case "expire":
          this.bursts.push({ x: f.x, y: f.y, color: "rgba(255,255,255,0.25)", born: now, r: 30 });
          break;
        case "called":
          if (f.gate !== undefined) this.gateFlash[f.gate] = { color: COLORS.good, born: now };
          this.floaters.push({ x: inward.x, y: inward.y, text: `CALLED +${f.points}`, color: COLORS.good, born: now, size: 34 });
          break;
        case "flanked":
          if (f.gate !== undefined) this.gateFlash[f.gate] = { color: this.colors.threat, born: now };
          this.edgeFlash = now;
          this.floaters.push({ x: inward.x, y: inward.y, text: `FLANKED ${f.points || ""}`, color: this.colors.threat, born: now, size: 34 });
          break;
        case "wrong":
          if (f.gate !== undefined) this.gateFlash[f.gate] = { color: COLORS.gold, born: now };
          this.floaters.push({ x: inward.x, y: inward.y, text: `NO THREAT ${f.points || ""}`, color: COLORS.gold, born: now, size: 26 });
          break;
        case "ping":
          break;
      }
    }
    if (this.floaters.length > 40) this.floaters.splice(0, this.floaters.length - 40);
    if (this.bursts.length > 40) this.bursts.splice(0, this.bursts.length - 40);
  }

  /** A point a little inside the arena from a gate, for gate labels. */
  private inward(f: Fx): { x: number; y: number } {
    const dx = W / 2 - f.x;
    const dy = H / 2 - f.y;
    const d = Math.hypot(dx, dy) || 1;
    return { x: f.x + (dx / d) * 170, y: f.y + (dy / d) * 90 };
  }

  draw(s: GameState, opt: DrawOptions): void {
    const c = this.ctx;
    const now = opt.now;
    c.setTransform(this.scale, 0, 0, this.scale, 0, 0);

    this.drawFloor(c);
    this.drawGates(c, s, now);
    this.drawTargets(c, s);
    this.drawEffects(c, now);
    this.drawMinimap(c, s, now);
    if (!opt.demo) this.drawHud(c, s, now);
    if (opt.cursor) this.drawGhost(c, opt.cursor);
    if (opt.countdownMs !== undefined) this.drawCountdown(c, opt.countdownMs);

    const edge = 1 - (now - this.edgeFlash) / 450;
    if (edge > 0) {
      const g = c.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
      g.addColorStop(0, rgba(this.colors.threat, 0));
      g.addColorStop(1, rgba(this.colors.threat, 0.45 * edge));
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
    }
  }

  private drawFloor(c: CanvasRenderingContext2D) {
    const g = c.createRadialGradient(W / 2, H * 0.45, 80, W / 2, H / 2, W * 0.7);
    g.addColorStop(0, COLORS.bgHi);
    g.addColorStop(1, COLORS.bg);
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);

    c.strokeStyle = COLORS.line;
    c.lineWidth = 1;
    c.beginPath();
    for (let x = 80; x < W; x += 80) {
      c.moveTo(x, 0);
      c.lineTo(x, H);
    }
    for (let y = 90; y < H; y += 90) {
      c.moveTo(0, y);
      c.lineTo(W, y);
    }
    c.stroke();

    c.strokeStyle = "rgba(76,194,255,0.22)";
    c.lineWidth = 2;
    c.strokeRect(1, 1, W - 2, H - 2);
  }

  private drawGates(c: CanvasRenderingContext2D, s: GameState, now: number) {
    const assisted = s.pings.find((p) => p.pending && p.assisted);
    GATES.forEach((g, i) => {
      const flash = this.gateFlash[i];
      const k = flash ? 1 - (now - flash.born) / 600 : 0;
      const hint = assisted && assisted.gate === i;
      const pulse = 0.5 + 0.5 * Math.sin(now / 90);

      c.fillStyle = "rgba(76,194,255,0.08)";
      roundRect(c, g.x + 4, g.y + 4, g.w - 8, g.h - 8, 10);
      c.fill();
      if (k > 0 && flash) {
        c.globalAlpha = k * 0.85;
        c.fillStyle = flash.color;
        c.fill();
        c.globalAlpha = 1;
      }
      if (hint) {
        c.globalAlpha = 0.35 + 0.45 * pulse;
        c.fillStyle = this.colors.threat;
        c.fill();
        c.globalAlpha = 1;
      }
      c.lineWidth = hint ? 4 : 2;
      c.strokeStyle = hint ? this.colors.threat : k > 0 && flash ? flash.color : "rgba(76,194,255,0.55)";
      c.stroke();

      c.fillStyle = hint ? COLORS.white : "rgba(242,248,255,0.7)";
      c.font = `700 30px ${FONT}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(g.label, g.x + g.w / 2, g.y + g.h / 2 + 2);

      if (hint) {
        const cx = g.x + g.w / 2;
        const cy = g.y + g.h / 2;
        const side = g.w > g.h ? 0 : Math.sign(W / 2 - cx);
        const ix = cx + side * 60;
        const iy = cy + (side === 0 ? -90 : -14);
        c.textAlign = side === 0 ? "center" : side > 0 ? "left" : "right";
        c.font = `700 30px ${FONT}`;
        c.fillStyle = this.colors.threat;
        c.fillText("CLICK THIS GATE!", ix, iy);
        c.font = `500 20px ${FONT}`;
        c.fillStyle = COLORS.dim;
        c.fillText("next time, only the minimap will tell you", ix, iy + 32);
      }
    });
  }

  private drawTargets(c: CanvasRenderingContext2D, s: GameState) {
    for (const t of s.targets) {
      const age = s.t - t.bornAt;
      const left = Math.max(0, 1 - age / t.life);
      const pop = Math.min(1, age / 90);
      const r = t.r * (0.6 + 0.4 * pop);

      c.beginPath();
      c.arc(t.x, t.y, r, 0, Math.PI * 2);
      c.fillStyle = "rgba(76,194,255,0.16)";
      c.fill();
      c.lineWidth = 3;
      c.strokeStyle = "rgba(242,248,255,0.35)";
      c.stroke();

      // Remaining-life arc.
      c.beginPath();
      c.arc(t.x, t.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
      c.lineWidth = 5;
      c.strokeStyle = left < 0.3 ? COLORS.gold : COLORS.sky;
      c.stroke();

      c.beginPath();
      c.arc(t.x, t.y, r * 0.34, 0, Math.PI * 2);
      c.fillStyle = COLORS.white;
      c.fill();
    }
  }

  private drawEffects(c: CanvasRenderingContext2D, now: number) {
    this.bursts = this.bursts.filter((b) => now - b.born < 320);
    for (const b of this.bursts) {
      const k = (now - b.born) / 320;
      c.beginPath();
      c.arc(b.x, b.y, b.r * (0.4 + k), 0, Math.PI * 2);
      c.globalAlpha = 1 - k;
      c.lineWidth = 4 * (1 - k) + 1;
      c.strokeStyle = b.color;
      c.stroke();
    }
    c.globalAlpha = 1;

    this.floaters = this.floaters.filter((f) => now - f.born < 900);
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (const f of this.floaters) {
      const k = (now - f.born) / 900;
      c.globalAlpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      c.font = `700 ${f.size}px ${FONT}`;
      c.fillStyle = f.color;
      c.fillText(f.text, clamp(f.x, 150, W - 150), clamp(f.y - k * 36, 40, H - 40));
    }
    c.globalAlpha = 1;
  }

  private drawMinimap(c: CanvasRenderingContext2D, s: GameState, now: number) {
    const m = MINIMAP;
    const sx = m.w / W;
    const sy = m.h / H;

    c.fillStyle = "rgba(4,14,24,0.94)";
    roundRect(c, m.x - 8, m.y - 8, m.w + 16, m.h + 16, 12);
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = "rgba(76,194,255,0.7)";
    c.stroke();

    c.strokeStyle = "rgba(76,194,255,0.18)";
    c.lineWidth = 1;
    c.strokeRect(m.x + 0.5, m.y + 0.5, m.w - 1, m.h - 1);
    c.beginPath();
    c.moveTo(m.x + m.w / 2, m.y);
    c.lineTo(m.x + m.w / 2, m.y + m.h);
    c.moveTo(m.x, m.y + m.h / 2);
    c.lineTo(m.x + m.w, m.y + m.h / 2);
    c.stroke();

    // A threat disappears from the map the moment it is called.
    const lit = s.pings.filter((p) => s.t - p.bornAt < p.flashMs && (p.kind === "decoy" || p.pending));
    GATES.forEach((g, i) => {
      const ping = lit.find((p) => p.gate === i);
      c.fillStyle = ping ? (ping.kind === "threat" ? this.colors.threat : this.colors.friendly) : "rgba(76,194,255,0.4)";
      c.fillRect(m.x + g.x * sx, m.y + g.y * sy, Math.max(5, g.w * sx), Math.max(5, g.h * sy));
    });

    // The player's own marker, so the map reads as "you are here".
    c.beginPath();
    c.arc(m.x + m.w / 2, m.y + m.h / 2, 4, 0, Math.PI * 2);
    c.fillStyle = COLORS.white;
    c.fill();

    for (const p of lit) {
      const g = GATES[p.gate];
      const cx = clamp(m.x + (g.x + g.w / 2) * sx, m.x + 16, m.x + m.w - 16);
      const cy = clamp(m.y + (g.y + g.h / 2) * sy, m.y + 16, m.y + m.h - 16);
      const beat = 1 + 0.25 * Math.sin(now / 55);
      if (p.kind === "threat") {
        // Diamond shape as well as colour, for colour-blind players.
        const r = 13 * beat;
        c.beginPath();
        c.moveTo(cx, cy - r);
        c.lineTo(cx + r, cy);
        c.lineTo(cx, cy + r);
        c.lineTo(cx - r, cy);
        c.closePath();
        c.fillStyle = this.colors.threat;
        c.fill();
        c.lineWidth = 2;
        c.strokeStyle = COLORS.white;
        c.stroke();
      } else {
        c.beginPath();
        c.arc(cx, cy, 10 * beat, 0, Math.PI * 2);
        c.lineWidth = 4;
        c.strokeStyle = this.colors.friendly;
        c.stroke();
      }
    }

    c.font = `600 15px ${FONT}`;
    c.fillStyle = "rgba(242,248,255,0.5)";
    c.textAlign = "left";
    c.textBaseline = "top";
    c.fillText("MINIMAP", m.x, m.y + m.h + 14);
  }

  private drawHud(c: CanvasRenderingContext2D, s: GameState, now: number) {
    const left = Math.max(0, RUN_MS - s.t);
    const frac = left / RUN_MS;

    // Time bar along the very top.
    c.fillStyle = "rgba(255,255,255,0.08)";
    c.fillRect(0, 0, W, 8);
    c.fillStyle = left < 10_000 ? COLORS.gold : COLORS.sky;
    c.fillRect(0, 0, W * frac, 8);

    c.textAlign = "center";
    c.textBaseline = "top";
    c.font = `700 64px ${FONT}`;
    c.fillStyle = left < 10_000 ? COLORS.gold : COLORS.white;
    c.fillText(String(Math.ceil(left / 1000)), W / 2, 22);

    const ph = phaseIndexAt(s.t);
    c.font = `600 18px ${FONT}`;
    c.fillStyle = COLORS.dim;
    c.fillText(PHASE_NAMES[ph], W / 2, 92);

    // Phase banner for the first moments of a new phase.
    const into = s.t - ph * PHASE_MS;
    if (ph > 0 && into < 2200 && ph < PHASES.length) {
      const a = into < 300 ? into / 300 : into > 1800 ? (2200 - into) / 400 : 1;
      c.globalAlpha = a;
      c.font = `700 44px ${FONT}`;
      c.fillStyle = COLORS.gold;
      c.fillText(PHASE_NAMES[ph], W / 2, 150);
      c.font = `600 24px ${FONT}`;
      c.fillStyle = COLORS.white;
      c.fillText(PHASE_TIPS[ph], W / 2, 204);
      c.globalAlpha = 1;
    }

    // Score, counted up smoothly so big gains read as big.
    this.shownScore += (s.score - this.shownScore) * 0.25;
    if (Math.abs(s.score - this.shownScore) < 1) this.shownScore = s.score;
    c.textAlign = "right";
    c.font = `700 56px ${MONO}`;
    c.fillStyle = COLORS.white;
    c.fillText(Math.round(this.shownScore).toLocaleString("en-US"), W - 96, 26);
    c.font = `600 18px ${FONT}`;
    c.fillStyle = COLORS.dim;
    c.fillText("SCORE", W - 96, 92);

    if (s.combo >= 2) {
      const mult = multiplier(s.combo);
      c.font = `700 30px ${FONT}`;
      c.fillStyle = mult >= 2 ? COLORS.gold : COLORS.sky;
      c.fillText(`${s.combo} COMBO  x${mult.toFixed(2)}`, W - 96, 120 + Math.sin(now / 120) * 1.5);
    }
  }

  private drawGhost(c: CanvasRenderingContext2D, target: { x: number; y: number }) {
    this.ghost.x += (target.x - this.ghost.x) * 0.22;
    this.ghost.y += (target.y - this.ghost.y) * 0.22;
    const { x, y } = this.ghost;
    c.strokeStyle = COLORS.white;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(x, y, 12, 0, Math.PI * 2);
    c.moveTo(x - 20, y);
    c.lineTo(x - 6, y);
    c.moveTo(x + 6, y);
    c.lineTo(x + 20, y);
    c.moveTo(x, y - 20);
    c.lineTo(x, y - 6);
    c.moveTo(x, y + 6);
    c.lineTo(x, y + 20);
    c.stroke();
  }

  private drawCountdown(c: CanvasRenderingContext2D, ms: number) {
    c.fillStyle = "rgba(6,18,31,0.55)";
    c.fillRect(0, 0, W, H);
    const n = Math.max(1, Math.ceil(ms / 1000));
    const k = 1 - ((ms / 1000) % 1);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `700 ${Math.round(220 - k * 40)}px ${FONT}`;
    c.fillStyle = COLORS.white;
    c.globalAlpha = 1 - k * 0.5;
    c.fillText(String(n), W / 2, H / 2 - 30);
    c.globalAlpha = 1;
    c.font = `700 34px ${FONT}`;
    c.fillStyle = COLORS.sky;
    c.fillText("1  CLICK THE TARGETS", W / 2, H / 2 + 130);
    c.fillStyle = this.colors.threat;
    c.fillText("2  THREAT DIAMOND ON THE MINIMAP = CLICK THAT GATE", W / 2, H / 2 + 180);

    // Point at the minimap so nobody has to hunt for it.
    c.strokeStyle = this.colors.threat;
    c.lineWidth = 4;
    const ax = MINIMAP.x + MINIMAP.w + 30;
    const ay = MINIMAP.y + MINIMAP.h / 2;
    c.beginPath();
    c.moveTo(ax + 120, ay);
    c.lineTo(ax, ay);
    c.moveTo(ax + 22, ay - 16);
    c.lineTo(ax, ay);
    c.lineTo(ax + 22, ay + 16);
    c.stroke();
    c.textAlign = "left";
    c.font = `700 26px ${FONT}`;
    c.fillText("KEEP AN EYE HERE", ax + 136, ay);
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function rgba(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16}, ${(value >> 8) & 0xff}, ${value & 0xff}, ${alpha})`;
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
