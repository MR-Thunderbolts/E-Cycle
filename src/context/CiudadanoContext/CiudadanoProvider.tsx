import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Address, HistoryEntry, Profile, TabType } from '@/types';
import type { ToastVariant } from '@/components/ui/Toast';
import { DEMO_ACCOUNT, GUEST_POINTS_TTL_MS } from '@/constants/ciudadano';
import { LOGO_SPLASH_MS } from '@/components/ui/Brand/AnimatedLogo';
import { storage } from '@/utils/storage';
import { CiudadanoContext, ConfirmRequest, RegisterMode, ToastState } from './CiudadanoContext';
import { puntoDesdeEnlace } from '@/utils/deepLink';

const KEY_THEME = 'theme';
const KEY_GUEST = 'ec-guest-points';

// The map skeleton stays ~1.9 s after the splash (the animated logo sets how long that is, plus up to 1.2 s waiting
// for the loading spiral to finish a turn); the welcome card 0.4 s later.
const LOADING_MS = LOGO_SPLASH_MS + 1200 + 1900;
const WELCOME_MS = LOADING_MS + 400;
const TOAST_MS = 3200;

interface GuestPoints {
    points: number;
    expiresAt: number;
}

const readGuestPoints = (): number => {
    const stored = storage.get<GuestPoints | null>(KEY_GUEST, null);
    if (!stored || stored.expiresAt < Date.now()) return 0;
    return stored.points;
};

const today = () => 'Hoy';

export const CiudadanoProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [tab, setTab] = useState<TabType>(() => (puntoDesdeEnlace() ? 'escaner' : 'explorar'));
    const [dark, setDarkState] = useState(() => storage.getRaw(KEY_THEME) !== 'light');

    const [loading, setLoading] = useState(true);
    const [showWelcome, setShowWelcome] = useState(false);

    const [signedIn, setSignedIn] = useState(false);
    const [profile, setProfile] = useState<Profile>({ name: '', phone: '' });
    const [guestPoints, setGuestPoints] = useState(readGuestPoints);
    const [accountPoints, setAccountPoints] = useState(0);
    const [history, setHistory] = useState<HistoryEntry[]>([]);

    const [saved, setSaved] = useState<string[]>([]);
    const [addresses, setAddresses] = useState<Address[]>([]);
    const [sms, setSmsState] = useState(true);
    const [located, setLocated] = useState(false);

    const [account, setAccount] = useState(false);
    const [register, setRegister] = useState<RegisterMode | false>(false);
    const [nudge, setNudge] = useState<number | null>(null);
    const [benefitsMap, setBenefitsMap] = useState(false);
    const nudgeSeen = useRef(false);
    const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

    const [toast, setToast] = useState<ToastState>({ open: false, message: '', variant: 'success' });
    const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    // Theme: dark by default, persisted.
    // After the first paint, a switch cross-fades colours (.ec-theme-fade) instead of snapping.
    const themeReady = useRef(false);
    useEffect(() => {
        const root = document.documentElement;
        let t: ReturnType<typeof setTimeout> | undefined;
        if (themeReady.current) {
            root.classList.add('ec-theme-fade');
            t = setTimeout(() => root.classList.remove('ec-theme-fade'), 650);
        }
        themeReady.current = true;
        root.classList.toggle('dark', dark);
        storage.setRaw(KEY_THEME, dark ? 'dark' : 'light');
        return () => clearTimeout(t);
    }, [dark]);

    // Skeleton until 1.9 s after the splash; welcome card 0.4 s later, on every load. The handoff shows it only on
    // the first visit; this high-fidelity prototype shows it always so demos and tests see it.
    useEffect(() => {
        const a = setTimeout(() => setLoading(false), LOADING_MS);
        // Quien llega desde el QR de un punto va directo a declarar, sin la tarjeta de bienvenida.
        const b = puntoDesdeEnlace() ? undefined : setTimeout(() => setShowWelcome(true), WELCOME_MS);
        return () => {
            clearTimeout(a);
            clearTimeout(b);
        };
    }, []);

    // Guest points stay 30 days in this browser.
    useEffect(() => {
        if (guestPoints > 0) storage.set(KEY_GUEST, { points: guestPoints, expiresAt: Date.now() + GUEST_POINTS_TTL_MS });
        else storage.remove(KEY_GUEST);
    }, [guestPoints]);

    useEffect(() => () => clearTimeout(toastTimer.current), []);

    const say = useCallback((message: string, variant: ToastVariant = 'success', ms = TOAST_MS) => {
        setToast({ open: true, message, variant });
        clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast((t) => ({ ...t, open: false })), ms);
    }, []);

    const go = useCallback((next: TabType) => {
        setTab(next);
    }, []);

    const showBenefitsMap = useCallback(() => {
        setBenefitsMap(true);
        setTab('explorar');
    }, []);
    const clearBenefitsMap = useCallback(() => setBenefitsMap(false), []);

    const setDark = (value: boolean) => {
        setDarkState(value);
    };

    const closeWelcome = () => setShowWelcome(false);

    const openRegister = (mode: RegisterMode) => {
        setAccount(false);
        setNudge(null);
        setRegister(mode);
    };

    /** `name` is set on sign-up and null on log-in. Browser points move into the account. */
    const signIn = (name: string | null, phone: string) => {
        const isNew = name !== null;
        const base = isNew ? 0 : DEMO_ACCOUNT.points;
        setProfile({ name: isNew ? name.trim() : DEMO_ACCOUNT.name, phone: phone || DEMO_ACCOUNT.phone });
        setAccountPoints(base + guestPoints);
        if (!isNew) {
            setHistory((h) => [...h, ...DEMO_ACCOUNT.history]);
            setAddresses((a) => (a.length ? a : DEMO_ACCOUNT.addresses));
        }
        setSignedIn(true);
        setRegister(false);
        if (isNew) say(guestPoints ? `Cuenta creada. Sumamos tus ${guestPoints} puntos.` : 'Cuenta creada.');
        else say('Hola de nuevo.');
        setGuestPoints(0);
    };

    const signOut = () => {
        setSignedIn(false);
        setAccount(false);
        setAccountPoints(0);
        setHistory([]);
        setAddresses([]);
        setSaved([]);
        say('Cerraste sesión.', 'info');
    };

    const addPoints = (points: number, pointName: string, detail: string) => {
        (signedIn ? setAccountPoints : setGuestPoints)((p) => p + points);
        setHistory((h) => [
            { id: `n${Date.now()}`, title: `Entrega en ${pointName}`, sub: `${detail} · ${today()}`, points, icon: 'recycling' },
            ...h,
        ]);
    };

    const spend = (points: number, title: string) => {
        setAccountPoints((p) => p - points);
        setHistory((h) => [{ id: `s${Date.now()}`, title: `Canje: ${title}`, sub: today(), points: -points, icon: 'redeem' }, ...h]);
    };

    const toggleSaved = (id: string) => {
        const on = saved.includes(id);
        setSaved(on ? saved.filter((x) => x !== id) : [...saved, id]);
        say(on ? 'Quitaste el punto de tus guardados.' : 'Punto guardado.', on ? 'info' : 'success');
    };

    const removeSaved = (id: string) => {
        setSaved((x) => x.filter((y) => y !== id));
        say('Quitaste el punto de tus guardados.', 'info');
    };

    const addAddress = (address: Omit<Address, 'id'>) => {
        setAddresses((x) => [...x, { id: `a${Date.now()}`, ...address }]);
        say('Dirección guardada.');
    };

    const removeAddress = (id: string) => {
        setAddresses((x) => x.filter((y) => y.id !== id));
        say('Dirección eliminada.', 'info');
    };

    const setSms = (on: boolean) => {
        setSmsState(on);
        say(on ? 'Te avisaremos por SMS.' : 'Ya no te enviaremos SMS.', 'info');
    };

    /** The «crear cuenta» suggestion after a pickup shows once per visit (retiro/sugerencia-vista). */
    const openNudge = (points: number) => {
        if (nudgeSeen.current) return;
        nudgeSeen.current = true;
        setNudge(points);
    };

    return (
        <CiudadanoContext.Provider
            value={{
                tab,
                go,
                dark,
                setDark,
                loading,
                showWelcome,
                closeWelcome,
                signedIn,
                profile,
                points: signedIn ? accountPoints : guestPoints,
                history,
                signIn,
                signOut,
                addPoints,
                spend,
                saved,
                toggleSaved,
                removeSaved,
                addresses,
                addAddress,
                removeAddress,
                sms,
                setSms,
                located,
                setLocated,
                account,
                openAccount: () => setAccount(true),
                closeAccount: () => setAccount(false),
                register,
                openRegister,
                closeRegister: () => setRegister(false),
                nudge,
                openNudge,
                closeNudge: () => setNudge(null),
                confirm,
                ask: setConfirm,
                closeConfirm: () => setConfirm(null),
                toast,
                say,
                benefitsMap,
                showBenefitsMap,
                clearBenefitsMap,
            }}
        >
            {children}
        </CiudadanoContext.Provider>
    );
};
