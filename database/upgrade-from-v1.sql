-- Upgrade from the shelter/admin version to the community version.
--
-- WARNING: this deletes all app data (profiles, pets, applications, care
-- records and logs). It is meant for a project that only holds sample data.
--
-- Steps, in the Supabase dashboard → SQL Editor:
--   1. Run this file.
--   2. Run database/schema.sql.
-- Then, on your computer: npm run reset-data
-- (that also removes the old login accounts and reloads the sample data).

drop table if exists public.reports      cascade;
drop table if exists public.care_logs    cascade;
drop table if exists public.applications cascade;
drop table if exists public.pets         cascade;
drop table if exists public.logs         cascade;
drop table if exists public.profiles     cascade;
