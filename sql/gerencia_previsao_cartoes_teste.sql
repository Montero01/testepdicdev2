-- Piloto Gerência: somente o arquivo original compartilhado, sem importar linhas financeiras.
-- Isolado da aplicação publicada: bucket privado, cinco identidades e um único caminho.
create schema pdi_management_test_private;
revoke all on schema pdi_management_test_private from public;
grant usage on schema pdi_management_test_private to authenticated,anon;

create table pdi_management_test_private.allowed_users(
 profile_id uuid primary key references auth.users(id)on delete cascade
);
create table pdi_management_test_private.upload_lease(
 singleton boolean primary key default true check(singleton),
 token uuid,actor_id uuid,expires_at timestamptz,base_revision text
);
create table pdi_management_test_private.file_events(
 id bigint generated always as identity primary key,
 upload_token uuid not null unique,
 occurred_at timestamptz not null default clock_timestamp(),
 actor_id uuid not null,actor_name_snapshot text,
 action text not null check(action='FILE_REPLACED'),
 object_revision text,original_name text,file_bytes bigint,sha256 text
);
alter table pdi_management_test_private.allowed_users enable row level security;
alter table pdi_management_test_private.upload_lease enable row level security;
alter table pdi_management_test_private.file_events enable row level security;
revoke all on all tables in schema pdi_management_test_private from public,anon,authenticated;
revoke all on all sequences in schema pdi_management_test_private from public,anon,authenticated;
insert into pdi_management_test_private.upload_lease(singleton)values(true);
-- Vincula IDs reais de Auth uma única vez. Alterar profiles.email ou user_metadata
-- não concede acesso; não há exceção por cargo, diretoria ou is_master.
insert into pdi_management_test_private.allowed_users(profile_id)
select u.id from auth.users u join public.profiles p on p.id=u.id
where lower(u.email)in('gabrielmonteiro@pdicde.com','kilzekrauss@pdicde.com','daniellearaujo@pdicde.com','rose@pdicde.com','deborafortes@pdicde.com');
do $$begin
 if(select count(*)from pdi_management_test_private.allowed_users)<>5 then raise exception 'As cinco contas autorizadas precisam existir em Auth e profiles antes de instalar o piloto.';end if;
end$$;

create function pdi_management_test_private.allowed()returns boolean
language sql stable security definer set search_path=pg_catalog as $$
 select auth.uid()is not null and exists(select 1 from pdi_management_test_private.allowed_users a where a.profile_id=auth.uid())
$$;
revoke all on function pdi_management_test_private.allowed()from public;
grant execute on function pdi_management_test_private.allowed()to anon,authenticated;

create function pdi_management_test_private.file_info()returns jsonb
language sql stable security definer set search_path=pg_catalog as $$
 select jsonb_build_object(
  'revision',md5(coalesce(o.version,'')||'|'||o.updated_at::text||'|'||coalesce(o.user_metadata->>'sha256','')),
  'original_name',o.user_metadata->>'original_name',
  'size',case when o.metadata->>'size'~'^[0-9]+$'then(o.metadata->>'size')::bigint else(o.user_metadata->>'file_size')::bigint end,
  'updated_at',o.updated_at,'updated_by',o.user_metadata->>'uploaded_by',
  'updated_by_name',(select p.full_name from public.profiles p where p.id::text=o.user_metadata->>'uploaded_by'),
  'sha256',o.user_metadata->>'sha256')
 from storage.objects o where o.bucket_id='pdi-gerencia-cartoes-teste'and o.name='previsao/atual.bin'and o.archived_at is null and not o.is_delete_marker
$$;
revoke all on function pdi_management_test_private.file_info()from public,anon,authenticated;

create function pdi_management_test_private.upload_allowed(meta jsonb)returns boolean
language plpgsql stable security definer set search_path=pg_catalog as $$
declare bytes numeric;begin
 if not pdi_management_test_private.allowed()or jsonb_typeof(meta)is distinct from'object'then return false;end if;
 if exists(select 1 from jsonb_object_keys(meta)k where k not in('original_name','file_size','sha256','uploaded_by','upload_token'))then return false;end if;
 if jsonb_typeof(meta->'original_name')is distinct from'string'or length(meta->>'original_name')not between 1 and 200
  or lower(meta->>'original_name')!~'\.(xls|xlsx)$'or(meta->>'original_name')~'[/\\]'then return false;end if;
 if jsonb_typeof(meta->'file_size')is distinct from'number'then return false;end if;
 begin bytes:=(meta->>'file_size')::numeric;exception when invalid_text_representation or numeric_value_out_of_range then return false;end;
 if bytes::text in('NaN','Infinity','-Infinity')or bytes<=0 or bytes>6291456 or scale(bytes)>0 then return false;end if;
 if jsonb_typeof(meta->'sha256')is distinct from'string'or(meta->>'sha256')!~'^[a-f0-9]{64}$'
  or meta->>'uploaded_by'is distinct from auth.uid()::text then return false;end if;
 return exists(select 1 from pdi_management_test_private.upload_lease l where l.singleton and l.actor_id=auth.uid()and l.token::text=meta->>'upload_token'and l.expires_at>statement_timestamp());
end$$;
revoke all on function pdi_management_test_private.upload_allowed(jsonb)from public;
grant execute on function pdi_management_test_private.upload_allowed(jsonb)to anon,authenticated;

-- Configuração inicial de bucket; nenhum objeto/conteúdo é inserido por SQL.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types,versioning_status)
values('pdi-gerencia-cartoes-teste','pdi-gerencia-cartoes-teste',false,6291456,
 array['application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/octet-stream'],'DISABLED');

-- Há políticas globais permissivas no projeto. O gate RESTRICTIVE também vale
-- para elas, inclusive quando um outro usuário possui acesso master no PDI.
create policy gerencia_test_object_guard on storage.objects as restrictive for all to public
using(bucket_id<>'pdi-gerencia-cartoes-teste'or(name='previsao/atual.bin'and pdi_management_test_private.allowed()))
with check(bucket_id<>'pdi-gerencia-cartoes-teste'or(name='previsao/atual.bin'and pdi_management_test_private.upload_allowed(user_metadata)));
create policy gerencia_test_no_delete on storage.objects as restrictive for delete to public
using(bucket_id<>'pdi-gerencia-cartoes-teste');
create policy gerencia_test_read on storage.objects for select to authenticated
using(bucket_id='pdi-gerencia-cartoes-teste'and name='previsao/atual.bin'and pdi_management_test_private.allowed());
create policy gerencia_test_insert on storage.objects for insert to authenticated
with check(bucket_id='pdi-gerencia-cartoes-teste'and name='previsao/atual.bin'and pdi_management_test_private.upload_allowed(user_metadata));
create policy gerencia_test_update on storage.objects for update to authenticated
using(bucket_id='pdi-gerencia-cartoes-teste'and name='previsao/atual.bin'and pdi_management_test_private.allowed())
with check(bucket_id='pdi-gerencia-cartoes-teste'and name='previsao/atual.bin'and pdi_management_test_private.upload_allowed(user_metadata));

create function pdi_management_test_private.management_context()returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if not pdi_management_test_private.allowed()then return jsonb_build_object('allowed',false);end if;
 return jsonb_build_object('allowed',true,'bucket','pdi-gerencia-cartoes-teste','path','previsao/atual.bin','max_bytes',6291456,
  'file',pdi_management_test_private.file_info(),
  'busy_until',(select l.expires_at from pdi_management_test_private.upload_lease l where l.singleton and l.token is not null and l.expires_at>statement_timestamp()));
end$$;
revoke all on function pdi_management_test_private.management_context()from public,anon;
grant execute on function pdi_management_test_private.management_context()to authenticated;
create function public.pdi_management_context()returns jsonb language sql stable security invoker set search_path=pg_catalog as $$select pdi_management_test_private.management_context()$$;
revoke all on function public.pdi_management_context()from public,anon;
grant execute on function public.pdi_management_context()to authenticated;

create function pdi_management_test_private.upload_begin(p_expected_revision text default null)returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare l pdi_management_test_private.upload_lease%rowtype;info jsonb;new_token uuid:=gen_random_uuid();begin
 if not pdi_management_test_private.allowed()then raise exception 'Seu acesso não está autorizado para Gerência.'using errcode='42501';end if;
 select *into l from pdi_management_test_private.upload_lease where singleton for update;
 if l.token is not null and l.expires_at>clock_timestamp()then raise exception 'Outra substituição está em andamento. Aguarde a conclusão e atualize os dados.'using errcode='40001';end if;
 info:=pdi_management_test_private.file_info();
 if(info->>'revision')is distinct from p_expected_revision then raise exception 'A planilha foi atualizada por outra pessoa. Atualize os dados antes de substituí-la.'using errcode='40001';end if;
 update pdi_management_test_private.upload_lease set token=new_token,actor_id=auth.uid(),expires_at=clock_timestamp()+interval'5 minutes',base_revision=p_expected_revision where singleton;
 return jsonb_build_object('token',new_token,'expires_at',clock_timestamp()+interval'5 minutes','bucket','pdi-gerencia-cartoes-teste','path','previsao/atual.bin');
end$$;
revoke all on function pdi_management_test_private.upload_begin(text)from public,anon;
grant execute on function pdi_management_test_private.upload_begin(text)to authenticated;
create function public.pdi_management_upload_begin(p_expected_revision text default null)returns jsonb language sql security invoker set search_path=pg_catalog as $$select pdi_management_test_private.upload_begin(p_expected_revision)$$;
revoke all on function public.pdi_management_upload_begin(text)from public,anon;
grant execute on function public.pdi_management_upload_begin(text)to authenticated;

create function pdi_management_test_private.upload_finish(p_token uuid,p_succeeded boolean default true)returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare l pdi_management_test_private.upload_lease%rowtype;info jsonb;saved boolean;begin
 if not pdi_management_test_private.allowed()then raise exception 'Seu acesso não está autorizado para Gerência.'using errcode='42501';end if;
 if p_token is null then raise exception 'Reserva de envio inválida.'using errcode='22023';end if;
 if exists(select 1 from pdi_management_test_private.file_events e where e.upload_token=p_token and e.actor_id=auth.uid())then
  return jsonb_build_object('saved',true,'already_finished',true,'file',pdi_management_test_private.file_info());
 end if;
 select *into l from pdi_management_test_private.upload_lease where singleton for update;
 if l.token is distinct from p_token or l.actor_id is distinct from auth.uid()then raise exception 'A reserva de envio mudou. Atualize os dados antes de tentar novamente.'using errcode='40001';end if;
 saved:=exists(select 1 from storage.objects o where o.bucket_id='pdi-gerencia-cartoes-teste'and o.name='previsao/atual.bin'and o.archived_at is null and not o.is_delete_marker and o.user_metadata->>'upload_token'=p_token::text and o.user_metadata->>'uploaded_by'=auth.uid()::text);
 info:=pdi_management_test_private.file_info();
 if p_succeeded and not saved then raise exception 'O arquivo enviado ainda não foi confirmado. Atualize os dados para conferir.'using errcode='40001';end if;
 if saved then
  insert into pdi_management_test_private.file_events(upload_token,actor_id,actor_name_snapshot,action,object_revision,original_name,file_bytes,sha256)
  values(p_token,auth.uid(),(select p.full_name from public.profiles p where p.id=auth.uid()),'FILE_REPLACED',info->>'revision',info->>'original_name',(info->>'size')::bigint,info->>'sha256');
 end if;
 update pdi_management_test_private.upload_lease set token=null,actor_id=null,expires_at=null,base_revision=null where singleton;
 return jsonb_build_object('saved',saved,'already_finished',false,'file',info);
end$$;
revoke all on function pdi_management_test_private.upload_finish(uuid,boolean)from public,anon;
grant execute on function pdi_management_test_private.upload_finish(uuid,boolean)to authenticated;
create function public.pdi_management_upload_finish(p_token uuid,p_succeeded boolean default true)returns jsonb language sql security invoker set search_path=pg_catalog as $$select pdi_management_test_private.upload_finish(p_token,p_succeeded)$$;
revoke all on function public.pdi_management_upload_finish(uuid,boolean)from public,anon;
grant execute on function public.pdi_management_upload_finish(uuid,boolean)to authenticated;
notify pgrst,'reload schema';
