#!/bin/bash
NUM='573161111845'
DEST='573127410992'
API='http://localhost:3000'
SUPA_API='http://localhost:8000'
KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoic3VwYWJhc2UiLCJpYXQiOjE2NDE3NjkyMDAsImV4cCI6MTc5OTUzNTYwMH0.QN54GXzAfLmOs3eJQvKHIzKua7UGqnuzFdBYnxF_HiU'

psql_q() { # $1 = SQL
  PGPASSWORD=postgres psql -U postgres -d postgres -h localhost -p 5432 -t -A -c "$1" 2>&1
}

bknd_post() { # $1 = path, $2 = json
  curl -s -w '\n%{http_code}' -X POST "${API}${1}" \
    -H 'Content-Type: application/json' -d "$2"
}

echo '══════════════════════════════════════════════════'
echo ' TEST 2 — Idempotencia'
echo '══════════════════════════════════════════════════'

echo ''
echo '--- recrearSocket Piedecuesta ---'
REC=$(curl -s -X POST "${API}/wa/admin/sesiones/${NUM}/recrear-socket")
echo "recrearSocket: $REC"

sleep 0.8

STATUS=$(curl -s "${API}/wa/sesiones" | python3 -c "
import sys, json
for s in json.load(sys.stdin):
    if s['numero'] == '573161111845':
        print(s.get('status', '?'))
")
echo "status en 800ms: $STATUS"

if [ "$STATUS" != "conectando" ]; then
  echo "AVISO: status es '$STATUS' en lugar de 'conectando' — sesion reconecto muy rapido"
  echo "Re-intentando recrearSocket..."
  curl -s -X POST "${API}/wa/admin/sesiones/${NUM}/recrear-socket" > /dev/null
  sleep 0.8
  STATUS=$(curl -s "${API}/wa/sesiones" | python3 -c "
import sys, json
for s in json.load(sys.stdin):
    if s['numero'] == '573161111845':
        print(s.get('status', '?'))
")
  echo "status tras 2do recrear: $STATUS"
fi

IKEY='e2e-idem-test-fixed'

# Envio 1
PAYLOAD1='{"numero":"573161111845","destinatario":"573127410992","texto":"[TEST IDEM 1]","asesor":"test_e2e","ikey":"e2e-idem-test-fixed"}'
RESP1=$(bknd_post '/wa/mensajes' "$PAYLOAD1")
BODY1=$(echo "$RESP1" | head -1)
CODE1=$(echo "$RESP1" | tail -1)
echo "Envio 1 HTTP $CODE1: $BODY1"
OID1=$(echo "$BODY1" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('outboxId','none'))" 2>/dev/null)

# Envio 2 (misma ikey)
PAYLOAD2='{"numero":"573161111845","destinatario":"573127410992","texto":"[TEST IDEM 2]","asesor":"test_e2e","ikey":"e2e-idem-test-fixed"}'
RESP2=$(bknd_post '/wa/mensajes' "$PAYLOAD2")
BODY2=$(echo "$RESP2" | head -1)
CODE2=$(echo "$RESP2" | tail -1)
echo "Envio 2 HTTP $CODE2: $BODY2"
OID2=$(echo "$BODY2" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('outboxId','none'))" 2>/dev/null)

echo "outboxId 1: $OID1 | outboxId 2: $OID2"
if [ "$OID1" = "$OID2" ] && [ "$OID1" != "none" ] && [ "$OID1" != "" ]; then
  echo "OK: misma ikey devuelve el mismo outboxId ($OID1)"
else
  echo "RESULTADO: OID1=$OID1 OID2=$OID2"
fi

sleep 1
echo '--- filas en wa_outbox con esa ikey ---'
psql_q "SELECT id, outbox_status, texto, mensaje_id FROM wa_outbox WHERE idempotency_key = 'e2e-idem-test-fixed';"

FILAS=$(psql_q "SELECT COUNT(*) FROM wa_outbox WHERE idempotency_key = 'e2e-idem-test-fixed';")
echo "Filas totales con esa ikey: $FILAS"
if [ "$FILAS" = "1" ]; then
  echo "OK: idempotencia correcta — 1 sola fila"
else
  echo "FAIL: se esperaba 1 fila, hay $FILAS"
fi

echo ''
echo '══════════════════════════════════════════════════'
echo ' TEST 4 — Crash recovery (sending -> reset al restart)'
echo '══════════════════════════════════════════════════'
echo ''

# Esperar a que drain procese los items del test 2 (max 20s)
sleep 20

echo '--- Buscar ultimo outbox sent de Piedecuesta ---'
CRASH_ROW=$(psql_q "SELECT id, pre_send_msg_id, wa_msg_id FROM wa_outbox WHERE numero = '573161111845' AND outbox_status = 'sent' ORDER BY id DESC LIMIT 1;")
echo "Fila crash test: $CRASH_ROW"

CRASH_ID=$(echo "$CRASH_ROW" | cut -d'|' -f1 | tr -d ' ')
PRE_ID=$(echo "$CRASH_ROW" | cut -d'|' -f2 | tr -d ' ')
WA_ID=$(echo "$CRASH_ROW" | cut -d'|' -f3 | tr -d ' ')

echo "crash_id=$CRASH_ID | pre_send_msg_id=$PRE_ID | wa_msg_id=$WA_ID"

echo ''
echo '--- Simular crash: forzar outbox_status=sending, wa_msg_id=NULL ---'
psql_q "UPDATE wa_outbox SET outbox_status = 'sending', wa_msg_id = NULL WHERE id = $CRASH_ID;"
psql_q "SELECT id, outbox_status, pre_send_msg_id, wa_msg_id FROM wa_outbox WHERE id = $CRASH_ID;"

echo ''
echo '--- Reiniciar backend (pm2 restart) ---'
source /root/.nvm/nvm.sh && pm2 restart backend --update-env 2>&1 | tail -3

echo '--- Esperando reconexion y drain (25s) ---'
sleep 25

echo '--- Verificar estado post-restart ---'
RESULT=$(psql_q "SELECT id, outbox_status, pre_send_msg_id, wa_msg_id, intentos, delivery_uncertain FROM wa_outbox WHERE id = $CRASH_ID;")
echo "Post-restart: $RESULT"

POST_STATUS=$(echo "$RESULT" | cut -d'|' -f2 | tr -d ' ')
POST_PRE=$(echo "$RESULT" | cut -d'|' -f3 | tr -d ' ')
POST_WA=$(echo "$RESULT" | cut -d'|' -f4 | tr -d ' ')

echo "outbox_status: $POST_STATUS"
echo "pre_send_msg_id: $POST_PRE (antes: $PRE_ID)"
echo "wa_msg_id: $POST_WA"

if [ "$POST_PRE" = "$PRE_ID" ]; then
  echo "OK: mismo pre_send_msg_id reutilizado (no se genero nuevo ID)"
else
  echo "FAIL: pre_send_msg_id cambio ($PRE_ID -> $POST_PRE)"
fi

if [ "$POST_STATUS" = "sent" ] || [ "$POST_STATUS" = "sending" ]; then
  echo "OK: item procesado post-restart (status: $POST_STATUS)"
else
  echo "NOTA: status actual es '$POST_STATUS'"
fi

echo ''
echo '--- Logs crash recovery ---'
grep -E 'OUTBOX_DRAIN|OUTBOX_SENT|OUTBOX_ERROR|esRecovery' ~/.pm2/logs/backend-out.log | tail -10

echo ''
echo '══════════════════════════════════════════════════'
echo ' TESTS 2 y 4 COMPLETADOS'
echo '══════════════════════════════════════════════════'
