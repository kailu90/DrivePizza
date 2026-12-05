BEGIN;

CREATE OR REPLACE FUNCTION public.fid_rol_callcenter()
RETURNS text
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
    SELECT usuario.rol::text
    FROM public.usuarios AS usuario
    WHERE usuario.id = (SELECT auth.uid())
      AND usuario.active
      AND usuario.rol = 'admin';
$$;

-- Clientes de CallCenter conserva la consulta de movimientos en su ficha de puntos.
ALTER POLICY fid_movimientos_lectura_callcenter ON public.fid_movimientos
    USING (
        EXISTS (
            SELECT 1
            FROM public.usuarios AS usuario
            WHERE usuario.id = (SELECT auth.uid())
              AND usuario.active
              AND usuario.rol IN ('callcenter', 'callcenter-admin', 'admin')
        )
    );

COMMIT;
