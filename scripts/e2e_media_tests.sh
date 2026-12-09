#!/bin/bash
# ╔══════════════════════════════════════════════════════════════════╗
# ║  E2E Media Tests — WA Outbox persistente                        ║
# ║  Test 5: Imagen con sesión caída                                ║
# ║  Test 6: Audio con sesión caída (conversión OGG/Opus)           ║
# ║  Test 7: Storage temporalmente caído                             ║
# ╚══════════════════════════════════════════════════════════════════╝

NUM='573161111845'
DEST='573127410992'
API='http://localhost:3000'

psql_q() {
  docker exec supabase-db psql -U postgres -d postgres -t -A -c "$1" 2>&1
}

echo ''
echo '══════════════════════════════════════════════════'
echo ' Preparando archivos de prueba'
echo '══════════════════════════════════════════════════'

# Imagen de prueba: PNG 2x2 píxeles rojo (válido, mínimo tamaño)
python3 -c "
import base64, sys
# PNG 2x2 rojo generado con Python
data = base64.b64decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVQI12P4'
  'z8BQDwAEgAF/QualIQAAAABJRU5ErkJggg=='
)
open('/tmp/test_e2e.png', 'wb').write(data)
print('PNG creado:', len(data), 'bytes')
" || {
  # Fallback: PNG 1x1 estándar
  python3 -c "
import base64
data = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwADhQGAWjR9awAAAABJRU5ErkJggg==')
open('/tmp/test_e2e.png', 'wb').write(data)
print('PNG fallback:', len(data), 'bytes')
"
}

# Audio de prueba: 1s silencio OGG/Opus
ffmpeg -f lavfi -i anullsrc=r=48000:cl=mono -t 1 -c:a libopus -ar 48000 \
  /tmp/test_e2e.ogg -y 2>/dev/null
if [ -f /tmp/test_e2e.ogg ]; then
  echo "OGG creado: $(wc -c < /tmp/test_e2e.ogg) bytes"
else
  echo "ERROR: ffmpeg no pudo generar el audio de prueba"
fi

# ══════════════════════════════════════════════════════════════════
echo ''
echo '══════════════════════════════════════════════════'
echo ' TEST 5 — Imagen con sesión caída'
echo '══════════════════════════════════════════════════'

echo ''
echo '--- 5.1: Forzar sesión a conectando ---'
REC5=$(curl -s -X POST "${API}/wa/admin/sesiones/${NUM}/recrear-socket")
echo "recrearSocket: $REC5"
sleep 0.8

STATUS5=$(curl -s "${API}/wa/sesiones" | python3 -c "
import sys, json
for s in json.load(sys.stdin):
    if s['numero'] == '573161111845':
        print(s.get('status', '?'))
" 2>/dev/null)
echo "status 800ms tras recrear: $STATUS5"

if [ "$STATUS5" = "conectado" ]; then
  echo "AVISO: reconectó muy rápido, re-intentando recrear..."
  curl -s -X POST "${API}/wa/admin/sesiones/${NUM}/recrear-socket" > /dev/null
  sleep 0.8
  STATUS5=$(curl -s "${API}/wa/sesiones" | python3 -c "
import sys, json
for s in json.load(sys.stdin):
    if s['numero'] == '573161111845':
        print(s.get('status', '?'))
" 2>/dev/null)
  echo "status tras 2do recrear: $STATUS5"
fi

echo ''
echo '--- 5.2: Enviar imagen (debe quedar queued) ---'
IKEY5="e2e-img-$(date +%s)"
RESP5=$(curl -s -w '\n%{http_code}' -X POST "${API}/wa/mensajes/media" \
  -F "numero=${NUM}" \
  -F "destinatario=${DEST}" \
  -F "asesor=test_e2e" \
  -F "caption=Test imagen E2E" \
  -F "ikey=${IKEY5}" \
  -F "file=@/tmp/test_e2e.png;type=image/png")
BODY5=$(echo "$RESP5" | head -1)
CODE5=$(echo "$RESP5" | tail -1)
echo "HTTP $CODE5: $BODY5"

OID5=$(echo "$BODY5" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('outboxId','none'))" 2>/dev/null)
MID5=$(echo "$BODY5" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('messageId','none'))" 2>/dev/null)
echo "outboxId: $OID5 | messageId: $MID5"

if [ "$CODE5" != "202" ]; then
  echo "FAIL: se esperaba HTTP 202, recibido $CODE5"
fi

QUEUED5=$(echo "$BODY5" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('queued', False))" 2>/dev/null)
if [ "$QUEUED5" = "True" ]; then
  echo "OK: queued=true"
else
  echo "FAIL: queued no es true ($QUEUED5)"
fi

echo ''
echo '--- 5.3: Verificar wa_outbox inmediato ---'
sleep 1
ROW5=$(psql_q "SELECT id, outbox_status, tipo, storage_path, storage_url, mime FROM wa_outbox WHERE id=$OID5;")
echo "wa_outbox: $ROW5"

STATUS5_DB=$(echo "$ROW5" | cut -d'|' -f2 | tr -d ' ')
SPATH5=$(echo "$ROW5" | cut -d'|' -f4 | tr -d ' ')
SURL5=$(echo "$ROW5" | cut -d'|' -f5 | tr -d ' ')

[ "$STATUS5_DB" = "pending" ] && echo "OK: outbox_status=pending" || echo "FAIL: outbox_status=$STATUS5_DB"
[ -n "$SPATH5" ] && echo "OK: storage_path=$SPATH5" || echo "FAIL: storage_path vacío"
[ -n "$SURL5" ] && echo "OK: storage_url presente" || echo "FAIL: storage_url vacío"

echo ''
echo '--- 5.4: mensajes_wa inmediato (msg_id=NULL, status=NULL esperado) ---'
MSG5_ROW=$(psql_q "SELECT id, msg_id, status, tipo, media_url FROM mensajes_wa WHERE id=$MID5;")
echo "mensajes_wa: $MSG5_ROW"

echo ''
echo '--- 5.5: Esperando reconexión + drain (25s) ---'
sleep 25

echo ''
echo '--- 5.6: wa_outbox post-drain ---'
ROW5_POST=$(psql_q "SELECT id, outbox_status, pre_send_msg_id, wa_msg_id, intentos FROM wa_outbox WHERE id=$OID5;")
echo "wa_outbox post-drain: $ROW5_POST"

STATUS5_POST=$(echo "$ROW5_POST" | cut -d'|' -f2 | tr -d ' ')
WAID5=$(echo "$ROW5_POST" | cut -d'|' -f4 | tr -d ' ')

[ "$STATUS5_POST" = "sent" ] && echo "OK: outbox_status=sent" || echo "FAIL/NOTA: status=$STATUS5_POST"
[ -n "$WAID5" ] && echo "OK: wa_msg_id=$WAID5" || echo "FAIL: wa_msg_id vacío"

echo ''
echo '--- 5.7: mensajes_wa post-drain ---'
MSG5_POST=$(psql_q "SELECT id, msg_id, status, media_url FROM mensajes_wa WHERE id=$MID5;")
echo "mensajes_wa post-drain: $MSG5_POST"

MSTATUS5=$(echo "$MSG5_POST" | cut -d'|' -f3 | tr -d ' ')
MURL5=$(echo "$MSG5_POST" | cut -d'|' -f4 | tr -d ' ')
[ "$MSTATUS5" = "1" ] && echo "OK: mensajes_wa.status=1" || echo "NOTA: mensajes_wa.status=$MSTATUS5"
[ -n "$MURL5" ] && echo "OK: media_url presente" || echo "NOTA: media_url vacío"

echo ''
echo '--- 5.8: Log OUTBOX_SENT imagen ---'
grep "OUTBOX_SENT.*outboxId.*${OID5}" ~/.pm2/logs/backend-out.log 2>/dev/null | tail -3

echo ''
echo '══════════════════════════════════════════════════'
echo ' TEST 5 COMPLETADO'
echo '══════════════════════════════════════════════════'

# ══════════════════════════════════════════════════════════════════
echo ''
echo '══════════════════════════════════════════════════'
echo ' TEST 6 — Audio con sesión caída'
echo '══════════════════════════════════════════════════'

if [ ! -f /tmp/test_e2e.ogg ]; then
  echo "SKIP: archivo de audio no disponible"
else

echo ''
echo '--- 6.1: Forzar sesión a conectando ---'
curl -s -X POST "${API}/wa/admin/sesiones/${NUM}/recrear-socket" > /dev/null
sleep 0.8

STATUS6=$(curl -s "${API}/wa/sesiones" | python3 -c "
import sys, json
for s in json.load(sys.stdin):
    if s['numero'] == '573161111845':
        print(s.get('status', '?'))
" 2>/dev/null)
echo "status: $STATUS6"

if [ "$STATUS6" = "conectado" ]; then
  echo "AVISO: reconectó muy rápido, re-intentando..."
  curl -s -X POST "${API}/wa/admin/sesiones/${NUM}/recrear-socket" > /dev/null
  sleep 0.8
fi

echo ''
echo '--- 6.2: Enviar audio OGG (debe quedar queued + conversión OGG/Opus) ---'
IKEY6="e2e-aud-$(date +%s)"
RESP6=$(curl -s -w '\n%{http_code}' -X POST "${API}/wa/mensajes/media" \
  -F "numero=${NUM}" \
  -F "destinatario=${DEST}" \
  -F "asesor=test_e2e" \
  -F "ikey=${IKEY6}" \
  -F "file=@/tmp/test_e2e.ogg;type=audio/ogg")
BODY6=$(echo "$RESP6" | head -1)
CODE6=$(echo "$RESP6" | tail -1)
echo "HTTP $CODE6: $BODY6"

OID6=$(echo "$BODY6" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('outboxId','none'))" 2>/dev/null)
MID6=$(echo "$BODY6" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('messageId','none'))" 2>/dev/null)
echo "outboxId: $OID6 | messageId: $MID6"

[ "$CODE6" = "202" ] && echo "OK: HTTP 202" || echo "FAIL: HTTP $CODE6"

echo ''
echo '--- 6.3: Verificar wa_outbox ---'
sleep 1
ROW6=$(psql_q "SELECT id, outbox_status, tipo, storage_path, mime FROM wa_outbox WHERE id=$OID6;")
echo "wa_outbox: $ROW6"

STATUS6_DB=$(echo "$ROW6" | cut -d'|' -f2 | tr -d ' ')
MIME6=$(echo "$ROW6" | cut -d'|' -f5 | tr -d ' ')
[ "$STATUS6_DB" = "pending" ] && echo "OK: pending" || echo "FAIL: $STATUS6_DB"
echo "mime en outbox: $MIME6"
# El mime debe ser audio/ogg; codecs=opus (ya convertido antes de encolarse)
[[ "$MIME6" == *"opus"* ]] && echo "OK: mime contiene opus (ya convertido)" || echo "NOTA: mime=$MIME6"

echo ''
echo '--- 6.4: Esperando reconexión + drain (25s) ---'
sleep 25

echo ''
echo '--- 6.5: wa_outbox post-drain ---'
ROW6_POST=$(psql_q "SELECT id, outbox_status, wa_msg_id, intentos FROM wa_outbox WHERE id=$OID6;")
echo "wa_outbox post-drain: $ROW6_POST"

STATUS6_POST=$(echo "$ROW6_POST" | cut -d'|' -f2 | tr -d ' ')
WAID6=$(echo "$ROW6_POST" | cut -d'|' -f3 | tr -d ' ')
[ "$STATUS6_POST" = "sent" ] && echo "OK: sent" || echo "NOTA: $STATUS6_POST"
[ -n "$WAID6" ] && echo "OK: wa_msg_id=$WAID6" || echo "FAIL: wa_msg_id vacío"

echo ''
echo '--- 6.6: Log AUDIO_CONV + OUTBOX_SENT audio ---'
grep -E 'AUDIO_CONV|AUDIO_SENT' ~/.pm2/logs/backend-out.log 2>/dev/null | tail -5
grep "OUTBOX_SENT.*outboxId.*${OID6}" ~/.pm2/logs/backend-out.log 2>/dev/null | tail -3

fi  # end if test_e2e.ogg exists

echo ''
echo '══════════════════════════════════════════════════'
echo ' TEST 6 COMPLETADO'
echo '══════════════════════════════════════════════════'

# ══════════════════════════════════════════════════════════════════
echo ''
echo '══════════════════════════════════════════════════'
echo ' TEST 7 — Storage temporalmente caído'
echo '══════════════════════════════════════════════════'
echo ''

echo '--- 7.1: Insertar row con storage_url inválida ---'
# Crear fila en mensajes_wa primero
TS7=$(date +%s)
MID7=$(psql_q "INSERT INTO mensajes_wa (numero, contacto, texto, timestamp, saliente, tipo, asesor)
VALUES ('${NUM}', '${DEST}', 'Test storage fail', ${TS7}, true, 'imagen', 'test_e2e')
RETURNING id;")
echo "mensajes_wa id: $MID7"

OID7=$(psql_q "INSERT INTO wa_outbox (numero, contacto, tipo, texto, asesor,
  storage_path, storage_url, mime, outbox_status, mensaje_id)
VALUES ('${NUM}', '${DEST}', 'imagen', 'Test storage fail', 'test_e2e',
  'imagenes/${NUM}/test_bad_$(date +%s).png',
  'http://host-inexistente-9999.fail/test_bad.png',
  'image/png', 'pending', ${MID7})
RETURNING id;")
echo "wa_outbox id (bad URL): $OID7"

echo ''
echo '--- 7.2: Forzar drain (recrearSocket) ---'
curl -s -X POST "${API}/wa/admin/sesiones/${NUM}/recrear-socket" > /dev/null
echo "recrearSocket enviado"

echo ''
echo '--- 7.3: Esperando drain (20s) ---'
sleep 20

echo ''
echo '--- 7.4: Estado post-drain con Storage caído ---'
ROW7=$(psql_q "SELECT id, outbox_status, intentos, error FROM wa_outbox WHERE id=$OID7;")
echo "wa_outbox: $ROW7"

STATUS7=$(echo "$ROW7" | cut -d'|' -f2 | tr -d ' ')
INT7=$(echo "$ROW7" | cut -d'|' -f3 | tr -d ' ')
ERR7=$(echo "$ROW7" | cut -d'|' -f4)

[ "$STATUS7" = "pending" ] && echo "OK: volvió a pending" || echo "FAIL: status=$STATUS7"
[ "$INT7" = "0" ] || [ -z "$INT7" ] && echo "OK: intentos no aumentó ($INT7)" || echo "FAIL: intentos=$INT7 (debería ser 0)"
echo "error registrado: $ERR7"
[[ "$ERR7" == *"storage"* ]] && echo "OK: error contiene 'storage'" || echo "NOTA: error=$ERR7"

echo ''
echo '--- 7.5: Corregir storage_url (simular storage recuperado) ---'
# Usar la URL de la imagen del test 5 como referencia válida (ya está en Storage)
VALID_URL=$(psql_q "SELECT storage_url FROM wa_outbox WHERE id=$OID5;")
echo "URL válida de referencia (test 5): $VALID_URL"
psql_q "UPDATE wa_outbox SET storage_url='${VALID_URL}', storage_path=(SELECT storage_path FROM wa_outbox WHERE id=$OID5)
        WHERE id=$OID7;"
echo "storage_url corregida"

echo ''
echo '--- 7.6: Forzar segundo drain ---'
curl -s -X POST "${API}/wa/admin/sesiones/${NUM}/recrear-socket" > /dev/null
echo "recrearSocket enviado"

echo ''
echo '--- 7.7: Esperando drain (20s) ---'
sleep 20

echo ''
echo '--- 7.8: Estado final con Storage recuperado ---'
ROW7_POST=$(psql_q "SELECT id, outbox_status, wa_msg_id, intentos FROM wa_outbox WHERE id=$OID7;")
echo "wa_outbox final: $ROW7_POST"

STATUS7_POST=$(echo "$ROW7_POST" | cut -d'|' -f2 | tr -d ' ')
WAID7=$(echo "$ROW7_POST" | cut -d'|' -f3 | tr -d ' ')
[ "$STATUS7_POST" = "sent" ] && echo "OK: enviado tras recuperar storage" || echo "NOTA: status=$STATUS7_POST"
[ -n "$WAID7" ] && echo "OK: wa_msg_id=$WAID7" || echo "FAIL: wa_msg_id vacío"

echo ''
echo '══════════════════════════════════════════════════'
echo ' TEST 7 COMPLETADO'
echo '══════════════════════════════════════════════════'

echo ''
echo '══════════════════════════════════════════════════'
echo ' RESUMEN TESTS 5-6-7'
echo '══════════════════════════════════════════════════'
echo "Test 5 (imagen):     outbox=$OID5 wa_msg_id=$WAID5 status=$STATUS5_POST"
echo "Test 6 (audio):      outbox=$OID6 wa_msg_id=$WAID6 status=$STATUS6_POST"
echo "Test 7 (storage KO): outbox=$OID7 status_bad=$STATUS7 intentos_bad=$INT7 status_ok=$STATUS7_POST"
echo '══════════════════════════════════════════════════'
