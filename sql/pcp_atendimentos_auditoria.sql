CREATE OR REPLACE FUNCTION pdi_performance_private.audit_pcp_waste()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare d public.pdi_pcp_daily%rowtype;a public.profiles%rowtype;meta jsonb;before_row jsonb;begin
 select *into a from public.profiles where id=auth.uid();meta:=jsonb_build_object('work_date',new.work_date,'pcp_name_snapshot',new.pcp_name_snapshot,'pending_daily',not exists(select 1 from public.pdi_pcp_daily daily_row where daily_row.pcp_id=new.pcp_id and daily_row.work_date=new.work_date and not daily_row.is_deleted));
 before_row:=case when tg_op='UPDATE'then to_jsonb(old)else null end;
 if new.entry_id is null then perform pdi_performance_private.record_event('pcp_m2','desperdicio',case when tg_op='INSERT'then'PCP_WASTE_CREATED'else'PCP_WASTE_UPDATED'end,new.pcp_id,before_row,to_jsonb(new)||meta,new.reason);
 else
 select *into d from public.pdi_pcp_daily where id=new.entry_id;
 insert into public.pdi_performance_audit(entry_id,pcp_id,sector_snapshot,module_key,action,actor_id,actor_name,actor_role,database_actor,reason,before_data,after_data,area_key_snapshot,access_level_snapshot)
 values(d.id,new.pcp_id,new.sector_snapshot,'pcp_waste',tg_op,auth.uid(),a.full_name,a.role,session_user||'/'||coalesce(current_setting('role',true),'none'),new.reason,before_row,to_jsonb(new)||meta,'producao',pdi_performance_private.module_level('pcp_m2'));
 end if;return new;
end$function$;
