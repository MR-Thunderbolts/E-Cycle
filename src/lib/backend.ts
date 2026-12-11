// Backend de prueba (Supabase). Sin variables de entorno la app sigue 100 % local, como hoy.
// Solo llama funciones RPC: cada una escribe en el registro de eventos (ver supabase/migrations).
import { storage } from '@/utils/storage';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const backendOn = Boolean(URL && KEY);

const KEY_DEVICE = 'ec-dispositivo';
const KEY_CODES = 'ec-codigos';

/** Id anónimo del navegador: reemplaza a la cuenta mientras no haya SMS real. */
export const deviceId = (): string => {
    let id = storage.get<string | null>(KEY_DEVICE, null);
    if (!id) {
        id = crypto.randomUUID();
        storage.set(KEY_DEVICE, id);
    }
    return id;
};

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T | null> {
    if (!backendOn) return null;
    try {
        const res = await fetch(`${URL}/rest/v1/rpc/${fn}`, {
            method: 'POST',
            headers: { apikey: KEY!, 'Content-Type': 'application/json' },
            body: JSON.stringify(args),
        });
        if (!res.ok) throw new Error(`${fn}: ${res.status} ${await res.text()}`);
        return (await res.json()) as T;
    } catch (e) {
        console.warn('[e-cycle backend]', e);
        return null;
    }
}

/** Guarda los códigos de seguimiento del navegador (para consultar «¿qué pasó con mi aparato?»). */
const rememberCode = (codigo?: string) => {
    if (!codigo) return;
    storage.set(KEY_CODES, [codigo, ...storage.get<string[]>(KEY_CODES, [])].slice(0, 20));
};
export const trackingCodes = () => storage.get<string[]>(KEY_CODES, []);

export interface EntregaResult {
    codigo: string;
    puntos: number;
    punto: string;
    dato_educativo: string;
    destino: string;
}

export const registrarEntrega = async (puntoId: string, items: Record<string, number>) => {
    const r = await rpc<EntregaResult>('registrar_entrega', {
        p_dispositivo: deviceId(),
        p_qr: puntoId,
        p_items: Object.entries(items)
            .filter(([, n]) => n > 0)
            .map(([categoria, cantidad]) => ({ categoria, cantidad })),
    });
    rememberCode(r?.codigo);
    return r;
};

/** Ítems de retiro del prototipo → categorías del backend. */
const PICKUP_TO_CATEGORY: Record<string, string> = {
    tv: 'pantallas',
    notebook: 'laptops',
    pc: 'computadores',
    small: 'electro_pequenos',
    large: 'electro_grandes',
    phone: 'celulares',
    cables: 'cables',
};

export const solicitarRetiro = async (
    where: { street: string; comuna: string; extra?: string },
    days: string[],
    slots: string[],
    items: Record<string, number>,
) => {
    const r = await rpc<{ codigo: string; kg_estimado: number; sector: string; carga_sector: number }>('solicitar_retiro', {
        p_dispositivo: deviceId(),
        p_comuna: where.comuna,
        p_direccion: [where.street, where.extra].filter(Boolean).join(', '),
        p_dias: days.join(', '),
        p_franjas: slots.join(', '),
        p_items: Object.entries(items)
            .filter(([id, n]) => n > 0 && PICKUP_TO_CATEGORY[id])
            .map(([id, cantidad]) => ({ categoria: PICKUP_TO_CATEGORY[id], cantidad })),
    });
    rememberCode(r?.codigo);
    return r;
};

/** Carga real del sector (base de ejemplo + solicitudes pendientes). */
export const cargaSector = async (comuna: string): Promise<number | null> => {
    if (!backendOn) return null;
    try {
        const res = await fetch(`${URL}/rest/v1/carga_sectores?comuna=eq.${encodeURIComponent(comuna)}&select=carga_kg&limit=1`, {
            headers: { apikey: KEY! },
        });
        const rows = (await res.json()) as { carga_kg: number }[];
        return rows[0] ? Number(rows[0].carga_kg) : null;
    } catch {
        return null;
    }
};
