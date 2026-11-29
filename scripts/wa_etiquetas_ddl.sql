-- wa_etiquetas: etiqueta/bandeja por número de contacto WA
-- Permite segmentar contactos en: cliente | proveedor | mensajero | sede
-- Clave: phone (número sin @s.whatsapp.net, sin formato)

CREATE TABLE IF NOT EXISTS wa_etiquetas (
  phone       TEXT PRIMARY KEY,
  etiqueta    TEXT NOT NULL DEFAULT 'cliente'
                CHECK (etiqueta IN ('cliente', 'proveedor', 'mensajero', 'sede')),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RLS: solo usuarios autenticados leen/escriben
ALTER TABLE wa_etiquetas ENABLE ROW LEVEL SECURITY;

CREATE POLICY "wa_etiquetas_read"  ON wa_etiquetas FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "wa_etiquetas_write" ON wa_etiquetas FOR ALL    USING (auth.role() = 'authenticated');
