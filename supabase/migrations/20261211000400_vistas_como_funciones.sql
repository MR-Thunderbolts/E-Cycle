-- Corrige el aviso «Security Definer View» del linter de Supabase: las vistas pasan a security_invoker
-- (sin acceso anónimo) y lo público se expone con funciones explícitas.
alter view public.carga_sectores set (security_invoker = true);
alter view public.reporte_rep set (security_invoker = true);
revoke all on public.carga_sectores, public.reporte_rep from anon, authenticated;

create function public.carga_sector(p_comuna text) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(c) from (
    select s.id, s.nombre, s.capacidad_kg,
           s.carga_base_kg + coalesce(sum(r.kg_estimado) filter (where r.estado in ('pendiente','en_ruta')), 0) as carga_kg
    from sectores s left join solicitudes_retiro r on r.sector_id = s.id
    where s.comuna = p_comuna group by s.id order by s.id limit 1) c
$$;

create function public.reporte() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.periodo desc, t.categoria), '[]') from (
    select to_char(r.creado_en, 'YYYY-MM') as periodo, c.nombre as categoria,
           round(sum(r.kg_real), 2) as kg_reales, count(distinct r.lote_id) as lotes, bool_and(r.simulado) as simulado
    from recepciones r join categorias c on c.id = coalesce(r.categoria_real, r.categoria_declarada)
    group by 1, 2) t
$$;

-- solicitar_retiro ya no lee la vista: usa carga_sector.
create or replace function public.solicitar_retiro(p_dispositivo uuid, p_comuna text, p_direccion text,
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
    insert into declaracion_items values (v_decl, v_cat.id, v_cant, v_cant * v_cat.kg_promedio, round(v_cant * v_cat.kg_promedio * 60));
    v_kg := v_kg + v_cant * v_cat.kg_promedio;
  end loop;
  update solicitudes_retiro set kg_estimado = v_kg where id = v_sol;
  insert into eventos (declaracion_id, tipo, actor, detalle) values
    (v_decl, 'declarado', 'ciudadano', (select coalesce(jsonb_object_agg(categoria_id, cantidad),'{}') from declaracion_items where declaracion_id = v_decl)),
    (v_decl, 'solicitado', 'ciudadano', jsonb_build_object('sector', v_sector, 'dias', p_dias, 'franjas', p_franjas, 'kg_estimado', v_kg));
  return jsonb_build_object('codigo', v_codigo, 'kg_estimado', v_kg, 'sector', v_sector,
                            'carga_sector', (carga_sector(p_comuna)->>'carga_kg')::numeric);
end $$;

revoke execute on function public.carga_sector(text), public.reporte() from public;
grant execute on function public.carga_sector(text), public.reporte() to anon, authenticated;
