BEGIN;

ALTER TABLE public.descuentos_planta
    ADD COLUMN nombre text,
    ADD COLUMN descripcion text,
    ADD CONSTRAINT descuentos_planta_nombre_valido
        CHECK (nombre IS NULL OR char_length(btrim(nombre)) BETWEEN 1 AND 100),
    ADD CONSTRAINT descuentos_planta_descripcion_valida
        CHECK (descripcion IS NULL OR char_length(descripcion) <= 500);

GRANT INSERT (producto_id, porcentaje, nombre, descripcion)
    ON public.descuentos_planta TO authenticated;

CREATE POLICY descuentos_planta_creacion
    ON public.descuentos_planta FOR INSERT TO authenticated
    WITH CHECK (
        activo AND nombre IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.usuarios AS usuario
            WHERE usuario.id = (SELECT auth.uid())
              AND usuario.active
              AND usuario.rol IN ('admin', 'planta-admin')
        )
        AND EXISTS (
            SELECT 1
            FROM public.productos AS producto
            WHERE producto.id = descuentos_planta.producto_id
              AND producto.active IS DISTINCT FROM false
        )
    );

COMMIT;
