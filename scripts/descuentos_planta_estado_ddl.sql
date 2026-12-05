BEGIN;

GRANT UPDATE (nombre, porcentaje, descripcion, activo)
    ON public.descuentos_planta TO authenticated;

DROP POLICY IF EXISTS descuentos_planta_edicion ON public.descuentos_planta;
CREATE POLICY descuentos_planta_edicion
    ON public.descuentos_planta FOR UPDATE TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.usuarios AS usuario
            WHERE usuario.id = (SELECT auth.uid())
              AND usuario.active
              AND usuario.rol IN ('admin', 'planta-admin')
        )
    );

DROP POLICY IF EXISTS descuentos_planta_lectura_inactivos_admin ON public.descuentos_planta;
CREATE POLICY descuentos_planta_lectura_inactivos_admin
    ON public.descuentos_planta FOR SELECT TO authenticated
    USING (
        NOT activo AND EXISTS (
            SELECT 1 FROM public.usuarios AS usuario
            WHERE usuario.id = (SELECT auth.uid())
              AND usuario.active
              AND usuario.rol IN ('admin', 'planta-admin')
        )
    );

COMMIT;
