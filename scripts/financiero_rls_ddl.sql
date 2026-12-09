-- ============================================================
-- RLS — Módulo Financiero
-- Tablas: caja_movimientos, caja_entregas_efectivo,
--         sede_caja_cierres, sede_caja_egresos
--
-- INSTRUCCIONES:
--   1. Verificar primero los nombres de políticas existentes:
--      SELECT policyname FROM pg_policies WHERE tablename IN
--      ('caja_movimientos','caja_entregas_efectivo',
--       'sede_caja_cierres','sede_caja_egresos');
--   2. Ajustar los DROP POLICY si hay nombres distintos.
--   3. Ejecutar en Supabase SQL Editor.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. caja_movimientos
-- ============================================================

ALTER TABLE caja_movimientos ENABLE ROW LEVEL SECURITY;

-- Limpiar políticas anteriores (ajustar nombres si difieren)
DROP POLICY IF EXISTS "caja_mov_select"           ON caja_movimientos;
DROP POLICY IF EXISTS "caja_mov_insert"           ON caja_movimientos;
DROP POLICY IF EXISTS "caja_mov_update"           ON caja_movimientos;
DROP POLICY IF EXISTS "caja_mov_delete"           ON caja_movimientos;
-- Nombres alternativos usados en versiones previas:
DROP POLICY IF EXISTS "planta lee caja"           ON caja_movimientos;
DROP POLICY IF EXISTS "planta escribe caja"       ON caja_movimientos;
DROP POLICY IF EXISTS "planta actualiza caja"     ON caja_movimientos;
DROP POLICY IF EXISTS "planta-admin elimina caja" ON caja_movimientos;
DROP POLICY IF EXISTS "pedidos_callcenter_all"    ON caja_movimientos;

-- SELECT: solo planta-admin y admin ven datos financieros
CREATE POLICY "caja_mov_select"
    ON caja_movimientos FOR SELECT
    USING (
        (SELECT rol FROM usuarios WHERE id = auth.uid())
        IN ('planta-admin', 'admin')
    );

-- INSERT: planta también necesita crear egresos desde recepcionMercancia
CREATE POLICY "caja_mov_insert"
    ON caja_movimientos FOR INSERT
    WITH CHECK (
        (SELECT rol FROM usuarios WHERE id = auth.uid())
        IN ('planta', 'planta-admin', 'admin')
    );

-- UPDATE: planta solo puede actualizar filas ligadas a una recepcion (recepcionMercancia)
CREATE POLICY "caja_mov_update"
    ON caja_movimientos FOR UPDATE
    USING (
        (SELECT rol FROM usuarios WHERE id = auth.uid()) IN ('planta-admin', 'admin')
        OR (
            (SELECT rol FROM usuarios WHERE id = auth.uid()) = 'planta'
            AND recepcion_id IS NOT NULL
        )
    );

-- DELETE: solo planta-admin y admin
CREATE POLICY "caja_mov_delete"
    ON caja_movimientos FOR DELETE
    USING (
        (SELECT rol FROM usuarios WHERE id = auth.uid())
        IN ('planta-admin', 'admin')
    );


-- ============================================================
-- 2. caja_entregas_efectivo
-- ============================================================

ALTER TABLE caja_entregas_efectivo ENABLE ROW LEVEL SECURITY;

-- Limpiar políticas anteriores (el script fin_entregas_efectivo.sql
-- las creó incluyendo 'planta' — se reemplazan aquí)
DROP POLICY IF EXISTS "planta lee entregas"          ON caja_entregas_efectivo;
DROP POLICY IF EXISTS "planta escribe entregas"      ON caja_entregas_efectivo;
DROP POLICY IF EXISTS "planta actualiza entregas"    ON caja_entregas_efectivo;
DROP POLICY IF EXISTS "planta-admin elimina entregas" ON caja_entregas_efectivo;
DROP POLICY IF EXISTS "entregas_select"              ON caja_entregas_efectivo;
DROP POLICY IF EXISTS "entregas_insert"              ON caja_entregas_efectivo;
DROP POLICY IF EXISTS "entregas_update"              ON caja_entregas_efectivo;
DROP POLICY IF EXISTS "entregas_delete"              ON caja_entregas_efectivo;

-- Solo planta-admin y admin gestionan entregas de efectivo
CREATE POLICY "entregas_select"
    ON caja_entregas_efectivo FOR SELECT
    USING (
        (SELECT rol FROM usuarios WHERE id = auth.uid())
        IN ('planta-admin', 'admin')
    );

CREATE POLICY "entregas_insert"
    ON caja_entregas_efectivo FOR INSERT
    WITH CHECK (
        (SELECT rol FROM usuarios WHERE id = auth.uid())
        IN ('planta-admin', 'admin')
    );

CREATE POLICY "entregas_update"
    ON caja_entregas_efectivo FOR UPDATE
    USING (
        (SELECT rol FROM usuarios WHERE id = auth.uid())
        IN ('planta-admin', 'admin')
    );

CREATE POLICY "entregas_delete"
    ON caja_entregas_efectivo FOR DELETE
    USING (
        (SELECT rol FROM usuarios WHERE id = auth.uid())
        IN ('planta-admin', 'admin')
    );


-- ============================================================
-- 3. sede_caja_cierres
-- ============================================================

ALTER TABLE sede_caja_cierres ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cierres_select" ON sede_caja_cierres;
DROP POLICY IF EXISTS "cierres_insert" ON sede_caja_cierres;
DROP POLICY IF EXISTS "cierres_update" ON sede_caja_cierres;
DROP POLICY IF EXISTS "cierres_delete" ON sede_caja_cierres;

-- Helper inline: obtiene la sede efectiva del usuario autenticado.
-- admin / planta-admin → NULL (acceso total, la condición devuelve true)
-- pizzeria → usuarios.sede
-- admin-{sede} → substr del rol
CREATE POLICY "cierres_select"
    ON sede_caja_cierres FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'planta-admin')
                  OR (u.rol = 'pizzeria'  AND sede_caja_cierres.sede = u.sede)
                  OR (u.rol LIKE 'admin-%' AND sede_caja_cierres.sede = replace(u.rol, 'admin-', ''))
              )
        )
    );

CREATE POLICY "cierres_insert"
    ON sede_caja_cierres FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'planta-admin')
                  OR (u.rol = 'pizzeria'  AND sede_caja_cierres.sede = u.sede)
                  OR (u.rol LIKE 'admin-%' AND sede_caja_cierres.sede = replace(u.rol, 'admin-', ''))
              )
        )
    );

CREATE POLICY "cierres_update"
    ON sede_caja_cierres FOR UPDATE
    USING (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'planta-admin')
                  OR (u.rol = 'pizzeria'  AND sede_caja_cierres.sede = u.sede)
                  OR (u.rol LIKE 'admin-%' AND sede_caja_cierres.sede = replace(u.rol, 'admin-', ''))
              )
        )
    );

CREATE POLICY "cierres_delete"
    ON sede_caja_cierres FOR DELETE
    USING (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'planta-admin')
                  OR (u.rol LIKE 'admin-%' AND sede_caja_cierres.sede = replace(u.rol, 'admin-', ''))
              )
        )
    );


-- ============================================================
-- 4. sede_caja_egresos
-- ============================================================

ALTER TABLE sede_caja_egresos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "egresos_sede_select" ON sede_caja_egresos;
DROP POLICY IF EXISTS "egresos_sede_insert" ON sede_caja_egresos;
DROP POLICY IF EXISTS "egresos_sede_update" ON sede_caja_egresos;
DROP POLICY IF EXISTS "egresos_sede_delete" ON sede_caja_egresos;

CREATE POLICY "egresos_sede_select"
    ON sede_caja_egresos FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'planta-admin')
                  OR (u.rol = 'pizzeria'  AND sede_caja_egresos.sede = u.sede)
                  OR (u.rol LIKE 'admin-%' AND sede_caja_egresos.sede = replace(u.rol, 'admin-', ''))
              )
        )
    );

CREATE POLICY "egresos_sede_insert"
    ON sede_caja_egresos FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'planta-admin')
                  OR (u.rol = 'pizzeria'  AND sede_caja_egresos.sede = u.sede)
                  OR (u.rol LIKE 'admin-%' AND sede_caja_egresos.sede = replace(u.rol, 'admin-', ''))
              )
        )
    );

CREATE POLICY "egresos_sede_update"
    ON sede_caja_egresos FOR UPDATE
    USING (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'planta-admin')
                  OR (u.rol = 'pizzeria'  AND sede_caja_egresos.sede = u.sede)
                  OR (u.rol LIKE 'admin-%' AND sede_caja_egresos.sede = replace(u.rol, 'admin-', ''))
              )
        )
    );

CREATE POLICY "egresos_sede_delete"
    ON sede_caja_egresos FOR DELETE
    USING (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'planta-admin')
                  OR (u.rol = 'pizzeria'  AND sede_caja_egresos.sede = u.sede)
                  OR (u.rol LIKE 'admin-%' AND sede_caja_egresos.sede = replace(u.rol, 'admin-', ''))
              )
        )
    );


COMMIT;

-- ============================================================
-- VERIFICACIÓN (ejecutar por separado después del COMMIT)
-- ============================================================
/*
SELECT tablename, policyname, cmd, roles, qual
FROM pg_policies
WHERE tablename IN (
    'caja_movimientos',
    'caja_entregas_efectivo',
    'sede_caja_cierres',
    'sede_caja_egresos'
)
ORDER BY tablename, cmd;
*/
