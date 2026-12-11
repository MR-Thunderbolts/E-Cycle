/**
 * Enlace directo al flujo Escanear: `/?punto=<id>` abre la app en Escanear con ese punto limpio,
 * como si la persona hubiera escaneado el QR del punto. Lo usa la demo de la defensa (trazabilidad.html).
 * Sin el parámetro, la app se comporta igual que siempre.
 */
export const puntoDesdeEnlace = (): string | null =>
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('punto');
