-- Preserva a assinatura, o controle de acesso e todas as regras de movimentação.
DO $migration$
DECLARE
  fn regprocedure := 'pdi_performance_private.guard_logistics_record()'::regprocedure;
  ddl text := pg_get_functiondef(fn);
  anchor text := $src$order_clean:=jsonb_build_object('order_number',order_code);$src$;
  allowed text := $src$k not in('order_number','invoice_number','order_value_cents')$src$;
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=fn) <> 'f0d0166ad65ec974aeebe117cacb8db7'
    OR strpos(ddl,anchor)=0 OR strpos(ddl,allowed)=0 THEN
    RAISE EXCEPTION 'A validação de pedidos mudou. Revisar antes de aplicar.';
  END IF;
  ddl := replace(ddl,allowed,$src$k not in('order_number','invoice_number','order_value_cents','order_type')$src$);
  ddl := replace(ddl,anchor,anchor || $src$
    if order_item ? 'order_type' then
      if jsonb_typeof(order_item->'order_type') is distinct from 'string'
         or order_item->>'order_type' not in ('vidro','ferragem','esquadria','acessorio','outro') then
        raise exception 'Tipo de pedido inválido.' using errcode='22023';
      end if;
      order_clean:=order_clean||jsonb_build_object('order_type',order_item->>'order_type');
    elsif tg_op='INSERT' then
      order_clean:=order_clean||jsonb_build_object('order_type','vidro');
    else
      -- Uma tela antiga não deve apagar classificações ao corrigir a viagem.
      order_clean:=order_clean||coalesce((
        select jsonb_build_object('order_type',o->>'order_type')
        from jsonb_array_elements(case when jsonb_typeof(old.data->'orders')='array'
          then old.data->'orders' else '[]'::jsonb end) o
        where o->>'order_number'=order_code and o ? 'order_type' limit 1
      ),'{}'::jsonb);
    end if;$src$);
  EXECUTE ddl;
END
$migration$;
