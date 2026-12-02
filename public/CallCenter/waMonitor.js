import { WS_URL, HETZNER_URL } from '../Api/config.js'
import { supabase } from '../Api/supabaseConfig.js'

// ── Auth — solo admin / callcenter-admin ──────────────────────────────────────
const { data: { user } } = await supabase.auth.getUser()
if (!user) { window.top.location.href = '../index.html'; throw new Error('no auth') }
const { data: perfil } = await supabase.from('usuarios').select('rol').eq('id', user.id).single()
if (!['admin', 'callcenter-admin'].includes(perfil?.rol)) {
  window.top.location.href = '../index.html'; throw new Error('sin acceso')
}

// ── State ─────────────────────────────────────────────────────────────────────
const MAX_LOG             = 150
const MAX_CARD_LOG        = 5
const DISCONNECT_ALERT_MS = 2 * 60_000
const STORAGE_KEY         = 'wamon_sess_v1'

const sessions   = new Map()
const logEntries = []
let _ws          = null
let _wsRetry     = 0
let _sedeFilter  = 'all'

// ── Persistencia localStorage ─────────────────────────────────────────────────
function _saveToStorage() {
  try {
    const data = {}
    for (const [num, s] of sessions) {
      data[num] = {
        lastMsgInAt:  s.lastMsgInAt,
        lastMsgOutAt: s.lastMsgOutAt,
        reconexiones: s.reconexiones,
        msgs:         s.msgs,
        sessionLogs:  s.sessionLogs,
      }
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch {}
}

function _loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    const data = JSON.parse(raw)
    for (const [num, fields] of Object.entries(data)) {
      // Pre-poblar con los campos persistentes; loadSessions() completará el resto
      sessions.set(num, {
        numero: num, sede: '', status: 'desconectado', ultima_conexion: null,
        disconnectTimer: null, sinAck: false, sinAckCount: 0, sinAckOldestAge: 0,
        sinAckAt: null, streamDegraded: false, streamDegradedAt: null,
        streamSilentMin: 0, degraded: false, degradedAt: null,
        badSessions: 0, decryptFails: 0, recovering: false, recoveryAt: null,
        disconnectedSince: null, disconnectAlerted: false,
        ...fields,
      })
    }
  } catch {}
}

const DR_NAMES = {
  401: 'loggedOut', 403: 'forbidden', 408: 'connectionLost',
  428: 'connectionClosed', 440: 'connectionReplaced',
  500: 'badSession', 503: 'unavailableService', 515: 'restartRequired',
}
const STATUS_LABEL = {
  conectado: 'Conectado', reconectando: 'Reconectando...',
  conectando: 'Conectando...', esperando_qr: 'Esperando QR', desconectado: 'Desconectado',
}

// ── Alarma (Web Audio API) ────────────────────────────────────────────────────
function _playAlarm() {
  try {
    const ctx  = new (window.AudioContext || window.webkitAudioContext)()
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -6; comp.ratio.value = 4
    comp.connect(ctx.destination)
    const beep = (freq, start, dur) => {
      const o = ctx.createOscillator(), g = ctx.createGain()
      o.connect(g); g.connect(comp)
      o.type = 'square'; o.frequency.value = freq
      g.gain.setValueAtTime(0.8, ctx.currentTime + start)
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur)
      o.start(ctx.currentTime + start); o.stop(ctx.currentTime + start + dur)
    }
    beep(960, 0.00, 0.14); beep(960, 0.18, 0.14); beep(960, 0.36, 0.14)
    beep(760, 0.60, 0.14); beep(960, 0.78, 0.14); beep(760, 0.96, 0.14)
  } catch {}
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function timeAgo(iso) {
  if (!iso) return '—'
  const s = Math.floor((Date.now() - new Date(iso)) / 1000)
  if (s < 60)   return `hace ${s}s`
  if (s < 3600) return `hace ${Math.floor(s / 60)}min`
  return `hace ${Math.floor(s / 3600)}h`
}
function nowTime() {
  return new Date().toLocaleTimeString('es-CO', { hour12: false })
}
function _notifyShell() {
  try { window.opener?.postMessage({ type: 'wa-alert' }, '*') } catch {}
}

// ── Calidad por sesión ────────────────────────────────────────────────────────
function computeCalidad(s) {
  if (s.disconnectAlerted || s.status === 'desconectado') return { label: 'Sin conexión', cls: 'disc', bars: 1 }
  if (s.streamDegraded || s.degraded || s.sinAck)         return { label: 'Degradado',    cls: 'degraded', bars: 2 }
  if (s.msgs > 10) return { label: 'Excelente', cls: 'excellent', bars: 4 }
  if (s.msgs > 0)  return { label: 'Estable',   cls: 'stable',    bars: 3 }
  return                        { label: 'Estable',   cls: 'stable',    bars: 2 }
}

function signalBars(bars, cls) {
  return `<div class="mon-bars">${[1,2,3,4].map(i =>
    `<div class="mon-bar ${i <= bars ? `mon-bar--on-${cls}` : ''}"></div>`
  ).join('')}</div>`
}

// ── Status badge de card ──────────────────────────────────────────────────────
function getCardStatus(s) {
  if (s.disconnectAlerted)                                        return { label: 'Sin conexión', cls: 'disc' }
  if (s.status === 'desconectado')                                return { label: 'Desconectado',  cls: 'disc' }
  if (s.status === 'esperando_qr')                                return { label: 'Esperando QR',  cls: 'warn' }
  if (s.status === 'reconectando' || s.status === 'conectando')   return { label: 'Reconectando',  cls: 'warn' }
  if (s.streamDegraded || s.degraded || s.sinAck || s.recovering) return { label: 'Degradado',     cls: 'warn' }
  return                                                                 { label: 'Conectado',      cls: 'ok'   }
}

// ── Resumen de badges (header) ────────────────────────────────────────────────
function computeSummary() {
  let saludables = 0, advertencia = 0, criticas = 0
  for (const s of sessions.values()) {
    if (s.disconnectAlerted) criticas++
    else if (s.streamDegraded || s.degraded || s.sinAck ||
             s.status === 'reconectando' || s.status === 'esperando_qr') advertencia++
    else if (s.status === 'conectado') saludables++
    else criticas++
  }
  return { total: sessions.size, saludables, advertencia, criticas }
}

function renderSummaryBadges() {
  const { total, saludables, advertencia, criticas } = computeSummary()
  document.getElementById('sum-total').textContent = `${total} línea${total !== 1 ? 's' : ''}`
  document.getElementById('sum-ok').textContent    = `${saludables} saludable${saludables !== 1 ? 's' : ''}`
  document.getElementById('sum-warn').textContent  = `${advertencia} en advertencia`
  document.getElementById('sum-crit').textContent  = `${criticas} crítica${criticas !== 1 ? 's' : ''}`
  document.getElementById('mon-last-update').textContent = `Última actualización: ${nowTime()}`
}

// ── Filtro por sede ───────────────────────────────────────────────────────────
function renderSedeFilter() {
  const sedes   = [...new Set([...sessions.values()].map(s => s.sede).filter(Boolean).sort())]
  const el      = document.getElementById('mon-sede-filter')
  el.innerHTML  = ['all', ...sedes].map(s =>
    `<button class="mon-sede-btn ${_sedeFilter === s ? 'active' : ''}" data-sede="${s}">
      ${s === 'all' ? 'Todas las sedes' : s}
    </button>`
  ).join('')
}

document.getElementById('mon-sede-filter').addEventListener('click', e => {
  const btn = e.target.closest('.mon-sede-btn')
  if (!btn) return
  _sedeFilter = btn.dataset.sede
  renderCards()
  renderSedeFilter()
})

// ── Panel de alertas activas ──────────────────────────────────────────────────
function getAlertInfo(s) {
  if (s.disconnectAlerted)
    return { icon: '🔴', desc: `Sin conexión >2 min`, prioridad: 'alta' }
  if (s.streamDegraded)
    return { icon: '🟣', desc: `Stream sordo ${s.streamSilentMin ?? '?'} min — sin mensajes entrantes`, prioridad: 'alta' }
  if (s.degraded)
    return { icon: '🟠', desc: `Session degradada — ${s.badSessions ?? '?'} bad sessions`, prioridad: 'alta' }
  if (s.sinAck)
    return { icon: '🟡', desc: `Sin ACK: ${s.sinAckCount} msg · +${s.sinAckOldestAge ?? 0} min`, prioridad: 'media' }
  if (s.recovering)
    return { icon: '🔵', desc: `Recreando conexión...`, prioridad: 'media' }
  return { icon: '⚠️', desc: 'Alerta activa', prioridad: 'media' }
}

function renderAlertasPanel() {
  const alertas = [...sessions.values()].filter(s =>
    s.disconnectAlerted || s.streamDegraded || s.degraded || s.sinAck || s.recovering
  )
  const countEl = document.getElementById('alertas-count')
  const listEl  = document.getElementById('mon-alertas')

  countEl.textContent   = alertas.length
  countEl.style.display = alertas.length ? 'inline-block' : 'none'

  if (!alertas.length) {
    listEl.innerHTML = `
      <div class="mon-no-alertas">
        <span>✓</span>
        <p>Sin incidencias activas</p>
        <small>Todas las líneas operan con normalidad.</small>
      </div>`
    return
  }

  listEl.innerHTML = alertas
    .sort((a, b) => {
      const rank = s => s.disconnectAlerted ? 0 : s.streamDegraded || s.degraded ? 1 : 2
      return rank(a) - rank(b)
    })
    .map(s => {
      const { icon, desc, prioridad } = getAlertInfo(s)
      return `
        <div class="mon-alerta-item mon-alerta-item--${prioridad}">
          <span class="mon-alerta-icon">${icon}</span>
          <span class="mon-alerta-sede">${s.sede}</span>
          <span class="mon-alerta-desc">${desc}</span>
          <span class="mon-alerta-pri mon-alerta-pri--${prioridad}">
            ${prioridad === 'alta' ? 'Prioridad alta' : 'Prioridad media'}
          </span>
        </div>`
    }).join('')
}

// ── Recovery action ───────────────────────────────────────────────────────────
async function _recrearSocket(numero) {
  const s = sessions.get(numero)
  if (!s || s.recovering) return
  s.recovering = true; s.recoveryAt = new Date().toISOString()
  renderCards()
  addLog('info', s.sede, 'Recreando socket (conservando auth)...')
  try {
    const res  = await fetch(`${HETZNER_URL}/wa/admin/sesiones/${numero}/recrear-socket`, { method: 'POST' })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    const snap = data.snapshot
    addLog('info', s.sede,
      `Socket recreado — previo: sent=${snap?.msgSent ?? '?'} recv=${snap?.msgRecv ?? '?'} ` +
      `uptime=${snap?.uptimeMs != null ? Math.round(snap.uptimeMs / 1000) + 's' : '?'}`
    )
  } catch (e) {
    s.recovering = false; renderCards()
    addLog('info', s.sede, `Error al recrear socket: ${e.message}`)
  }
}

// ── Render cards ──────────────────────────────────────────────────────────────
function renderCards() {
  const el = document.getElementById('mon-cards')
  const visible = [...sessions.values()].filter(s => _sedeFilter === 'all' || s.sede === _sedeFilter)

  if (!visible.length) {
    el.innerHTML = '<div class="mon-empty">Sin sesiones registradas</div>'
    renderSummaryBadges(); renderAlertasPanel(); return
  }

  const order = { desconectado: 0, esperando_qr: 1, reconectando: 2, conectando: 2, conectado: 3 }

  el.innerHTML = visible
    .sort((a, b) => {
      const aA = a.disconnectAlerted ? -10 : 0, bA = b.disconnectAlerted ? -10 : 0
      if (aA !== bA) return aA - bA
      const da = a.degraded ? -1 : 0, db = b.degraded ? -1 : 0
      return (order[a.status] ?? 0) - (order[b.status] ?? 0) || db - da || a.sede.localeCompare(b.sede)
    })
    .map(s => {
      const isDisc   = s.disconnectAlerted && s.status === 'desconectado'
      const isDeg    = s.degraded && s.status === 'conectado'
      const isRec    = s.recovering
      const isStream = s.streamDegraded && s.status === 'conectado'
      const isSinAck = s.sinAck && s.status === 'conectado'

      const cardMod = isDisc   ? ' mon-card--disconnect-alert'
        : isStream ? ' mon-card--stream-degraded'
        : isRec    ? ' mon-card--recovering'
        : isDeg    ? ' mon-card--degraded'
        : isSinAck ? ' mon-card--sin-ack'
        : ''

      const cardStatus = getCardStatus(s)
      const calidad    = computeCalidad(s)
      const bars       = signalBars(calidad.bars, calidad.cls)

      const statIN  = s.lastMsgInAt  ? timeAgo(s.lastMsgInAt)  : '—'
      const statOUT = s.lastMsgOutAt ? timeAgo(s.lastMsgOutAt) : '—'
      const ackVal  = s.sinAckCount ?? 0
      const reconVal = s.reconexiones ?? 0

      const btnRec = isDeg && !isRec
        ? `<button class="mon-btn-recrear" data-numero="${s.numero}">↺ Recrear conexión</button>`
        : ''

      const miniLog = s.sessionLogs?.length
        ? `<div class="mon-card-log">${[...s.sessionLogs].reverse().map(e =>
            `<div class="mon-clog-entry mon-clog--${e.tipo}">
              <span class="mon-clog-time">${e.time}</span>
              <span class="mon-clog-msg">${e.msg}</span>
            </div>`).join('')}</div>`
        : ''

      return `
        <div class="mon-card mon-card--${s.status}${cardMod}">
          <div class="mon-card-top">
            <div class="mon-card-title">
              <span class="mon-dot mon-dot--${s.status}"></span>
              <span class="mon-card-sede-name">${s.sede}</span>
            </div>
            <div class="mon-card-actions">
              ${isRec ? '' : isDeg ? `<button class="mon-card-icon-btn mon-btn-recrear" data-numero="${s.numero}" title="Recrear conexión">↺</button>` : ''}
            </div>
          </div>

          <div class="mon-card-num-row">
            <span class="mon-wa-icon">📱</span>
            <span class="mon-card-num">${s.numero}</span>
            <span class="mon-status-badge mon-status-badge--${cardStatus.cls}">${cardStatus.label}</span>
          </div>

          <div class="mon-card-quality-row">
            <div class="mon-card-quality-left">
              <span>🕐</span>
              <span>Últ. act: <b>${timeAgo(s.ultima_conexion)}</b></span>
            </div>
            <div class="mon-card-quality-right">
              ${bars}
              <span class="mon-quality-label mon-quality-label--${calidad.cls}">${calidad.label}</span>
            </div>
          </div>

          <div class="mon-card-stats">
            <div class="mon-stat">
              <div class="mon-stat-label">↓ Últ. msg (IN)</div>
              <div class="mon-stat-val">${statIN}</div>
            </div>
            <div class="mon-stat">
              <div class="mon-stat-label">↑ Últ. msg (OUT)</div>
              <div class="mon-stat-val">${statOUT}</div>
            </div>
            <div class="mon-stat">
              <div class="mon-stat-label">↺ Reconec.</div>
              <div class="mon-stat-val">${reconVal}</div>
            </div>
            <div class="mon-stat">
              <div class="mon-stat-label">⚠ ACK pend.</div>
              <div class="mon-stat-val ${ackVal > 0 ? 'mon-stat-val--alert' : ''}">${ackVal}</div>
            </div>
          </div>

          ${miniLog}
          ${btnRec}
        </div>`
    }).join('')

  renderSummaryBadges()
  renderAlertasPanel()
  _saveToStorage()
}

// Delegación de eventos para recrear socket
document.getElementById('mon-cards').addEventListener('click', e => {
  const btn = e.target.closest('[data-numero]')
  if (btn) _recrearSocket(btn.dataset.numero)
})

// ── Render log ────────────────────────────────────────────────────────────────
function renderLog() {
  const el    = document.getElementById('mon-log')
  const count = document.getElementById('log-count')
  count.textContent = `${logEntries.length} eventos`
  if (!logEntries.length) {
    el.innerHTML = '<div class="mon-empty">Esperando eventos...</div>'; return
  }
  const wasAtBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60
  el.innerHTML = logEntries.map(e => `
    <div class="mon-entry mon-entry--${e.tipo}">
      <span class="mon-entry-time">${e.time}</span>
      <span class="mon-entry-sede">${e.label}</span>
      <span class="mon-entry-msg">${e.msg}</span>
    </div>`).join('')
  if (wasAtBottom) el.scrollTop = el.scrollHeight
}

function addLog(tipo, label, msg) {
  logEntries.push({ tipo, label, msg, time: nowTime() })
  if (logEntries.length > MAX_LOG) logEntries.shift()
  renderLog()
}

// ── Log por sesión ────────────────────────────────────────────────────────────
function addSessionLog(numero, tipo, msg) {
  const s = sessions.get(numero)
  if (!s) return
  s.sessionLogs.push({ time: nowTime(), tipo, msg })
  if (s.sessionLogs.length > MAX_CARD_LOG) s.sessionLogs.shift()
}

// ── Alerta desconexión sostenida ──────────────────────────────────────────────
function _alertDisconnect(numero) {
  const s = sessions.get(numero)
  if (!s || s.status !== 'desconectado') return
  s.disconnectAlerted = true; s.disconnectTimer = null
  renderCards()
  _playAlarm()
  _notifyShell()
  addSessionLog(numero, 'alerta', '⚠ Sin conexión >2 min — requiere atención')
  addLog('desconectado', s.sede, `ALERTA: ${s.sede} lleva >2 min desconectada`)
}

// ── Cargar sesiones desde Supabase ────────────────────────────────────────────
async function loadSessions() {
  const { data, error } = await supabase
    .from('sesiones_wa').select('numero, sede, status, ultima_conexion').order('sede')
  if (error || !data) return
  for (const row of data) {
    const prev = sessions.get(row.numero)
    sessions.set(row.numero, {
      numero:            row.numero,
      sede:              row.sede,
      status:            row.status,
      ultima_conexion:   row.ultima_conexion,
      msgs:              prev?.msgs            ?? 0,
      sinAck:            prev?.sinAck          ?? false,
      sinAckCount:       prev?.sinAckCount     ?? 0,
      sinAckOldestAge:   prev?.sinAckOldestAge ?? 0,
      sinAckAt:          prev?.sinAckAt        ?? null,
      streamDegraded:    prev?.streamDegraded  ?? false,
      streamDegradedAt:  prev?.streamDegradedAt ?? null,
      streamSilentMin:   prev?.streamSilentMin ?? 0,
      degraded:          prev?.degraded        ?? false,
      degradedAt:        prev?.degradedAt      ?? null,
      badSessions:       prev?.badSessions     ?? 0,
      decryptFails:      prev?.decryptFails    ?? 0,
      recovering:        prev?.recovering      ?? false,
      recoveryAt:        prev?.recoveryAt      ?? null,
      lastMsgInAt:       prev?.lastMsgInAt     ?? null,
      lastMsgOutAt:      prev?.lastMsgOutAt    ?? null,
      reconexiones:      prev?.reconexiones    ?? 0,
      sessionLogs:       prev?.sessionLogs     ?? [],
      disconnectTimer:   prev?.disconnectTimer ?? null,
      disconnectedSince: prev?.disconnectedSince ?? null,
      disconnectAlerted: prev?.disconnectAlerted ?? false,
    })
  }
  renderCards()
  renderSedeFilter()
}

// ── WebSocket ─────────────────────────────────────────────────────────────────
function setDot(estado) {
  document.getElementById('ws-dot').className = `mon-ws-dot mon-ws-dot--${estado}`
}

function _newSession(numero, sede, status) {
  return {
    numero, sede, status,
    ultima_conexion: new Date().toISOString(),
    msgs: 0,
    sinAck: false, sinAckCount: 0, sinAckOldestAge: 0, sinAckAt: null,
    streamDegraded: false, streamDegradedAt: null, streamSilentMin: 0,
    degraded: false, degradedAt: null, badSessions: 0, decryptFails: 0,
    recovering: false, recoveryAt: null,
    lastMsgInAt: null, lastMsgOutAt: null, reconexiones: 0,
    sessionLogs: [], disconnectTimer: null, disconnectedSince: null, disconnectAlerted: false,
  }
}

function connectWs() {
  setDot('reconectando')
  _ws = new WebSocket(WS_URL)

  _ws.onopen = () => {
    _wsRetry = 0; setDot('ok')
    addLog('info', 'Monitor', 'WebSocket conectado')
    loadSessions()
  }

  _ws.onmessage = e => {
    try {
      const msg  = JSON.parse(e.data)
      const s    = sessions.get(msg.numero)
      const sede = msg.sede || s?.sede || msg.numero || '?'

      // ── wa:status ──
      if (msg.tipo === 'wa:status') {
        if (s) {
          s.status          = msg.status
          s.sede            = sede
          s.ultima_conexion = new Date().toISOString()
          if (msg.status === 'conectado') {
            if (!s.recovering) {
              s.degraded = false; s.degradedAt = null
              s.sinAck = false; s.sinAckCount = 0; s.sinAckAt = null
              s.streamDegraded = false; s.streamDegradedAt = null; s.streamSilentMin = 0
            }
            s.reconexiones = (s.reconexiones ?? 0) + 1
            if (s.disconnectTimer) { clearTimeout(s.disconnectTimer); s.disconnectTimer = null }
            s.disconnectedSince = null; s.disconnectAlerted = false
          } else if (msg.status === 'desconectado') {
            if (!s.disconnectTimer) {
              s.disconnectedSince = new Date().toISOString()
              s.disconnectTimer = setTimeout(() => _alertDisconnect(msg.numero), DISCONNECT_ALERT_MS)
            }
          } else {
            // reconectando / conectando — cancelar timer de desconexión
            if (s.disconnectTimer) { clearTimeout(s.disconnectTimer); s.disconnectTimer = null }
            s.disconnectedSince = null; s.disconnectAlerted = false
          }
        } else {
          sessions.set(msg.numero, _newSession(msg.numero, sede, msg.status))
        }
        renderCards(); renderSedeFilter()
        const tipo   = { conectado: 'conectado', reconectando: 'reconectando', desconectado: 'desconectado' }[msg.status] || 'info'
        const razon  = msg.codigo ? ` — ${DR_NAMES[msg.codigo] || 'desconocido'} (${msg.codigo})` : ''
        const rCorta = msg.codigo ? ` (${DR_NAMES[msg.codigo] || msg.codigo})` : ''
        addLog(tipo, sede, `${STATUS_LABEL[msg.status] || msg.status}${razon}`)
        addSessionLog(msg.numero, tipo, `${STATUS_LABEL[msg.status] || msg.status}${rCorta}`)
      }

      // ── wa:qr ──
      if (msg.tipo === 'wa:qr') {
        if (s) { s.status = 'esperando_qr'; s.ultima_conexion = new Date().toISOString(); renderCards() }
        addLog('qr', sede, 'QR generado — pendiente escaneo')
        addSessionLog(msg.numero, 'qr', 'QR generado — pendiente escaneo')
      }

      // ── wa:mensaje ──
      if (msg.tipo === 'wa:mensaje' && s) {
        if (!msg.fromMe) {
          s.msgs++; s.lastMsgInAt = new Date().toISOString()
          if (s.recovering) {
            s.recovering = false; s.degraded = false; s.recoveryAt = null
            addLog('conectado', sede, 'Sesión recuperada — primer mensaje entrante recibido')
            addSessionLog(msg.numero, 'conectado', 'Sesión recuperada')
          }
        } else {
          s.lastMsgOutAt = new Date().toISOString()
        }
        renderCards()
      }

      // ── wa:session_degraded ──
      if (msg.tipo === 'wa:session_degraded') {
        if (s) {
          s.degraded = true; s.degradedAt = new Date().toISOString()
          s.badSessions = msg.badSessions ?? 0; s.decryptFails = msg.decryptFails ?? 0
          renderCards()
        }
        addLog('reconectando', sede,
          `SESSION DEGRADED — ${msg.badSessions ?? '?'} bad sessions · recv=${msg.msgRecv} sent=${msg.msgSent} · decrypt fails=${msg.decryptFails ?? 0}`)
        addSessionLog(msg.numero, 'reconectando', `Degradado — ${msg.badSessions ?? '?'} bad sessions`)
      }

      // ── wa:stream_incoming_degraded ──
      if (msg.tipo === 'wa:stream_incoming_degraded') {
        if (s) {
          s.streamDegraded = true; s.streamDegradedAt = new Date().toISOString()
          s.streamSilentMin = msg.silentMin; renderCards()
        }
        _playAlarm(); _notifyShell()
        addLog('warn', sede, `STREAM SORDO — ${msg.silentMin} min sin mensajes entrantes · ping sin respuesta`)
        addSessionLog(msg.numero, 'alerta', `Stream sordo ${msg.silentMin} min — ping sin respuesta`)
      }

      // ── wa:recovery_socket_open ──
      if (msg.tipo === 'wa:recovery_socket_open') {
        if (s) { s.recovering = false; s.degraded = false; renderCards() }
        const downStr = msg.downtime_ms != null ? `${(msg.downtime_ms / 1000).toFixed(1)}s` : '?'
        addLog('conectado', sede, `Socket recuperado — downtime=${downStr}${msg.is_proactive ? ' (proactivo)' : ''}`)
        addSessionLog(msg.numero, 'conectado', `Socket recuperado — downtime=${downStr}`)
      }

      // ── wa:recovery_complete ──
      if (msg.tipo === 'wa:recovery_complete') {
        if (s) { s.recovering = false; s.degraded = false; renderCards() }
        const ttf = msg.ttf_ms != null ? `${(msg.ttf_ms / 1000).toFixed(1)}s` : '?'
        addLog('conectado', sede, `Tráfico confirmado post-recovery — TTF=${ttf}${msg.is_proactive ? ' (proactivo)' : ''}`)
        addSessionLog(msg.numero, 'conectado', `Tráfico confirmado — TTF=${ttf}`)
      }

      // ── wa:sin_ack_warning ──
      if (msg.tipo === 'wa:sin_ack_warning') {
        if (s) {
          s.sinAck = true; s.sinAckCount = msg.count
          s.sinAckOldestAge = msg.oldestAgeMin; s.sinAckAt = new Date().toISOString()
          renderCards()
        }
        _playAlarm(); _notifyShell()
        addLog('warn', sede, `SIN ACK — ${msg.count} mensaje${msg.count !== 1 ? 's' : ''} sin confirmar · más antiguo: ${msg.oldestAgeMin} min`)
        addSessionLog(msg.numero, 'warn', `Sin ACK: ${msg.count} msgs · +${msg.oldestAgeMin} min`)
      }

    } catch {}
  }

  _ws.onclose = () => {
    setDot('desconectado')
    const delay = Math.min(1000 * Math.pow(2, _wsRetry), 30_000)
    _wsRetry++; setTimeout(connectWs, delay)
  }
  _ws.onerror = () => setDot('desconectado')
}

// ── Test de alarma ────────────────────────────────────────────────────────────
window._testAlarm = () => { _playAlarm(); _notifyShell() }

// ── Intervalos ────────────────────────────────────────────────────────────────
setInterval(() => {
  document.getElementById('mon-clock').textContent =
    new Date().toLocaleTimeString('es-CO', { hour12: false })
}, 1000)

setInterval(() => { if (sessions.size) renderCards() }, 10_000)

// ── Init ──────────────────────────────────────────────────────────────────────
document.getElementById('btn-refresh').addEventListener('click', async () => {
  await loadSessions()
  addLog('info', 'Monitor', 'Estado recargado desde Supabase')
})

document.getElementById('mon-clock').textContent = nowTime()
_loadFromStorage()
await loadSessions()
connectWs()
