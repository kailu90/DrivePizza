-- ============================================================
--  PASO 1 de 5 — DDL inicial
--  Fecha: 2026-09-23
--
--  SEGURO: solo ADD COLUMN + INDEX.
--  Sin UNIQUE constraint (Fase 2 futura).
--  Sin UPDATE de históricos (Paso 2 — backfill Node.js).
--  Sin DELETE ni fusiones (Fase 2 futura).
--
--  Ejecutar ANTES del backfill y ANTES del deploy del frontend.
-- ============================================================

-- 1. Columna de deduplicación
ALTER TABLE direcciones_cliente
  ADD COLUMN IF NOT EXISTS direccion_normalizada text;

-- 2. Índice compuesto: acelera la consulta de dedup en upsertCliente()
--    y futuras búsquedas por cliente + dirección normalizada
CREATE INDEX IF NOT EXISTS idx_dir_cliente_norm
  ON direcciones_cliente (cliente_id, direccion_normalizada);

-- ── Verificación (ejecutar por separado, no modifica nada) ──
-- SELECT column_name, data_type
--   FROM information_schema.columns
--  WHERE table_name = 'direcciones_cliente'
--    AND column_name = 'direccion_normalizada';
--
-- SELECT indexname, indexdef
--   FROM pg_indexes
--  WHERE tablename = 'direcciones_cliente'
--    AND indexname = 'idx_dir_cliente_norm';
