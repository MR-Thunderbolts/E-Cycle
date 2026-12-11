-- e-cycle · backend de prueba (MVP ciudadano + cadena de trazabilidad)
-- Principio: cada cosa que le pasa a un aparato o a un lote escribe un EVENTO.
-- Los eventos solo se agregan; de ellos salen la trazabilidad, el saldo y el reporte.
-- Lo B2B (retiro, recepción, lote, valorizador, reporte) es PROYECCIÓN: aquí existe
-- como estructura y se puede simular, marcando cada evento con simulado = true.

create extension if not exists pgcrypto with schema extensions;

-- ───────────── Catálogo (lectura pública) ─────────────
create table public.categorias (
  id text primary key,                       -- celulares, baterias, laptops, cables
  nombre text not null,
  puntos_por_unidad int not null check (puntos_por_unidad >= 0),
  kg_promedio numeric(6,2) not null,
  icono text not null,
  dato_educativo text not null,              -- EDUCAR: lo que se muestra al terminar
  destino text not null                      -- CLASIFICAR: a dónde va (reutilizar, reciclar metales, litio…)
);

create table public.puntos (
  id text primary key,
  nombre text not null,
  direccion text not null,
  comuna text not null,
  tipo text not null check (tipo in ('Punto limpio','Punto municipal','Tienda asociada','Centro de salud')),
  horario text[] not null default '{}',
  comunitario boolean not null default true,
  qr_token text not null unique default encode(extensions.gen_random_bytes(6),'hex') -- lo que imprime el QR del contenedor
);

create table public.punto_categorias (
  punto_id text references public.puntos(id) on delete cascade,
  categoria_id text references public.categorias(id),
  primary key (punto_id, categoria_id)
);

create table public.sectores (
  id text primary key,
  nombre text not null,
  comuna text not null,
  capacidad_kg numeric(8,1) not null,
  carga_base_kg numeric(8,1) not null default 0   -- carga de ejemplo previa a la demo
);

create table public.recompensas (
  id text primary key,
  titulo text not null,
  comercio text not null,                    -- de ejemplo
  costo int not null check (costo > 0),
  icono text not null
);

-- ───────────── Ciudadano ─────────────
-- Sin SMS real: el navegador genera un id de dispositivo (como los 30 días de puntos sin cuenta).
create table public.declaraciones (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,               -- EC-XXXXXX, lo que ve la persona para preguntar «¿qué pasó?»
  dispositivo uuid not null,
  canal text not null check (canal in ('punto','retiro')),
  punto_id text references public.puntos(id),
  solicitud_id uuid,
  creado_en timestamptz not null default now()
);

create table public.declaracion_items (
  declaracion_id uuid references public.declaraciones(id) on delete cascade,
  categoria_id text references public.categorias(id),
  cantidad int not null check (cantidad > 0),
  kg_estimado numeric(8,2) not null,
  puntos int not null,
  primary key (declaracion_id, categoria_id)
);

create table public.solicitudes_retiro (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,
  dispositivo uuid not null,
  sector_id text references public.sectores(id),
  comuna text not null,
  direccion text not null,
  dias text,                                  -- días preferidos, ej. «Lunes, Miércoles»
  franjas text,
  kg_estimado numeric(8,2) not null,
  estado text not null default 'pendiente' check (estado in ('pendiente','en_ruta','retirada','fallida')),
  creado_en timestamptz not null default now()
);
alter table public.declaraciones
  add constraint declaraciones_solicitud_fk foreign key (solicitud_id) references public.solicitudes_retiro(id);

create table public.canjes (
  id uuid primary key default gen_random_uuid(),
  dispositivo uuid not null,
  recompensa_id text references public.recompensas(id),
  puntos int not null,
  codigo text not null unique,
  creado_en timestamptz not null default now()
);

-- ───────────── Operador (proyección) ─────────────
create table public.lotes (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,               -- L-2026-12-0001
  categoria_id text references public.categorias(id),
  estado text not null default 'abierto' check (estado in ('abierto','cerrado','entregado','valorizado')),
  valorizador text,
  creado_en timestamptz not null default now()
);

create table public.recepciones (
  id uuid primary key default gen_random_uuid(),
  declaracion_id uuid references public.declaraciones(id),
  categoria_declarada text references public.categorias(id),
  categoria_real text references public.categorias(id),     -- 2.ª clasificación del operador
  kg_real numeric(8,2) not null,
  lote_id uuid references public.lotes(id),
  simulado boolean not null default true,
  creado_en timestamptz not null default now()
);

-- ───────────── El corazón: registro de eventos ─────────────
create table public.eventos (
  id bigint generated always as identity primary key,
  declaracion_id uuid references public.declaraciones(id),
  lote_id uuid references public.lotes(id),
  tipo text not null check (tipo in
    ('declarado','solicitado','entregado_en_punto','retirado','recibido','en_lote','entregado_valorizador','reportado')),
  actor text not null check (actor in ('ciudadano','conductor','gestion','valorizador','sistema')),
  detalle jsonb not null default '{}',
  simulado boolean not null default false,   -- true = paso B2B que nadie ejecuta todavía
  ocurrido_en timestamptz not null default now(),
  check (declaracion_id is not null or lote_id is not null)
);
create index on public.eventos (declaracion_id, ocurrido_en);
create index on public.eventos (lote_id, ocurrido_en);

create function public.eventos_inmutables() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'El registro de eventos solo se agrega: no se edita ni se borra'; end $$;
create trigger eventos_solo_agregar before update or delete on public.eventos
  for each row execute function public.eventos_inmutables();

-- ───────────── Seguridad ─────────────
-- Catálogo: lectura pública. Datos de personas y operador: sin acceso directo; solo vía funciones.
alter table public.categorias enable row level security;
alter table public.puntos enable row level security;
alter table public.punto_categorias enable row level security;
alter table public.sectores enable row level security;
alter table public.recompensas enable row level security;
alter table public.declaraciones enable row level security;
alter table public.declaracion_items enable row level security;
alter table public.solicitudes_retiro enable row level security;
alter table public.canjes enable row level security;
alter table public.lotes enable row level security;
alter table public.recepciones enable row level security;
alter table public.eventos enable row level security;

create policy "catalogo publico" on public.categorias for select using (true);
create policy "catalogo publico" on public.puntos for select using (true);
create policy "catalogo publico" on public.punto_categorias for select using (true);
create policy "catalogo publico" on public.sectores for select using (true);
create policy "catalogo publico" on public.recompensas for select using (true);
