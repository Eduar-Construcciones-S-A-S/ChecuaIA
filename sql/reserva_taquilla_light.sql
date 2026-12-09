-- Taquilla Light: migration applied to Checua Supabase.
alter table public.reserva add column if not exists taquilla_request_id uuid;
create unique index if not exists reserva_taquilla_request_id_uidx on public.reserva(taquilla_request_id) where taquilla_request_id is not null;

CREATE OR REPLACE FUNCTION public.crear_reserva_taquilla(p_request_id uuid, p_telefono text, p_id_plan integer, p_hora time without time zone, p_participantes jsonb, p_es_festivo boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_plan public.plan%rowtype;
  v_reserva public.reserva%rowtype;
  v_fecha date := (now() at time zone 'America/Bogota')::date;
  v_fecha_id bigint;
  v_hora_id bigint;
  v_cantidad integer;
  v_precio numeric;
  v_phone text := btrim(coalesce(p_telefono,''));
begin
  if p_request_id is null or v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Telefono o identificador de solicitud invalido';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
  select * into v_reserva from public.reserva where taquilla_request_id=p_request_id;
  if found then
    if v_reserva.telefono_cliente <> v_phone then raise exception 'Solicitud invalida'; end if;
    return jsonb_build_object('id_reserva',v_reserva.id_reserva,'codigo_reserva',v_reserva.codigo_reserva,'valor_total',v_reserva.valor_total);
  end if;
  if p_participantes is null or jsonb_typeof(p_participantes) <> 'array' then raise exception 'Participantes invalidos'; end if;
  v_cantidad := jsonb_array_length(p_participantes);
  if v_cantidad < 1 or v_cantidad > 100 then raise exception 'Registra entre 1 y 100 participantes'; end if;
  if exists(select 1 from jsonb_array_elements(p_participantes) x
    where nullif(btrim(x->>'nombre'),'') is null or length(x->>'nombre') > 150
    or coalesce(x->>'tipo_documento','') not in ('Cédula de ciudadanía','Tarjeta de identidad','Cédula de extranjería','Pasaporte','Permiso por protección temporal (PPT)','Documento nacional de identidad extranjero','Otro')
    or coalesce(x->>'numero_documento','') !~ '^[A-Za-z0-9-]{1,30}$')
  then raise exception 'Completa los tres datos de cada participante'; end if;
  if (select count(distinct lower(btrim(x->>'tipo_documento') || ':' || btrim(x->>'numero_documento'))) from jsonb_array_elements(p_participantes) x) <> v_cantidad
  then raise exception 'Hay documentos repetidos'; end if;
  select * into v_plan from public.plan where id_plan=p_id_plan and activo and not es_grupo and nullif(btrim(codigo_plan),'') is not null;
  if not found then raise exception 'Plan no disponible'; end if;
  if lower(v_plan.nombre_plan) like '%buggy%' or exists(select 1 from public.plan p where p.id_plan=v_plan.id_plan_padre and lower(p.nombre_plan) like '%buggy%') then
    raise exception 'Los planes de buggy requieren el formulario completo';
  end if;
  if v_plan.tipo_fecha='fechas_especificas' then
    select id_fecha into v_fecha_id from public.plan_fechas where id_plan=p_id_plan and fecha=v_fecha;
    if not found then raise exception 'El plan no esta disponible hoy'; end if;
    v_precio := v_plan.precio_plan;
  else
    begin
      v_fecha_id := public.get_or_create_plan_fecha(p_id_plan,v_fecha);
    exception when unique_violation then
      select id_fecha into v_fecha_id from public.plan_fechas where id_plan=p_id_plan and fecha=v_fecha;
    end;
    v_precio := public.obtener_precio_plan(p_id_plan,v_cantidad,v_fecha,coalesce(p_es_festivo,false));
  end if;
  if v_fecha_id is null or v_precio is null or v_precio<=0 then raise exception 'Fecha o tarifa no disponible'; end if;
  if v_plan.tipo_hora is distinct from 'sin_hora' then
    select id_hora into v_hora_id from public.plan_horas where id_plan=p_id_plan and hora=p_hora limit 1;
    if not found then raise exception 'Selecciona un horario valido'; end if;
  end if;
  insert into public.reserva(id_plan,id_fecha,id_hora,telefono_cliente,cantidad_personas,precio_unitario,valor_total,valor_abonado,valor_saldo_pagado,aprobado,fecha_solicitud,fecha_reserva,observacion,taquilla_request_id)
  values(p_id_plan,v_fecha_id,v_hora_id,v_phone,v_cantidad,v_precio,v_precio*v_cantidad,0,0,false,now() at time zone 'America/Bogota',v_fecha+case when v_hora_id is null then time '00:00' else p_hora end,'Taquilla Light',p_request_id)
  returning * into v_reserva;
  insert into public.participante(id_reserva,nombre,tipo_documento,numero_documento,telefono_cliente,telefono_participante,edad,correo,nacionalidad)
    select v_reserva.id_reserva,btrim(x->>'nombre'),x->>'tipo_documento',upper(btrim(x->>'numero_documento')),v_phone,substring(v_phone from 2),null,null,null
    from jsonb_array_elements(p_participantes) x;
  select * into v_reserva from public.reserva where id_reserva=v_reserva.id_reserva;
  return jsonb_build_object('id_reserva',v_reserva.id_reserva,'codigo_reserva',v_reserva.codigo_reserva,'valor_total',v_reserva.valor_total);
end;
$function$
;
revoke all on function public.crear_reserva_taquilla(uuid,text,integer,time,jsonb,boolean) from public;
grant execute on function public.crear_reserva_taquilla(uuid,text,integer,time,jsonb,boolean) to anon,authenticated;
