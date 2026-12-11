/**
 * Enlaces de la demo de la defensa (QR de la presentación). Sin estos parámetros la app se comporta igual que siempre.
 * - `/?jurado`: abre Escanear en «¿En qué punto estás?» y, al elegir, pasa directo a «¿Qué vas a depositar?».
 * - `/?punto=<id>`: abre Escanear ya en «¿Qué vas a depositar?» para ese punto limpio.
 */
const params = () => (typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search));

export const puntoDesdeEnlace = (): string | null => params().get('punto');

export const modoJurado = (): boolean => params().has('jurado');

/** Quien llega por el QR va directo a declarar: sin cámara ni tarjeta de bienvenida. */
export const entraPorQR = (): boolean => !!puntoDesdeEnlace() || modoJurado();
