#!/bin/bash
set -e

SUPA_URL='http://localhost:8000'
SUPA_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoic3VwYWJhc2UiLCJpYXQiOjE2NDE3NjkyMDAsImV4cCI6MTc5OTUzNTYwMH0.QN54GXzAfLmOs3eJQvKHIzKua7UGqnuzFdBYnxF_HiU'
NUM='573161111845'
DEST='573127410992'
IKEY="e2e-txt-$(date +%s)"

supa_get() {
  curl -s "${SUPA_URL}/rest/v1/${1}" \
    -H "apikey: ${SUPA_KEY}" \
    -H 'Accept: application/json'
}

supa_patch() {
  # $1 = table?filter, $2 = json body
  curl -s -X PATCH "${SUPA_URL}/rest/v1/${1}" \
    -H "apikey: ${SUPA_KEY}" \
    -H 'Content-Type: application/json' \
    -H 'Prefer: return=representation' \
    -d "$2"
}

echo '══════════════════════════════════════════════════'
echo ' TEST 1 — Texto con sesion caida'
echo '══════════════════════════════════════════════════'

echo ''
echo '--- PASO 0: estado previo wa_outbox ---'
supa_get "wa_outbox?numero=eq.${NUM}&order=id.desc&limit=3" \
  | python3 -c "
import sys, json
rows = json.load(sys.stdin)
print('filas previas:', len(rows))
for r in rows:
    print(' id:', r['id'], '| status:', r['outbox_status'], '| contacto:', r.get('contacto'))
"

echo ''
echo '--- PASO 1: recrearSocket ---'
curl -s -X POST "http://localhost:3000/wa/admin/sesiones/${NUM}/recrear-socket"
echo ''

echo ''
echo '--- esperando 800ms (ventana conectando) ---'
sleep 0.8

echo '--- status actual de la sesion ---'
curl -s http://localhost:3000/wa/sesiones \
  | python3 -c "
import sys, json
for s in json.load(sys.stdin):
    if s['numero'] == '573161111845':
        print('status:', s.get('status', '?'))
"

echo ''
echo '--- PASO 2: enviar mensaje (debe quedar queued) ---'
HTTP_RESP=$(curl -s -w '\n__HTTP_CODE__%{http_code}' \
  -X POST http://localhost:3000/wa/mensajes \
  -H 'Content-Type: application/json' \
  -d "{\"numero\":\"${NUM}\",\"destinatario\":\"${DEST}\",\"texto\":\"[TEST OUTBOX E2E] Mensaje prueba cola persistente - ignorar\",\"asesor\":\"test_e2e\",\"ikey\":\"${IKEY}\"}")
HTTP_BODY=$(echo "$HTTP_RESP" | head -1)
HTTP_CODE=$(echo "$HTTP_RESP" | grep '__HTTP_CODE__' | sed 's/__HTTP_CODE__//')
echo "HTTP $HTTP_CODE | $HTTP_BODY"
echo "ikey: $IKEY"

OUTBOX_ID=$(echo "$HTTP_BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('outboxId',''))" 2>/dev/null || echo "")
MSG_ID=$(echo "$HTTP_BODY" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('messageId',''))" 2>/dev/null || echo "")
echo "outboxId: $OUTBOX_ID | messageId: $MSG_ID"

echo ''
echo '--- PASO 3: verificar wa_outbox (pending esperado) ---'
sleep 1
supa_get "wa_outbox?id=eq.${OUTBOX_ID}" \
  | python3 -c "
import sys, json
rows = json.load(sys.stdin)
if not rows: print('ERROR: fila no encontrada'); exit(1)
r = rows[0]
print('outbox_status :', r['outbox_status'])
print('pre_send_msg_id:', r.get('pre_send_msg_id'))
print('wa_msg_id      :', r.get('wa_msg_id'))
print('mensaje_id     :', r.get('mensaje_id'))
print('ikey           :', r.get('idempotency_key'))
assert r['outbox_status'] == 'pending', 'FAIL: status no es pending'
assert r.get('pre_send_msg_id'), 'FAIL: pre_send_msg_id vacio'
assert r.get('mensaje_id'), 'FAIL: mensaje_id vacio'
print('OK: outbox pending con pre_send_msg_id y mensaje_id')
"

echo ''
echo '--- PASO 4: verificar mensajes_wa (NULL msg_id, NULL status) ---'
supa_get "mensajes_wa?id=eq.${MSG_ID}" \
  | python3 -c "
import sys, json
rows = json.load(sys.stdin)
if not rows: print('ERROR: fila mensajes_wa no encontrada'); exit(1)
r = rows[0]
print('msg_id :', r.get('msg_id'))
print('status :', r.get('status'))
print('saliente:', r.get('saliente'))
assert r.get('msg_id') is None, 'FAIL: msg_id deberia ser NULL'
assert r.get('status') is None, 'FAIL: status deberia ser NULL'
print('OK: mensajes_wa pending con msg_id=NULL status=NULL')
"

echo ''
echo '--- PASO 5: esperando reconexion + drain (20s) ---'
sleep 20

echo '--- PASO 6: verificar wa_outbox post-drain ---'
supa_get "wa_outbox?id=eq.${OUTBOX_ID}" \
  | python3 -c "
import sys, json
rows = json.load(sys.stdin)
r = rows[0]
print('outbox_status :', r['outbox_status'])
print('pre_send_msg_id:', r.get('pre_send_msg_id'))
print('wa_msg_id      :', r.get('wa_msg_id'))
assert r['outbox_status'] == 'sent', 'FAIL: status no es sent (aun: %s)' % r['outbox_status']
assert r.get('wa_msg_id'), 'FAIL: wa_msg_id vacio post-drain'
print('OK: outbox sent con wa_msg_id')
"

echo ''
echo '--- PASO 7: verificar mensajes_wa post-drain ---'
supa_get "mensajes_wa?id=eq.${MSG_ID}" \
  | python3 -c "
import sys, json
rows = json.load(sys.stdin)
r = rows[0]
print('msg_id :', r.get('msg_id'))
print('status :', r.get('status'))
assert r.get('msg_id'), 'FAIL: msg_id sigue NULL'
assert r.get('status') == 1, 'FAIL: status != 1 (es: %s)' % r.get('status')
print('OK: mensajes_wa con msg_id y status=1')
"

echo ''
echo '══════════════════════════════════════════════════'
echo ' TEST 2 — Idempotencia (misma ikey 2 veces)'
echo '══════════════════════════════════════════════════'
IKEY2="e2e-idem-$(date +%s)"

echo ''
echo '--- Envio 1 ---'
R1=$(curl -s -X POST http://localhost:3000/wa/mensajes \
  -H 'Content-Type: application/json' \
  -d "{\"numero\":\"${NUM}\",\"destinatario\":\"${DEST}\",\"texto\":\"[TEST IDEM] envio 1\",\"asesor\":\"test_e2e\",\"ikey\":\"${IKEY2}\"}")
echo "R1: $R1"
OID1=$(echo "$R1" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('outboxId','?'))" 2>/dev/null)

echo '--- Envio 2 (misma ikey) ---'
R2=$(curl -s -X POST http://localhost:3000/wa/mensajes \
  -H 'Content-Type: application/json' \
  -d "{\"numero\":\"${NUM}\",\"destinatario\":\"${DEST}\",\"texto\":\"[TEST IDEM] envio 2\",\"asesor\":\"test_e2e\",\"ikey\":\"${IKEY2}\"}")
echo "R2: $R2"
OID2=$(echo "$R2" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('outboxId','?'))" 2>/dev/null)

echo "outboxId 1: $OID1 | outboxId 2: $OID2"
python3 -c "
oid1, oid2 = '${OID1}', '${OID2}'
assert oid1 == oid2, 'FAIL: outboxId distintos (%s != %s)' % (oid1, oid2)
print('OK: misma ikey devuelve el mismo outboxId')
"

sleep 1
echo '--- Verificar 1 sola fila en wa_outbox ---'
supa_get "wa_outbox?idempotency_key=eq.${IKEY2}" \
  | python3 -c "
import sys, json
rows = json.load(sys.stdin)
print('filas en outbox con esta ikey:', len(rows))
assert len(rows) == 1, 'FAIL: se esperaba 1 fila, hay %d' % len(rows)
print('OK: idempotencia correcta — 1 sola fila')
"

echo ''
echo '══════════════════════════════════════════════════'
echo ' TEST 4 — Crash recovery (sending -> pending al restart)'
echo '══════════════════════════════════════════════════'
echo ''
echo '--- Buscar ultimo outbox sent para usar como crash test ---'
CRASH_ID=$(supa_get "wa_outbox?numero=eq.${NUM}&outbox_status=eq.sent&order=id.desc&limit=1" \
  | python3 -c "import sys,json; rows=json.load(sys.stdin); print(rows[0]['id'] if rows else '')" 2>/dev/null)
PRE_MSG_ID=$(supa_get "wa_outbox?id=eq.${CRASH_ID}" \
  | python3 -c "import sys,json; rows=json.load(sys.stdin); print(rows[0].get('pre_send_msg_id','') if rows else '')" 2>/dev/null)

echo "outbox id para crash test: $CRASH_ID | pre_send_msg_id: $PRE_MSG_ID"

echo '--- Forzar status=sending (simula crash mid-drain) ---'
supa_patch "wa_outbox?id=eq.${CRASH_ID}" "{\"outbox_status\":\"sending\"}" > /dev/null
supa_get "wa_outbox?id=eq.${CRASH_ID}" \
  | python3 -c "import sys,json; r=json.load(sys.stdin)[0]; print('status forzado a:', r['outbox_status'])"

echo ''
echo '--- Reiniciando backend (pm2 restart) ---'
source /root/.nvm/nvm.sh && pm2 restart backend --update-env
sleep 8

echo '--- Verificar que _drainOutbox reseteó sending -> pending y re-procesó ---'
supa_get "wa_outbox?id=eq.${CRASH_ID}" \
  | python3 -c "
import sys, json
rows = json.load(sys.stdin)
r = rows[0]
print('outbox_status post-restart:', r['outbox_status'])
print('pre_send_msg_id post-restart:', r.get('pre_send_msg_id'))
psmid_before = '${PRE_MSG_ID}'
psmid_after  = r.get('pre_send_msg_id', '')
assert psmid_before == psmid_after, 'FAIL: pre_send_msg_id cambio (%s -> %s)' % (psmid_before, psmid_after)
print('OK: mismo pre_send_msg_id reutilizado — no se genero ID nuevo')
"

echo ''
echo '══════════════════════════════════════════════════'
echo ' TODOS LOS TESTS COMPLETADOS'
echo '══════════════════════════════════════════════════'
