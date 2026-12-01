create table if not exists public.orders (
 id bigint generated always as identity primary key,
 request_key uuid unique not null,
 created_at timestamptz not null default now(),
 customer_name text not null, phone text not null, email text,
 method text not null check(method in ('pickup','delivery')), address text,
 preferred_date date, notes text,
 quantities integer[] not null,
 subtotal_cents integer not null,
 status text not null default 'Pending' check(status in ('Pending','Confirmed','Preparing','Ready','Delivered','Cancelled')),
 paid boolean not null default false
);
alter table public.orders enable row level security;
revoke all on public.orders from anon, authenticated;
create or replace function public.create_order(p_key uuid,p_name text,p_phone text,p_email text,p_method text,p_address text,p_date date,p_notes text,p_quantities integer[]) returns jsonb language plpgsql set search_path=public as $$
declare n integer; order_id bigint; inserted boolean;
begin
 if cardinality(p_quantities) is distinct from 5 or exists(select 1 from unnest(p_quantities) x where x is null or x<0 or x>500) then raise exception 'Invalid quantities'; end if;
 select sum(x) into n from unnest(p_quantities) x;
 if n<10 then raise exception 'Minimum 10'; end if;
 insert into public.orders(request_key,customer_name,phone,email,method,address,preferred_date,notes,quantities,subtotal_cents) values(p_key,p_name,p_phone,p_email,p_method,p_address,p_date,p_notes,p_quantities,n*350) on conflict(request_key) do nothing returning id into order_id;
 inserted := order_id is not null;
 if not inserted then select id into order_id from public.orders where request_key=p_key; end if;
 return jsonb_build_object('id',order_id,'created',inserted);
end;$$;
revoke all on function public.create_order(uuid,text,text,text,text,text,date,text,integer[]) from public,anon,authenticated;
grant execute on function public.create_order(uuid,text,text,text,text,text,date,text,integer[]) to service_role;
