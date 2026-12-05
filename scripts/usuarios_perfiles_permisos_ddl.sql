BEGIN;

-- El personal se aprueba directamente en Supabase. El registro web solo crea
-- perfiles pendientes, incluso cuando Auth todavía no devuelve una sesión.
DROP POLICY IF EXISTS usuarios_insert_own ON public.usuarios;
DROP POLICY IF EXISTS usuarios_update_own ON public.usuarios;

CREATE POLICY usuarios_insert_own
    ON public.usuarios
    FOR INSERT TO anon, authenticated
    WITH CHECK (
        rol = 'pending'
        AND active IS FALSE
        AND status = 'pending'
        AND (current_user = 'anon' OR id = auth.uid())
    );

REVOKE UPDATE, DELETE ON public.usuarios FROM anon, authenticated;

COMMIT;
