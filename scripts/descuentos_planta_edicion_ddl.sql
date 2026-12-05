BEGIN;

GRANT UPDATE (nombre, porcentaje, descripcion)
    ON public.descuentos_planta TO authenticated;

CREATE POLICY descuentos_planta_edicion
    ON public.descuentos_planta FOR UPDATE TO authenticated
    USING (
        activo AND EXISTS (
            SELECT 1 FROM public.usuarios AS usuario
            WHERE usuario.id = (SELECT auth.uid())
              AND usuario.active
              AND usuario.rol IN ('admin', 'planta-admin')
        )
    );

COMMIT;
