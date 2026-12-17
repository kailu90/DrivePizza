-- ============================================================
-- RLS — Módulo Barrios
-- Tablas: barrios_domicilio, barrios_log
--
-- Permisos por rol:
--   admin, callcenter-admin → CRUD completo en todas las sedes
--   callcenter              → solo SELECT (consulta)
--   pizzeria                → CRUD solo en su propia sede
--
-- INSTRUCCIONES:
--   1. Verificar primero los nombres de políticas existentes:
--      SELECT policyname FROM pg_policies WHERE tablename IN
--      ('barrios_domicilio','barrios_log');
--   2. Ajustar los DROP POLICY si hay nombres distintos.
--   3. Ejecutar en Supabase SQL Editor.
-- ============================================================

BEGIN;

-- ============================================================
-- 1. barrios_domicilio
-- ============================================================

ALTER TABLE barrios_domicilio ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "barrios_dom_select" ON barrios_domicilio;
DROP POLICY IF EXISTS "barrios_dom_insert" ON barrios_domicilio;
DROP POLICY IF EXISTS "barrios_dom_update" ON barrios_domicilio;
DROP POLICY IF EXISTS "barrios_dom_delete" ON barrios_domicilio;

-- SELECT: admin/callcenter-admin ven todo; callcenter y pizzeria ven su sede
CREATE POLICY "barrios_dom_select"
    ON barrios_domicilio FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'callcenter-admin', 'callcenter')
                  OR (u.rol = 'pizzeria' AND barrios_domicilio.sede = u.sede)
              )
        )
    );

-- INSERT: admin/callcenter-admin en cualquier sede; pizzeria solo en la suya
CREATE POLICY "barrios_dom_insert"
    ON barrios_domicilio FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'callcenter-admin')
                  OR (u.rol = 'pizzeria' AND barrios_domicilio.sede = u.sede)
              )
        )
    );

-- UPDATE: admin/callcenter-admin en cualquier sede; pizzeria solo en la suya
CREATE POLICY "barrios_dom_update"
    ON barrios_domicilio FOR UPDATE
    USING (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'callcenter-admin')
                  OR (u.rol = 'pizzeria' AND barrios_domicilio.sede = u.sede)
              )
        )
    );

-- DELETE: admin/callcenter-admin en cualquier sede; pizzeria solo en la suya
CREATE POLICY "barrios_dom_delete"
    ON barrios_domicilio FOR DELETE
    USING (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'callcenter-admin')
                  OR (u.rol = 'pizzeria' AND barrios_domicilio.sede = u.sede)
              )
        )
    );


-- ============================================================
-- 2. barrios_log
-- ============================================================

ALTER TABLE barrios_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "barrios_log_select" ON barrios_log;
DROP POLICY IF EXISTS "barrios_log_insert" ON barrios_log;
DROP POLICY IF EXISTS "barrios_log_update" ON barrios_log;
DROP POLICY IF EXISTS "barrios_log_delete" ON barrios_log;

-- SELECT: admin/callcenter-admin ven todo; callcenter y pizzeria ven su sede
CREATE POLICY "barrios_log_select"
    ON barrios_log FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'callcenter-admin', 'callcenter')
                  OR (u.rol = 'pizzeria' AND barrios_log.sede = u.sede)
              )
        )
    );

-- INSERT: el log lo escribe el backend/JS al hacer cambios —
--         mismos permisos que las operaciones de barrios_domicilio
CREATE POLICY "barrios_log_insert"
    ON barrios_log FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM usuarios u
            WHERE u.id = auth.uid()
              AND (
                  u.rol IN ('admin', 'callcenter-admin')
                  OR (u.rol = 'pizzeria' AND barrios_log.sede = u.sede)
              )
        )
    );

-- UPDATE: solo admin (corrección de errores)
CREATE POLICY "barrios_log_update"
    ON barrios_log FOR UPDATE
    USING (
        (SELECT rol FROM usuarios WHERE id = auth.uid()) = 'admin'
    );

-- DELETE: solo admin
CREATE POLICY "barrios_log_delete"
    ON barrios_log FOR DELETE
    USING (
        (SELECT rol FROM usuarios WHERE id = auth.uid()) = 'admin'
    );


COMMIT;

-- ============================================================
-- VERIFICACIÓN (ejecutar por separado después del COMMIT)
-- ============================================================
/*
SELECT tablename, policyname, cmd, roles, qual
FROM pg_policies
WHERE tablename IN ('barrios_domicilio', 'barrios_log')
ORDER BY tablename, cmd;
*/
