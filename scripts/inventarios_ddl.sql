-- ══════════════════════════════════════════════════════════════════
--  Toma de Inventario — DDL
--  Ejecutar una vez en Supabase SQL Editor
-- ══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS inventarios (
    id           bigserial    PRIMARY KEY,
    fecha_inicio timestamptz  NOT NULL DEFAULT now(),
    fecha_cierre timestamptz,
    usuario      text         NOT NULL,
    estado       text         NOT NULL DEFAULT 'en_progreso'
                 CHECK (estado IN ('en_progreso', 'cerrado', 'cancelado')),
    -- Array JSONB con snapshot de productos al iniciar + conteos del usuario
    -- Cada item: { productoId, productoNombre, categoria, unidad,
    --              stockSistema, stockFisico (null=no contado),
    --              diferencia (null=no contado), observacion }
    productos    jsonb        NOT NULL DEFAULT '[]',
    -- Resumen calculado al cerrar
    -- { totalProductos, contados, sinContar, conDiferencia, sinDiferencia, ajustesAplicados }
    resumen      jsonb
);

CREATE INDEX IF NOT EXISTS idx_inventarios_estado ON inventarios(estado);
CREATE INDEX IF NOT EXISTS idx_inventarios_fecha  ON inventarios(fecha_inicio DESC);
