-- Keep each listing active and preserve its original market data. Match the
-- instrument description, never a final ticker letter or an issuer name alone.
create or replace function public.listing_instrument(label text, supplied text)
returns text language sql immutable parallel safe set search_path = pg_catalog as $$
 select case
   when supplied is distinct from 'stock' then supplied
   when label ~* '\mwarrants?\s*$' then 'warrant'
   when label ~* '\mrights?(\s+that convert\M.*)?\s*$' then 'right'
   when label ~* '\munits?(,?\s+representing\M.*|\s+of beneficial interest)?\s*$' then
     case
       when label ~* '\m(acquisition|spac|merger)\M' then 'acquisition_unit'
       when label ~* 'L\.P\.|\m(LP|partnership)\M' then 'partnership_unit'
       when label ~* '\mtrust\M' then 'trust_unit'
       when label ~* '\m(corporate|equity) units?\s*$' then 'equity_unit'
       else 'unit' end
   else supplied end
$$;
create or replace function public.set_listing_instrument()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  new.asset_type := public.listing_instrument(new.name,new.asset_type);
  return new;
end $$;
drop trigger if exists classify_listing_instrument on public.securities_universe;
create trigger classify_listing_instrument before insert or update of name,asset_type
on public.securities_universe for each row execute function public.set_listing_instrument();

update public.securities_universe
set asset_type=public.listing_instrument(name,asset_type)
where asset_type='stock' and public.listing_instrument(name,asset_type)<>'stock';
