-- Funciones que usa la app. Toda escritura pasa por aquí (security definer) y deja eventos.

alter table public.categorias add column en_punto boolean not null default true; -- false = solo retiro a domicilio

create function public.nuevo_codigo(prefijo text) returns text language sql volatile set search_path = '' as $$
  select prefijo || '-' || upper(substr(translate(encode(extensions.gen_random_bytes(9),'base64'),'+/=0O1lI','XYZ'), 1, 6))
$$;

-- CLASIFICAR + TRAZAR + EDUCAR en una sola llamada: declarar en un punto.
create function public.registrar_entrega(p_dispositivo uuid, p_qr text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_punto puntos%rowtype; v_decl uuid; v_codigo text; v_total int := 0; v_item jsonb;
  v_cat categorias%rowtype; v_cant int; v_top categorias%rowtype;
begin
  select * into v_punto from puntos where qr_token = p_qr or id = p_qr;
  if not found then raise exception 'QR desconocido'; end if;
  if jsonb_array_length(coalesce(p_items,'[]')) = 0 then raise exception 'Declara al menos un aparato'; end if;

  v_codigo := nuevo_codigo('EC');
  insert into declaraciones (codigo, dispositivo, canal, punto_id) values (v_codigo, p_dispositivo, 'punto', v_punto.id)
  returning id into v_decl;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_cant := (v_item->>'cantidad')::int;
    continue when coalesce(v_cant,0) <= 0;
    select * into v_cat from categorias where id = v_item->>'categoria';
    if not found then raise exception 'Categoría desconocida: %', v_item->>'categoria'; end if;
    -- Pre-clasificación: el punto solo recibe lo que acepta
    if not exists (select 1 from punto_categorias where punto_id = v_punto.id and categoria_id = v_cat.id) then
      raise exception '% no se recibe en %', v_cat.nombre, v_punto.nombre;
    end if;
    insert into declaracion_items values (v_decl, v_cat.id, v_cant, v_cant * v_cat.kg_promedio, v_cant * v_cat.puntos_por_unidad);
    v_total := v_total + v_cant * v_cat.puntos_por_unidad;
    if v_top.id is null or v_cat.puntos_por_unidad > v_top.puntos_por_unidad then v_top := v_cat; end if;
  end loop;

  insert into eventos (declaracion_id, tipo, actor, detalle) values
    (v_decl, 'declarado', 'ciudadano', (select jsonb_object_agg(categoria_id, cantidad) from declaracion_items where declaracion_id = v_decl)),
    (v_decl, 'entregado_en_punto', 'ciudadano', jsonb_build_object('punto', v_punto.nombre, 'comuna', v_punto.comuna));

  return jsonb_build_object('codigo', v_codigo, 'puntos', v_total, 'punto', v_punto.nombre,
                            'dato_educativo', v_top.dato_educativo, 'destino', v_top.destino);
end $$;

-- Retiro a domicilio (propuesta académica: la solicitud queda registrada, nadie la ejecuta).
create function public.solicitar_retiro(p_dispositivo uuid, p_comuna text, p_direccion text,
                                        p_dias text, p_franjas text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_sol uuid; v_decl uuid; v_codigo text; v_item jsonb; v_cat categorias%rowtype; v_cant int; v_kg numeric := 0; v_sector text;
begin
  select id into v_sector from sectores where comuna = p_comuna order by id limit 1;
  v_codigo := nuevo_codigo('EC');
  insert into solicitudes_retiro (codigo, dispositivo, sector_id, comuna, direccion, dias, franjas, kg_estimado)
  values (v_codigo, p_dispositivo, v_sector, p_comuna, p_direccion, p_dias, p_franjas, 0) returning id into v_sol;
  insert into declaraciones (codigo, dispositivo, canal, solicitud_id) values (v_codigo, p_dispositivo, 'retiro', v_sol)
  returning id into v_decl;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_cant := (v_item->>'cantidad')::int; continue when coalesce(v_cant,0) <= 0;
    select * into v_cat from categorias where id = v_item->>'categoria';
    if not found then raise exception 'Categoría desconocida: %', v_item->>'categoria'; end if;
    -- En retiro los puntos van por peso estimado (60 por kg), igual que en el prototipo.
    insert into declaracion_items values (v_decl, v_cat.id, v_cant, v_cant * v_cat.kg_promedio, round(v_cant * v_cat.kg_promedio * 60));
    v_kg := v_kg + v_cant * v_cat.kg_promedio;
  end loop;
  update solicitudes_retiro set kg_estimado = v_kg where id = v_sol;
  insert into eventos (declaracion_id, tipo, actor, detalle) values
    (v_decl, 'declarado', 'ciudadano', (select coalesce(jsonb_object_agg(categoria_id, cantidad),'{}') from declaracion_items where declaracion_id = v_decl)),
    (v_decl, 'solicitado', 'ciudadano', jsonb_build_object('sector', v_sector, 'dias', p_dias, 'franjas', p_franjas, 'kg_estimado', v_kg));
  return jsonb_build_object('codigo', v_codigo, 'kg_estimado', v_kg, 'sector', v_sector,
                            'carga_sector', (select carga_kg from carga_sectores where id = v_sector));
end $$;

-- Carga del sector = base de ejemplo + solicitudes pendientes reales.
create view public.carga_sectores with (security_invoker = false) as
  select s.id, s.nombre, s.comuna, s.capacidad_kg,
         s.carga_base_kg + coalesce(sum(r.kg_estimado) filter (where r.estado in ('pendiente','en_ruta')), 0) as carga_kg
  from sectores s left join solicitudes_retiro r on r.sector_id = s.id
  group by s.id;

-- TRAZAR: «¿qué pasó con mi aparato?». El código funciona como llave.
create function public.trazar(p_codigo text) returns jsonb
language sql stable security definer set search_path = public as $$
  with d as (select * from declaraciones where codigo = upper(p_codigo)),
  pasos(orden, tipo, nombre) as (values
    (1,'declarado','Declarado'),(2,'entregado_en_punto','Entregado en el punto'),(2,'solicitado','Retiro solicitado'),
    (3,'retirado','Retirado por el operador'),(4,'recibido','Recibido y pesado'),(5,'en_lote','Agrupado en lote'),
    (6,'entregado_valorizador','Entregado al valorizador'),(7,'reportado','Reportado para la meta REP'))
  select jsonb_build_object(
    'codigo', d.codigo, 'canal', d.canal, 'creado_en', d.creado_en,
    'items', (select jsonb_agg(jsonb_build_object('categoria', c.nombre, 'cantidad', i.cantidad, 'kg', i.kg_estimado, 'destino', c.destino))
              from declaracion_items i join categorias c on c.id = i.categoria_id where i.declaracion_id = d.id),
    'pasos', (select jsonb_agg(jsonb_build_object('orden', p.orden, 'paso', p.nombre, 'hecho', e.id is not null,
                     'cuando', e.ocurrido_en, 'actor', e.actor, 'detalle', e.detalle, 'simulado', e.simulado) order by p.orden)
              from pasos p
              left join lateral (select * from eventos ev where (ev.declaracion_id = d.id
                     or ev.lote_id in (select lote_id from recepciones where declaracion_id = d.id)) and ev.tipo = p.tipo
                     order by ev.ocurrido_en limit 1) e on true
              where not (p.tipo = 'solicitado' and d.canal = 'punto') and not (p.tipo = 'entregado_en_punto' and d.canal = 'retiro')))
  from d
$$;

-- Saldo e historial por dispositivo.
create function public.mi_cuenta(p_dispositivo uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with mov as (
    select d.creado_en as cuando, d.codigo,
           case when d.canal = 'punto' then 'Entrega en ' || p.nombre else 'Retiro a domicilio' end as titulo,
           sum(i.puntos)::int as puntos
    from declaraciones d join declaracion_items i on i.declaracion_id = d.id left join puntos p on p.id = d.punto_id
    where d.dispositivo = p_dispositivo group by d.id, p.nombre
    union all
    select c.creado_en, c.codigo, 'Canje: ' || r.titulo, -c.puntos from canjes c join recompensas r on r.id = c.recompensa_id
    where c.dispositivo = p_dispositivo)
  select jsonb_build_object('saldo', coalesce(sum(puntos),0),
    'historial', coalesce(jsonb_agg(jsonb_build_object('titulo', titulo, 'codigo', codigo, 'puntos', puntos, 'cuando', cuando) order by cuando desc), '[]'))
  from mov
$$;

create function public.canjear(p_dispositivo uuid, p_recompensa text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_r recompensas%rowtype; v_saldo int; v_codigo text;
begin
  select * into v_r from recompensas where id = p_recompensa;
  if not found then raise exception 'Recompensa desconocida'; end if;
  v_saldo := (mi_cuenta(p_dispositivo)->>'saldo')::int;
  if v_saldo < v_r.costo then raise exception 'Saldo insuficiente (% de %)', v_saldo, v_r.costo; end if;
  v_codigo := nuevo_codigo('CJ');
  insert into canjes (dispositivo, recompensa_id, puntos, codigo) values (p_dispositivo, v_r.id, v_r.costo, v_codigo);
  return jsonb_build_object('codigo', v_codigo, 'saldo', v_saldo - v_r.costo);
end $$;

-- SIMULACIÓN DEL OPERADOR (proyección): avanza un paso la cadena B2B de una declaración.
-- Cada evento queda con simulado = true. Sirve para mostrar la trazabilidad completa en la defensa
-- sin presentar que un operador la ejecuta.
create function public.demo_avanzar(p_codigo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d declaraciones%rowtype; v_lote uuid; v_ult text; i record; v_kg numeric;
begin
  select * into d from declaraciones where codigo = upper(p_codigo);
  if not found then raise exception 'Código desconocido'; end if;
  select tipo into v_ult from eventos where declaracion_id = d.id
     or lote_id in (select lote_id from recepciones where declaracion_id = d.id) order by id desc limit 1;

  if v_ult in ('solicitado','entregado_en_punto') then
    -- El camión del operador retira en el domicilio o vacía el contenedor del punto.
    insert into eventos (declaracion_id, tipo, actor, detalle, simulado)
      values (d.id, 'retirado', 'conductor', jsonb_build_object('foto', true,
              'nota', case d.canal when 'retiro' then 'Retiro en domicilio confirmado' else 'Contenedor del punto vaciado' end), true);
    update solicitudes_retiro set estado = 'retirada' where id = d.solicitud_id;
  elsif v_ult = 'retirado' then
    for i in select di.*, c.kg_promedio from declaracion_items di join categorias c on c.id = di.categoria_id where declaracion_id = d.id loop
      v_kg := round((i.kg_estimado * (0.85 + random() * 0.3))::numeric, 2);   -- báscula de ejemplo: ±15 % del estimado
      select id into v_lote from lotes where categoria_id = i.categoria_id and estado = 'abierto' limit 1;
      if v_lote is null then
        insert into lotes (codigo, categoria_id) values ('L-' || to_char(now(),'YYYY-MM') || '-' || lpad((select count(*)+1 from lotes)::text, 4, '0'), i.categoria_id)
        returning id into v_lote;
      end if;
      insert into recepciones (declaracion_id, categoria_declarada, categoria_real, kg_real, lote_id)
        values (d.id, i.categoria_id, i.categoria_id, v_kg, v_lote);
    end loop;
    insert into eventos (declaracion_id, tipo, actor, detalle, simulado)
      values (d.id, 'recibido', 'gestion', (select jsonb_build_object('kg_real', sum(kg_real), 'kg_declarado', (select sum(kg_estimado) from declaracion_items where declaracion_id = d.id)) from recepciones where declaracion_id = d.id), true);
  elsif v_ult = 'recibido' then
    insert into eventos (declaracion_id, lote_id, tipo, actor, detalle, simulado)
      select d.id, l.id, 'en_lote', 'gestion', jsonb_build_object('lote', l.codigo), true
      from (select distinct lote_id from recepciones where declaracion_id = d.id) r join lotes l on l.id = r.lote_id;
  elsif v_ult = 'en_lote' then
    update lotes set estado = 'valorizado', valorizador = 'Valorizador de ejemplo'
      where id in (select lote_id from recepciones where declaracion_id = d.id);
    insert into eventos (declaracion_id, tipo, actor, detalle, simulado)
      values (d.id, 'entregado_valorizador', 'gestion', jsonb_build_object('valorizador', 'Valorizador de ejemplo', 'certificado', 'pendiente'), true);
  elsif v_ult = 'entregado_valorizador' then
    insert into eventos (declaracion_id, tipo, actor, detalle, simulado)
      values (d.id, 'reportado', 'sistema', jsonb_build_object('periodo', to_char(now(),'YYYY-MM')), true);
  else
    return jsonb_build_object('estado', 'completo', 'traza', trazar(d.codigo));
  end if;
  return trazar(d.codigo);
end $$;

-- Para la consola de la demo: últimos códigos, sin datos personales.
create function public.ultimas_declaraciones() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'creado_en' desc), '[]') from (
    select jsonb_build_object('codigo', d.codigo, 'canal', d.canal, 'creado_en', d.creado_en,
             'lugar', coalesce(p.nombre, s.comuna)) as x
    from declaraciones d left join puntos p on p.id = d.punto_id left join solicitudes_retiro s on s.id = d.solicitud_id
    order by d.creado_en desc limit 12) t
$$;

-- REPORTE REP (proyección): kilos reales por categoría y mes, separando lo simulado.
create view public.reporte_rep with (security_invoker = false) as
  select to_char(r.creado_en, 'YYYY-MM') as periodo, c.nombre as categoria,
         round(sum(r.kg_real), 2) as kg_reales, count(distinct r.lote_id) as lotes, bool_and(r.simulado) as simulado
  from recepciones r join categorias c on c.id = coalesce(r.categoria_real, r.categoria_declarada)
  group by 1, 2;

-- Permisos: la app (anon) solo ejecuta funciones y lee catálogo y vistas agregadas.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.registrar_entrega(uuid, text, jsonb), public.solicitar_retiro(uuid, text, text, text, text, jsonb),
  public.trazar(text), public.mi_cuenta(uuid), public.canjear(uuid, text), public.demo_avanzar(text),
  public.ultimas_declaraciones() to anon, authenticated;
revoke all on public.carga_sectores, public.reporte_rep from anon, authenticated;
grant select on public.carga_sectores, public.reporte_rep to anon, authenticated;
