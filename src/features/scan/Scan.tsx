import React, { useEffect, useRef, useState } from 'react';
import type { MaterialCategory } from '@/types';
import { Badge, Button, Counter, Enter, Icon, IconButton, LiquidPixel, LoadingSteps, SuccessIcon, screen } from '@/components/ui';
import { CLEAN_POINTS, MATERIAL_CATEGORIES } from '@/constants/ciudadano';
import { useCiudadano } from '@/hooks';
import { fmtNumber } from '@/utils/format';
import { registrarEntrega } from '@/lib/backend';
import { modoJurado, puntoDesdeEnlace } from '@/utils/deepLink';

type Stage = 'point' | 'camera' | 'scanning' | 'declare' | 'validating' | 'done';
type Cam = 'idle' | 'on' | 'denied' | 'unsupported';

/** «Leyendo código…» stays for 1.4 s. */
const READ_MS = 1400;

/** The container «checks» the delivery in these steps. */
const VALIDATION_STEPS = ['Conectando con el contenedor', 'Pesando lo que depositaste', 'Validando tu entrega'];

/** El id del punto limpio que nombra un QR (`…/?punto=<id>`), si existe en la lista. */
const puntoDeQR = (raw?: string): string | null => {
    try {
        const id = new URL(raw ?? '', window.location.href).searchParams.get('punto');
        return id && CLEAN_POINTS.some((p) => p.id === id) ? id : null;
    } catch {
        return null;
    }
};

const corner = (pos: React.CSSProperties): React.CSSProperties => ({
    position: 'absolute',
    width: 40,
    height: 40,
    borderColor: 'var(--ec-accent)',
    borderStyle: 'solid',
    borderWidth: 0,
    ...pos,
});

/** Escanear (mobile only): viewfinder → declare what you drop off → points earned. */
const Scan: React.FC = () => {
    const app = useCiudadano();
    // Demo de la defensa: desde el QR se elige el punto y se declara directo (ver utils/deepLink).
    // «¿Problemas escaneando?» lleva al mismo selector de punto, para no depender de la cámara.
    const [jurado, setJurado] = useState(modoJurado);
    const [pointId, setPointId] = useState<string | null>(puntoDesdeEnlace);
    const [stage, setStage] = useState<Stage>(() => (pointId ? 'declare' : jurado ? 'point' : 'camera'));
    const [torch, setTorch] = useState(false);
    const [qty, setQty] = useState<Record<string, number>>({});
    const [earned, setEarned] = useState(0);

    const video = useRef<HTMLVideoElement>(null);
    const stream = useRef<MediaStream | null>(null);
    const [cam, setCam] = useState<Cam>('idle');
    const [torchOk, setTorchOk] = useState(false);

    // The QR identifies the clean point; the demo uses the first one unless the link or the picker names one.
    const point = CLEAN_POINTS.find((p) => p.id === pointId) ?? CLEAN_POINTS[0];
    const accepted = MATERIAL_CATEGORIES.filter((c) => point.materials.includes(c.id));

    useEffect(() => {
        if (stage !== 'scanning') return;
        const t = setTimeout(() => setStage('declare'), READ_MS);
        return () => clearTimeout(t);
    }, [stage]);

    // Rear camera while the viewfinder is on screen; released as soon as it is not.
    const viewing = stage === 'camera' || stage === 'scanning';
    useEffect(() => {
        if (!viewing) return;
        if (!navigator.mediaDevices?.getUserMedia) {
            setCam('unsupported');
            return;
        }
        let cancelled = false;
        navigator.mediaDevices
            .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
            .then((s) => {
                if (cancelled) return s.getTracks().forEach((t) => t.stop());
                stream.current = s;
                const caps = s.getVideoTracks()[0]?.getCapabilities?.() as { torch?: boolean } | undefined;
                setTorchOk(!!caps?.torch);
                setCam('on');
            })
            .catch(() => !cancelled && setCam('denied'));
        return () => {
            cancelled = true;
            stream.current?.getTracks().forEach((t) => t.stop());
            stream.current = null;
            setCam('idle');
            setTorch(false);
            setTorchOk(false);
        };
    }, [viewing]);

    // Attach the stream once the <video> exists.
    useEffect(() => {
        if (cam === 'on' && video.current && stream.current) {
            video.current.srcObject = stream.current;
            video.current.play().catch(() => {});
        }
    }, [cam, stage]);

    // A real QR in front of the camera counts as a scan (where the browser can detect barcodes).
    useEffect(() => {
        const Detector = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<unknown[]> } }).BarcodeDetector;
        if (cam !== 'on' || stage !== 'camera' || !Detector) return;
        const det = new Detector({ formats: ['qr_code'] });
        const t = setInterval(() => {
            const v = video.current;
            if (!v || v.readyState < 2) return;
            det.detect(v)
                .then((r) => {
                    if (!r.length) return;
                    // Si el QR trae `?punto=<id>` (el de la presentación), se usa ese punto.
                    const id = puntoDeQR((r[0] as { rawValue?: string }).rawValue);
                    if (id) setPointId(id);
                    setStage('scanning');
                })
                .catch(() => {});
        }, 500);
        return () => clearInterval(t);
    }, [cam, stage]);

    const toggleTorch = () => {
        const next = !torch;
        stream.current
            ?.getVideoTracks()[0]
            ?.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] })
            .then(() => setTorch(next))
            .catch(() => {});
    };

    const total = accepted.reduce((s, c) => s + (qty[c.id] || 0) * c.pointsPerUnit, 0);
    const count = Object.values(qty).reduce((a, b) => a + b, 0);
    const [top] = accepted
        .filter((c) => qty[c.id])
        .sort((a, b) => qty[b.id] * b.pointsPerUnit - qty[a.id] * a.pointsPerUnit) as (MaterialCategory | undefined)[];

    const scan = () => setStage('scanning');

    const confirm = () => {
        // Con backend, la entrega queda registrada (declarado + entregado en el punto) mientras corre la validación.
        void registrarEntrega(point.id, qty);
        setStage('validating');
    };

    const finish = () => {
        const detail = accepted
            .filter((c) => qty[c.id])
            .map((c) => `${qty[c.id]} ${c.label.toLowerCase()}`)
            .join(', ');
        app.addPoints(total, point.name, detail);
        setEarned(total);
        setStage('done');
    };

    const reset = () => {
        setQty({});
        setStage(jurado ? 'point' : 'camera');
    };

    const pick = (id: string) => {
        setPointId(id);
        setQty({});
        setStage('declare');
    };

    let body: React.ReactNode;

    if (stage === 'point') {
        body = (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                {!modoJurado() && (
                    <div style={{ display: 'flex', alignItems: 'center', minHeight: 44 }}>
                        <IconButton
                            icon="arrow_back"
                            variant="ghost"
                            ariaLabel="Volver a la cámara"
                            onClick={() => {
                                setJurado(false);
                                setStage('camera');
                            }}
                        />
                    </div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <h1 style={screen.h1}>¿En qué punto estás?</h1>
                    <p style={screen.p}>Elige el punto donde dejas tus aparatos. Cada punto recibe solo algunas categorías.</p>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {CLEAN_POINTS.map((p) => (
                        <button
                            key={p.id}
                            type="button"
                            onClick={() => pick(p.id)}
                            style={{
                                ...screen.card,
                                flexDirection: 'row',
                                alignItems: 'center',
                                padding: 14,
                                width: '100%',
                                textAlign: 'left',
                                color: 'inherit',
                                font: 'inherit',
                                cursor: 'pointer',
                            }}
                        >
                            <div style={{ ...screen.ico('var(--brand-fg)'), background: 'color-mix(in oklch, var(--brand-fg) 12%, transparent)' }}>
                                <Icon name="location_on" />
                            </div>
                            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                                <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.3 }}>{p.name}</div>
                                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{p.address}</div>
                                <div style={{ display: 'flex', gap: 6, color: 'var(--brand-fg)' }} aria-label={`Recibe ${p.materials.length} categorías`}>
                                    {MATERIAL_CATEGORIES.filter((c) => p.materials.includes(c.id)).map((c) => (
                                        <Icon key={c.id} name={c.iconName} size={18} />
                                    ))}
                                </div>
                            </div>
                            <Icon name="chevron_right" style={{ color: 'var(--text-muted)' }} />
                        </button>
                    ))}
                </div>
            </div>
        );
    }

    if (stage === 'camera' || stage === 'scanning') {
        body = (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20, alignItems: 'center', textAlign: 'center' }}>
                <h1 style={screen.h1}>Escanear</h1>
                <div
                    style={{
                        width: '100%',
                        maxWidth: 360,
                        aspectRatio: '1',
                        borderRadius: 24,
                        background: '#000',
                        position: 'relative',
                        overflow: 'hidden',
                    }}
                >
                    <video
                        ref={video}
                        muted
                        playsInline
                        autoPlay
                        aria-hidden="true"
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: cam === 'on' ? 1 : 0, transition: 'opacity var(--dur-base)' }}
                    />
                    <div style={corner({ top: '18%', left: '18%', borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 12 })} />
                    <div style={corner({ top: '18%', right: '18%', borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 12 })} />
                    <div style={corner({ bottom: '18%', left: '18%', borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 12 })} />
                    <div style={corner({ bottom: '18%', right: '18%', borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 12 })} />
                    <div style={{ position: 'absolute', left: '18%', right: '18%', top: '18%', bottom: '18%' }}>
                        <div
                            className="ec-keep-motion"
                            style={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                height: 2,
                                background: 'var(--ec-accent)',
                                boxShadow: '0 0 12px var(--ec-accent)',
                                animation: 'ec-scan 2s var(--ease-standard) infinite',
                            }}
                        />
                    </div>
                    {stage === 'scanning' && (
                        <Enter
                            role="status"
                            style={{
                                position: 'absolute',
                                inset: 0,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                background: 'var(--scrim-scanner)',
                                color: '#E2E2E2',
                                flexDirection: 'column',
                                gap: 8,
                            }}
                        >
                            {/* Points gathering into groups: the code is being read and sorted. */}
                            <LiquidPixel state="clasificando" cell={14} energy={0.3} fade="edges" />
                            <Icon name="qr_code_2" size={48} style={{ color: 'var(--ec-accent)', position: 'relative' }} />
                            <span style={{ fontSize: 14, fontWeight: 700, position: 'relative' }}>Leyendo código…</span>
                        </Enter>
                    )}
                    {torchOk && (
                        <div style={{ position: 'absolute', top: 12, right: 12 }}>
                            <IconButton
                                icon={torch ? 'flashlight_off' : 'flashlight_on'}
                                ariaLabel={torch ? 'Apagar linterna' : 'Prender linterna'}
                                aria-pressed={torch}
                                onClick={toggleTorch}
                                style={{ background: 'rgba(255,255,255,.12)', color: '#fff' }}
                            />
                        </div>
                    )}
                </div>
                <p style={{ ...screen.p, maxWidth: 300 }}>
                    {cam === 'denied'
                        ? 'No pudimos usar la cámara. Permite el acceso en tu navegador o simula el escaneo.'
                        : cam === 'unsupported'
                          ? 'Este navegador no permite usar la cámara. Puedes simular el escaneo.'
                          : 'Apunta al código QR del punto limpio para declarar lo que entregas.'}
                </p>
                <Button size="lg" fullWidth icon="qr_code_scanner" iconPosition="left" disabled={stage === 'scanning'} onClick={scan}>
                    Simular escaneo
                </Button>
                <Button
                    variant="ghost"
                    fullWidth
                    icon="location_on"
                    iconPosition="left"
                    disabled={stage === 'scanning'}
                    onClick={() => {
                        setJurado(true);
                        setStage('point');
                    }}
                >
                    ¿Problemas escaneando? Elige el punto
                </Button>
            </div>
        );
    }

    if (stage === 'declare') {
        body = (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
                    <IconButton icon="arrow_back" variant="ghost" ariaLabel={jurado ? 'Elegir otro punto' : 'Volver a la cámara'} onClick={reset} />
                    <Badge variant="success" dot>
                        {point.name}
                    </Badge>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <h1 style={screen.h1}>¿Qué vas a depositar?</h1>
                    <p style={screen.p}>Cuenta cada aparato. Este punto recibe lo que ves abajo.</p>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {accepted.map((c) => (
                        <div
                            key={c.id}
                            style={{
                                ...screen.card,
                                flexDirection: 'row',
                                alignItems: 'center',
                                padding: 14,
                                borderColor: qty[c.id] ? 'var(--brand-fg)' : 'var(--border-card)',
                                transition: 'border-color var(--dur-base)',
                            }}
                        >
                            <div style={{ ...screen.ico('var(--brand-fg)'), background: 'color-mix(in oklch, var(--brand-fg) 12%, transparent)' }}>
                                <Icon name={c.iconName} />
                            </div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 16, fontWeight: 700 }}>{c.label}</div>
                                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{c.pointsPerUnit} puntos c/u</div>
                            </div>
                            <Counter value={qty[c.id] || 0} label={c.label} onChange={(v) => setQty({ ...qty, [c.id]: v })} />
                        </div>
                    ))}
                </div>
                <div style={{ ...screen.card, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 14, fontWeight: 700 }}>{count === 1 ? '1 aparato' : `${count} aparatos`}</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 18, fontWeight: 800 }}>
                        <Icon name="bolt" filled size={20} style={{ color: 'var(--ec-points)' }} />
                        {fmtNumber(total)} puntos
                    </span>
                </div>
                <Button size="lg" fullWidth disabled={!count} onClick={confirm}>
                    Confirmar entrega
                </Button>
            </div>
        );
    }

    if (stage === 'validating') {
        body = (
            <LoadingSteps
                glyph={top?.iconName ?? 'smartphone'}
                title="Validando tu entrega"
                text="El contenedor está verificando que dejaste lo que declaraste. Solo toma unos segundos."
                steps={VALIDATION_STEPS}
                stepMs={1400}
                onDone={finish}
            />
        );
    }

    if (stage === 'done') {
        body = (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20, alignItems: 'center', textAlign: 'center', paddingTop: 12 }}>
                <SuccessIcon icon="bolt" color="var(--ec-points)" />
                <Enter delay={0.12} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-muted)' }}>¡Gracias por reciclar!</div>
                    {/* The «+» sits outside the flow so the number stays centred. */}
                    <div style={{ position: 'relative', fontSize: 56, fontWeight: 800, lineHeight: 1, fontVariantNumeric: 'tabular-nums', textAlign: 'center' }}>
                        <span aria-hidden="true" style={{ position: 'absolute', right: '100%', top: '50%', transform: 'translateY(-52%)', fontSize: 36, paddingRight: 2 }}>
                            +
                        </span>
                        {fmtNumber(earned)}
                    </div>
                    <div style={{ fontSize: 16, fontWeight: 700 }}>puntos</div>
                </Enter>
                {!app.signedIn && (
                    <p style={{ ...screen.p, fontSize: 12 }}>Quedan guardados 30 días en este navegador. Crea tu cuenta para no perderlos.</p>
                )}
                {top && (
                    <Enter delay={0.24} style={{ ...screen.card, textAlign: 'left', width: '100%' }}>
                        <div style={{ ...screen.label, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--brand-fg)' }}>
                            <Icon name="lightbulb" size={18} />
                            ¿Sabías que…?
                        </div>
                        <p style={{ fontSize: 14, lineHeight: 1.5, margin: 0 }}>{top.fact}</p>
                    </Enter>
                )}
                <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {!app.signedIn && (
                        <Button size="lg" fullWidth icon="smartphone" iconPosition="left" onClick={() => app.openRegister('signup')}>
                            Crear cuenta
                        </Button>
                    )}
                    <Button
                        variant={app.signedIn ? 'primary' : 'neutral'}
                        size="lg"
                        fullWidth
                        onClick={() => {
                            reset();
                            app.go('ehub');
                        }}
                    >
                        Ver mis beneficios
                    </Button>
                    <Button variant="ghost" fullWidth onClick={reset}>
                        {jurado ? 'Entregar otra vez' : 'Escanear otra vez'}
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className="no-scrollbar" style={screen.wrap}>
            <Enter key={stage === 'scanning' ? 'camera' : stage}>{body}</Enter>
        </div>
    );
};

export default Scan;
