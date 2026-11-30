-- ============================================================
-- Drive Pizza — RPC para dar/ajustar puntos manualmente (admin)
-- Atómica: inserta movimiento + actualiza clientes.puntos_saldo
-- Ejecutar en: Supabase SQL Editor
-- ============================================================

CREATE OR REPLACE FUNCTION fid_admin_dar_bono(
  p_telefono text,
  p_puntos   integer,
  p_motivo   text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cliente_id  uuid;
  v_saldo_prev  integer;
  v_nuevo_saldo integer;
  v_tipo        text;
BEGIN
  IF p_puntos = 0 THEN
    RAISE EXCEPTION 'Los puntos no pueden ser 0' USING ERRCODE = 'P0001';
  END IF;

  SELECT id, puntos_saldo INTO v_cliente_id, v_saldo_prev
  FROM clientes
  WHERE telefono = right(regexp_replace(p_telefono, '\D', '', 'g'), 10)
  LIMIT 1;

  IF v_cliente_id IS NULL THEN
    RAISE EXCEPTION 'No se encontró cliente con ese teléfono' USING ERRCODE = 'P0002';
  END IF;

  v_nuevo_saldo := GREATEST(0, v_saldo_prev + p_puntos);
  v_tipo        := CASE WHEN p_puntos > 0 THEN 'bono' ELSE 'ajuste' END;

  INSERT INTO fid_movimientos (cliente_id, tipo, puntos, descripcion, estado)
  VALUES (v_cliente_id, v_tipo, p_puntos, COALESCE(p_motivo, 'Ajuste manual'), 'confirmado');

  UPDATE clientes
  SET puntos_saldo = v_nuevo_saldo,
      nivel = CASE
        WHEN v_nuevo_saldo >= 5000 THEN 'platino'
        WHEN v_nuevo_saldo >= 2000 THEN 'oro'
        WHEN v_nuevo_saldo >= 500  THEN 'plata'
        ELSE 'bronce'
      END
  WHERE id = v_cliente_id;

  RETURN jsonb_build_object(
    'saldo_anterior', v_saldo_prev,
    'puntos_aplicados', p_puntos,
    'nuevo_saldo', v_nuevo_saldo
  );
END;
$$;

GRANT EXECUTE ON FUNCTION fid_admin_dar_bono(text, integer, text) TO anon, authenticated;

SELECT routine_name FROM information_schema.routines
WHERE routine_schema = 'public' AND routine_name = 'fid_admin_dar_bono';
