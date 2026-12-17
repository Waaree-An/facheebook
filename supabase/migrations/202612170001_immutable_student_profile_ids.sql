-- Keep assigned student IDs server-generated and immutable for authenticated users.
-- Run after 202610190001_student_profiles_and_ids.sql.

create or replace function public.assign_facheebook_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  year_code text := to_char(now() at time zone 'UTC', 'YY');
  next_number integer;
begin
  if tg_op = 'UPDATE' then
    if new.facheebook_id is distinct from old.facheebook_id
      and old.facheebook_id is not null
      and btrim(old.facheebook_id) <> '' then
      raise exception 'FacheeBook IDs are immutable' using errcode = '22023';
    end if;

    if old.facheebook_id is not null and btrim(old.facheebook_id) <> '' then
      new.facheebook_id := old.facheebook_id;
      return new;
    end if;
  end if;

  insert into public.facheebook_id_counters (registration_year, last_number)
  values (year_code, 1)
  on conflict (registration_year)
  do update set last_number = public.facheebook_id_counters.last_number + 1
  returning last_number into next_number;

  new.facheebook_id := 'FU-' || year_code || lpad(next_number::text, 3, '0');
  return new;
end;
$$;

drop trigger if exists assign_facheebook_id_before_insert on public.profiles;
create trigger assign_facheebook_id_before_insert
before insert or update on public.profiles
for each row execute function public.assign_facheebook_id();
