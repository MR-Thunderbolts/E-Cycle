-- Vista en vivo para la defensa: la pantalla sigue las entregas que el jurado hace desde su celular.
-- Agrega a ultimas_declaraciones un alias anónimo por dispositivo (4 caracteres de un hash, nunca el id),
-- lo entregado, cuántos pasos lleva y el último movimiento. Sigue sin datos personales.
create or replace function public.ultimas_declaraciones() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'creado_en' desc), '[]') from (
    select jsonb_build_object(
      'codigo', d.codigo, 'canal', d.canal, 'creado_en', d.creado_en,
      'lugar', coalesce(p.nombre, s.comuna),
      'persona', upper(left(md5(d.dispositivo::text), 4)),
      'items', (select jsonb_agg(jsonb_build_object('categoria', c.nombre, 'cantidad', i.cantidad))
                from declaracion_items i join categorias c on c.id = i.categoria_id where i.declaracion_id = d.id),
      'pasos', (select count(distinct ev.tipo) from eventos ev where ev.declaracion_id = d.id
                  or ev.lote_id in (select lote_id from recepciones where declaracion_id = d.id)),
      'movido_en', (select max(ev.ocurrido_en) from eventos ev where ev.declaracion_id = d.id
                  or ev.lote_id in (select lote_id from recepciones where declaracion_id = d.id))) as x
    from declaraciones d left join puntos p on p.id = d.punto_id left join solicitudes_retiro s on s.id = d.solicitud_id
    order by d.creado_en desc limit 20) t
$$;
revoke execute on function public.ultimas_declaraciones() from public;
grant execute on function public.ultimas_declaraciones() to anon, authenticated;
