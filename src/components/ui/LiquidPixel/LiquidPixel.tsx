import React, { useEffect, useRef } from 'react';
import { LiquidPixelEngine, LP_GLYPHS, type LPFade, type LPState } from './engine';

export interface LiquidPixelProps {
    state?: LPState;
    /** Cell pitch in px (ignored for glyphs, which fit the box). */
    cell?: number;
    energy?: number;
    dim?: number;
    fade?: LPFade;
    /** Glyph mode: Material Symbols name of the device (smartphone, battery_full, laptop_mac, electrical_services). */
    glyph?: string;
    /** Glyph mode: 0..1, how much of the device has filled with light. */
    fill?: number;
    style?: React.CSSProperties;
    className?: string;
}

/** Brand «Liquid Pixel» grid on a canvas. Decorative: fills its positioned parent unless styled otherwise. */
export const LiquidPixel: React.FC<LiquidPixelProps> = ({ state = 'reposo', cell = 16, energy = 0.5, dim = 1, fade = 'none', glyph, fill = 0, style, className }) => {
    const ref = useRef<HTMLCanvasElement>(null);
    const eng = useRef<LiquidPixelEngine | null>(null);
    const shape = glyph ? LP_GLYPHS[glyph] ?? LP_GLYPHS.smartphone : undefined;

    useEffect(() => {
        if (!ref.current) return;
        eng.current = new LiquidPixelEngine(ref.current, { state: shape ? 'glifo' : state, cell, energy, dim, fade, glyph: shape, fill });
        return () => eng.current?.destroy();
        // The engine is rebuilt only when the shape of the grid changes; the rest updates in place below.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state, cell, glyph]);

    useEffect(() => {
        if (eng.current) Object.assign(eng.current.o, { energy, dim, fade, fill });
    }, [energy, dim, fade, fill]);

    return <canvas ref={ref} aria-hidden="true" className={className} style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'block', pointerEvents: 'none', ...style }} />;
};
