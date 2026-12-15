/**
 * Liquid Pixel: the brand's living grid. Every cell is drawn; an «energy wave» runs diagonally across the grid and a
 * field (blobs, clusters, a travelling chain or a liquid-filled glyph) lights cells up. Cells never pop: their level
 * eases toward the target (k = 1 - e^(-dt/0.35)). Same maths as the Liquid Pixel standard v7 in «03 · Marca».
 */

export type LPState = 'reposo' | 'clasificando' | 'trazando' | 'glifo';
export type LPFade = 'none' | 'center' | 'top' | 'bottom' | 'edges';

export interface LPOptions {
    state: LPState;
    /** Cell pitch in CSS px. */
    cell: number;
    /** Strength of the background wave, 0..1. */
    energy: number;
    /** Overall brightness, 0..1. */
    dim: number;
    fade: LPFade;
    /** Glyph mode: rows of 'o' (outline), 'i' (interior), '.' (empty). */
    glyph?: string[];
    /** Glyph mode: how full the interior is, 0..1. */
    fill?: number;
}

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const DARK = ['#004D40', '#0c8b6f', '#19B99A', '#1DE9B6'].map(hex);
const LIGHT = ['#BDEBDF', '#7FD9C2', '#19B99A', '#0c8b6f'].map(hex);
const MINT = hex('#19B99A');
const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
};

/** Shared clock, so the boot loader's grid and the splash's grid are the same moment of the same animation. */
const w = window as unknown as { __ecLP0?: number };
const T0 = w.__ecLP0 ?? (w.__ecLP0 = performance.now());

/** First non-transparent background up the tree: the colour the darkest cells blend into. */
function backdrop(el: Element | null): RGB {
    for (let n = el; n; n = n.parentElement) {
        const m = getComputedStyle(n).backgroundColor.match(/[\d.]+/g);
        if (m && (m.length < 4 || +m[3] > 0.5)) return [+m[0], +m[1], +m[2]];
    }
    return document.documentElement.classList.contains('dark') ? [18, 18, 18] : [255, 255, 255];
}

// Deterministic pseudo-random, so a reload looks the same.
const rnd = (i: number) => {
    const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
};

export class LiquidPixelEngine {
    private ctx: CanvasRenderingContext2D;
    private cols = 0;
    private rows = 0;
    private lv = new Float32Array(0);
    private pal: RGB[] = [];
    private raf = 0;
    private last = 0;
    private palAt = -1e9;
    private fillNow = 0;
    private visible = true;
    private io?: IntersectionObserver;
    private ro?: ResizeObserver;
    readonly reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    constructor(private canvas: HTMLCanvasElement, public o: LPOptions) {
        this.ctx = canvas.getContext('2d')!;
        this.resize();
        if ('ResizeObserver' in window) {
            this.ro = new ResizeObserver(() => this.resize());
            this.ro.observe(canvas);
        }
        if ('IntersectionObserver' in window) {
            this.io = new IntersectionObserver(([e]) => (this.visible = e.isIntersecting));
            this.io.observe(canvas);
        }
        this.last = performance.now();
        this.raf = requestAnimationFrame(this.tick);
    }

    destroy() {
        cancelAnimationFrame(this.raf);
        this.ro?.disconnect();
        this.io?.disconnect();
    }

    private resize() {
        const r = this.canvas.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        this.canvas.width = Math.max(1, Math.round(r.width * dpr));
        this.canvas.height = Math.max(1, Math.round(r.height * dpr));
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const g = this.o.glyph;
        if (this.o.state === 'glifo' && g) {
            // Glyph centred with a ring of 3 free cells around it.
            const gw = g[0].length + 6, gh = g.length + 6;
            this.o.cell = Math.min(r.width / gw, r.height / gh);
        }
        this.cols = Math.ceil(r.width / this.o.cell);
        this.rows = Math.ceil(r.height / this.o.cell);
        this.lv = new Float32Array(this.cols * this.rows);
        this.palAt = -1e9;
    }

    private palette(now: number) {
        if (now - this.palAt < 800) return;
        this.palAt = now;
        const bg = backdrop(this.canvas.parentElement);
        const dark = (bg[0] + bg[1] + bg[2]) / 3 < 128;
        const ramp = dark ? DARK : LIGHT;
        this.pal = [bg, mix(bg, MINT, dark ? 0.1 : 0.09), ...ramp];
    }

    private col(v: number) {
        const p = this.pal, x = clamp(v) * (p.length - 1), i = Math.min(p.length - 2, Math.floor(x));
        const c = mix(p[i], p[i + 1], x - i);
        return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
    }

    private fadeAt(u: number, v: number) {
        switch (this.o.fade) {
            case 'center': {
                const d = Math.hypot((u - 0.5) * 1.1, (v - 0.5) * 0.8);
                return smooth(0.1, 0.42, d);
            }
            case 'top':
                return 1 - smooth(0.15, 1, v);
            case 'bottom':
                return smooth(0, 0.85, v);
            case 'edges':
                return smooth(0, 0.3, Math.min(u, 1 - u, v, 1 - v));
            default:
                return 1;
        }
    }

    /** Target level of cell (q, r) at time t: what the current state wants lit. */
    private field(q: number, r: number, t: number): number {
        const C = this.cols, R = this.rows;
        const u = q / C, v = r / R, asp = C / Math.max(1, R);
        let l = 0;
        if (this.o.state === 'reposo') {
            // 3 big slow blobs and 5 small quick ones.
            for (let i = 0; i < 8; i++) {
                const big = i < 3, sp = big ? 0.05 : 0.11;
                const bx = 0.5 + 0.42 * Math.sin(t * sp * (1 + rnd(i) * 0.6) + i * 2.1);
                const by = 0.5 + 0.42 * Math.cos(t * sp * (0.8 + rnd(i + 9) * 0.6) + i * 1.3);
                const rad = big ? 0.22 : 0.09;
                const d2 = ((u - bx) * asp) ** 2 + (v - by) ** 2;
                l = Math.max(l, (big ? 0.62 : 0.8) * Math.exp(-d2 / (rad * rad)));
            }
            // An event drop every 5 s: a ring opening from a pseudo-random spot.
            const n = Math.floor(t / 5), ph = t / 5 - n;
            const dx = 0.2 + 0.6 * rnd(n * 3), dy = 0.2 + 0.6 * rnd(n * 3 + 1);
            const dd = Math.hypot((u - dx) * asp, v - dy);
            l = Math.max(l, (1 - ph) * Math.exp(-(((dd - ph * 0.5) / 0.04) ** 2)) * 0.9);
        } else if (this.o.state === 'clasificando') {
            // 15 loose points gather into 3 groups (one per «material»), let go, and start again every 5 s.
            const cyc = (t % 5) / 5, g = smooth(0.05, 0.55, cyc) * (1 - smooth(0.82, 1, cyc));
            const k = Math.floor(t / 5);
            for (let i = 0; i < 15; i++) {
                const c = i % 3;
                const cx = 0.25 + c * 0.25, cy = 0.5 + 0.12 * Math.sin(c * 2 + t * 0.4);
                const sx = rnd(i + k * 31), sy = rnd(i + k * 31 + 7);
                const px = sx + (cx + 0.05 * Math.cos(i) - sx) * g, py = sy + (cy + 0.05 * Math.sin(i * 1.7) - sy) * g;
                const d2 = ((u - px) * asp) ** 2 + (v - py) ** 2;
                l = Math.max(l, (0.55 + 0.4 * g) * Math.exp(-d2 / 0.0035));
            }
        } else if (this.o.state === 'trazando') {
            // A chain of 8 links travelling left to right along a gentle curve.
            const head = ((t * 0.16) % 1.4) - 0.2;
            for (let i = 0; i < 8; i++) {
                const x = head - i * 0.06, y = 0.5 + 0.18 * Math.sin(x * 6.3);
                const d2 = ((u - x) * asp) ** 2 + (v - y) ** 2;
                l = Math.max(l, (1 - i * 0.08) * Math.exp(-d2 / 0.004));
            }
        }
        return l;
    }

    private glyphLevel(q: number, r: number, t: number): number | null {
        const g = this.o.glyph!;
        const gx = q - Math.floor((this.cols - g[0].length) / 2), gy = r - Math.floor((this.rows - g.length) / 2);
        const ch = g[gy]?.[gx];
        if (!ch || ch === '.') return null;
        if (ch === 'o') return 0.62 + 0.06 * Math.sin(t * 2 + gx * 0.5);
        // Interior: liquid rising from the bottom, with a small wave on its surface.
        let top = -1, bot = -1;
        for (let y = 0; y < g.length; y++) if (g[y][gx] === 'i') (top < 0 && (top = y), (bot = y));
        const h = bot - top + 1, level = this.fillNow * (h + 0.6);
        const fromBottom = bot - gy + 0.5 + 0.35 * Math.sin(t * 3.2 + gx * 0.9);
        return fromBottom < level ? 0.86 + 0.14 * Math.sin(t * 1.5 - gy * 0.7) * (this.fillNow < 1 ? 1 : 0.4) : 0.2;
    }

    private tick = (now: number) => {
        this.raf = requestAnimationFrame(this.tick);
        if (!this.visible || document.hidden) return (this.last = now), undefined;
        const dt = Math.min(0.1, (now - this.last) / 1000);
        this.last = now;
        this.draw(now, dt);
    };

    draw(now: number, dt: number) {
        this.palette(now);
        const t = this.reduce ? 6 : (now - T0) / 1000;
        const k = this.reduce ? 1 : 1 - Math.exp(-dt / 0.35);
        const { cell: cs, energy: EW, dim } = this.o;
        if (this.o.state === 'glifo') this.fillNow += ((this.o.fill ?? 0) - this.fillNow) * (this.reduce ? 1 : 1 - Math.exp(-dt / 0.6));
        const ctx = this.ctx, C = this.cols, R = this.rows;
        ctx.clearRect(0, 0, C * cs, R * cs);
        for (let r = 0; r < R; r++)
            for (let q = 0; q < C; q++) {
                const i = r * C + q;
                const gl = this.o.state === 'glifo' ? this.glyphLevel(q, r, t) : null;
                const target = gl ?? (this.o.state === 'glifo' ? 0 : this.field(q, r, t));
                this.lv[i] += (target - this.lv[i]) * k;
                const f = gl !== null ? 1 : this.fadeAt((q + 0.5) / C, (r + 0.5) / R);
                const e = EW * (0.5 + 0.5 * Math.sin(q * 0.42 + r * 0.27 - t * 1.1 + Math.sin(t * 0.23 + r * 0.15) * 1.6));
                const l = this.lv[i] * f * dim;
                const v = Math.max(l, e * 0.55 * f);
                const s = cs * 0.9 * Math.min(1, 0.4 + 0.22 * e + 0.38 * Math.min(1, l * 1.25));
                const x = q * cs + (cs - s) / 2, y = r * cs + (cs - s) / 2, rad = s * 0.22;
                ctx.fillStyle = this.col(v);
                ctx.beginPath();
                ctx.moveTo(x + rad, y);
                ctx.arcTo(x + s, y, x + s, y + s, rad);
                ctx.arcTo(x + s, y + s, x, y + s, rad);
                ctx.arcTo(x, y + s, x, y, rad);
                ctx.arcTo(x, y, x + s, y, rad);
                ctx.fill();
            }
    }
}

/** Device glyphs for the validation screen (one per declared category), drawn on the grid. */
export const LP_GLYPHS: Record<string, string[]> = {
    smartphone: ['.ooooooo.', 'oiiiiiiio', 'oiiiiiiio', 'oiiiiiiio', 'oiiiiiiio', 'oiiiiiiio', 'oiiiiiiio', 'oiiiiiiio', 'oiiiiiiio', 'oiiiiiiio', 'oiiiiiiio', 'ooooooooo', 'oooo.oooo', '.ooooooo.'],
    battery_full: ['...ooo...', '.ooooooo.', '.oiiiiio.', '.oiiiiio.', '.oiiiiio.', '.oiiiiio.', '.oiiiiio.', '.oiiiiio.', '.oiiiiio.', '.oiiiiio.', '.oiiiiio.', '.oiiiiio.', '.ooooooo.'],
    laptop_mac: ['.ooooooooooooo.', '.oiiiiiiiiiiio.', '.oiiiiiiiiiiio.', '.oiiiiiiiiiiio.', '.oiiiiiiiiiiio.', '.oiiiiiiiiiiio.', '.oiiiiiiiiiiio.', '.oiiiiiiiiiiio.', '.ooooooooooooo.', 'ooooooooooooooo', '.ooooooooooooo.'],
    local_shipping: ['oooooooooo.....', 'oiiiiiiiio.....', 'oiiiiiiiioooo..', 'oiiiiiiiio...o.', 'oiiiiiiiio...oo', 'oiiiiiiiio....o', 'ooooooooooooooo', '.ooo......ooo..', '.ooo......ooo..'],
    electrical_services: ['..o...o..', '..o...o..', '..o...o..', 'ooooooooo', 'oiiiiiiio', 'oiiiiiiio', 'oiiiiiiio', '.oiiiiio.', '..oiiio..', '...oio...', '....o....', '....o....', '....o....'],
};
