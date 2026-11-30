-- ============================================================
-- Drive Pizza — Políticas RLS para panel admin de Fidelización
-- Permite acceso anon a las tablas fid_ (Planta usa clave anon)
-- La seguridad de acceso la provee Firebase Auth en la UI de Planta
-- Ejecutar en: Supabase SQL Editor
-- ============================================================

-- fid_config: lectura y escritura libre (no contiene datos personales)
ALTER TABLE fid_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "fid_config_open" ON fid_config
  TO anon, authenticated USING (true) WITH CHECK (true);

-- fid_premios: reemplazar la política solo-activos por lectura total
DROP POLICY IF EXISTS "pc_public_select" ON fid_premios;
CREATE POLICY "fid_premios_read_all" ON fid_premios
  FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "fid_premios_write" ON fid_premios
  FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- fid_redempciones: anon puede leer todas y actualizar estado
CREATE POLICY "fid_redempciones_admin_read" ON fid_redempciones
  FOR SELECT TO anon USING (true);
CREATE POLICY "fid_redempciones_admin_update" ON fid_redempciones
  FOR UPDATE TO anon USING (true) WITH CHECK (true);

-- fid_movimientos: anon puede leer todos e insertar bonos/ajustes
CREATE POLICY "fid_movimientos_admin_read" ON fid_movimientos
  FOR SELECT TO anon USING (true);
CREATE POLICY "fid_movimientos_admin_insert" ON fid_movimientos
  FOR INSERT TO anon WITH CHECK (tipo IN ('bono', 'ajuste'));

-- fid_cupones: lectura y escritura total para admin
DROP POLICY IF EXISTS "cup_public_select" ON fid_cupones;
CREATE POLICY "fid_cupones_open" ON fid_cupones
  TO anon, authenticated USING (true) WITH CHECK (true);

-- Verificación
SELECT schemaname, tablename, policyname, roles
FROM pg_policies
WHERE tablename IN ('fid_config','fid_premios','fid_redempciones','fid_movimientos','fid_cupones')
ORDER BY tablename, policyname;
