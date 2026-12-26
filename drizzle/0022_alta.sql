-- El alta de locales se hace desde la web; quién puede hacerla lo decide la aplicación (PLATFORM_ADMINS)
grant insert on "venue" to golf_app;
--> statement-breakpoint
-- Solo se puede crear el local que la transacción ha declarado como suyo
create policy tenant_insert on "venue" for insert with check (id = nullif(current_setting('app.venue_id', true), '')::uuid);
