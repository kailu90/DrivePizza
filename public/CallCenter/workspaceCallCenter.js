import { PBX_URL, WS_URL } from '../Api/config.js';
import { initPanel } from '../Shared/panelToggle.js';
import { initPbxPanel } from './pbxPanel.js?v=sip-activo';

const ENCABEZADO = `<header class="main-header no-print cc-workspace-header">
        <div class="header-left">
            <img src="../Imagenes/logo.png" alt="DrivePizza">
        </div>
        <div class="header-name">
            <button class="btn-home with-tooltip" data-tooltip="Regresar al Panel" id="btn-home">
                <svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 24 24"
                     fill="none" stroke="currentColor" stroke-width="2"
                     stroke-linecap="round" stroke-linejoin="round" class="icon-home">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
                    <polyline points="9 22 9 12 15 12 15 22"/>
                </svg>
            </button>
            <div class="header-username" id="username">—</div>
            __CIUDAD__
        </div>
        <div class="header-controls">
            __WA__
            <!-- Toggle PBX (mobile) -->
            <button class="btn-historial btn-panel-mobile with-tooltip" data-tooltip="Softphone" id="btn-open-pbx" aria-label="Abrir PBX" style="position:relative;">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.62 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 5.49 5.49l.98-.97a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21 16.92z"/>
                </svg>
                <span id="agents-badge-mobile" class="agents-badge" style="display:none;"></span>
            </button>
            <button id="btn-logout" class="header-link">
                <span class="logout-text">Cerrar Sesión</span>
                <svg class="logout-icon" xmlns="http://www.w3.org/2000/svg" width="22" height="22"
                     viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                     stroke-linecap="round" stroke-linejoin="round">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                    <polyline points="16 17 21 12 16 7"/>
                    <line x1="21" y1="12" x2="9" y2="12"/>
                </svg>
            </button>
        </div>
    </header>`;

const PANEL_PBX = `<div id="panel-pbx" class="side-panel collapsed">
            <div class="panel-header">
                <div id="sip-status">
                    <button class="panel-header__icon" id="strip-pbx" aria-label="Abrir Softphone">
                        <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.62 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.6a16 16 0 0 0 5.49 5.49l.98-.97a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 21 16.92z"/>
                        </svg>
                    </button>
                    <span id="sip-dot-hdr"></span>
                    <div id="sip-popover">
                        <div class="sip-pop-row">
                            <span class="sip-pop-label">Estado</span>
                            <span id="sip-pop-estado">—</span>
                        </div>
                        <div class="sip-pop-row">
                            <span class="sip-pop-label">Extensión</span>
                            <span id="sip-pop-ext">—</span>
                        </div>
                        <button id="btn-sip-reconectar">Reconectar</button>
                    </div>
                </div>
                <div class="panel-header__title pbx-hdr-info">
                    <span class="pbx-hdr-name" id="pbx-agent-name">Softphone</span>
                    <div class="pbx-hdr-sub">
                        <span class="pbx-hdr-ext" id="pbx-agent-ext"></span>
                        <button class="pbx-hdr-badge" id="pbx-hdr-badge" disabled>Desconectado</button>
                    </div>
                </div>
            </div>
            <!-- Asesores en línea -->
            <div id="panel-agents" style="display:none;">
                <button id="panel-agents-toggle" class="panel-agents-toggle">
                    <span>Asesores en línea</span>
                    <span id="panel-agents-count" class="panel-agents-count-badge"></span>
                    <svg class="panel-agents-arrow" xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                </button>
                <div id="panel-agents-list" class="agents-strip panel-agents-list" style="display:none;"></div>
            </div>
            <div class="panel-body" id="pbx-body"></div>
        </div><!-- /panel-pbx -->`;

export function montarCallCenter({ ciudad = false, whatsappMovil = false } = {}) {
    const encabezado = document.querySelector('[data-cc-encabezado]');
    const panel = document.querySelector('[data-cc-panel-pbx]');
    encabezado.outerHTML = ENCABEZADO
        .replace('__CIUDAD__', ciudad ? '<div class="ciudad-toggle" id="ciudad-toggle"></div>' : '')
        .replace('__WA__', whatsappMovil
            ? '<button type="button" class="btn-historial btn-panel-mobile with-tooltip" id="btn-open-wa" data-tooltip="WhatsApp" aria-label="Abrir WhatsApp">WA</button>'
            : '');
    panel.outerHTML = PANEL_PBX;
}

export function iniciarPanelTelefonia(clavePanel) {
    const panelPBX = initPanel('panel-pbx', 'strip-pbx', clavePanel);
    const pbxPanel = initPbxPanel('pbx-body');

    document.getElementById('btn-open-pbx')?.addEventListener('click', () => panelPBX?.toggle());

    document.getElementById('btn-sip-reconectar')?.addEventListener('click', e => {
        e.stopPropagation();
        if (window.parent !== window) window.parent.postMessage({ type: 'sip-reconnect' }, window.location.origin);
    });

    // ── Asesores en línea ─────────────────────────────────────────────────────────
    let panelAgentsExpanded = false;
    document.getElementById('panel-agents-toggle')?.addEventListener('click', () => {
        panelAgentsExpanded = !panelAgentsExpanded;
        document.getElementById('panel-agents-list').style.display = panelAgentsExpanded ? '' : 'none';
        document.querySelector('.panel-agents-arrow')?.classList.toggle('expanded', panelAgentsExpanded);
    });

    function chipInitials(name) {
        if (!name) return '?';
        return name.trim().split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2);
    }

    function fmtChipDur(secs) {
        const m = Math.floor(secs / 60);
        const s = String(secs % 60).padStart(2, '0');
        return `${m}:${s}`;
    }

    function buildChipsHTML(visibles) {
        return visibles.map(a => {
            const name = a.username || ('Ext. ' + a.extension);
            let cls, label;
            if (a.in_call)              { cls = 'chip-incall'; label = 'En llamada'; }
            else if (a.queue_connected) { cls = 'chip-queue';  label = 'Disponible'; }
            else if (a.sip_registered)  { cls = 'chip-paused'; label = 'Pausado'; }
            else                        { cls = 'chip-offline'; label = 'Desconectado'; }

            const timerAttr = a.in_call && a.hora_inicio
                ? `data-chip-inicio="${new Date(a.hora_inicio).getTime()}"`
                : '';
            const timerSpan = a.in_call && a.hora_inicio
                ? `<span class="chip-timer" ${timerAttr}>${fmtChipDur(Math.floor((Date.now() - new Date(a.hora_inicio).getTime()) / 1000))}</span>`
                : '';
            const ivrBadge = a.ivr_connected
                ? `<span class="chip-ivr-badge">📞 IVR</span>`
                : '';

            return `<div class="agent-chip ${cls}">
                <div class="chip-avatar">${chipInitials(a.username)}</div>
                <div class="chip-info">
                    <span class="chip-name">${name}</span>
                    <span class="chip-status">${label}${timerSpan}</span>
                </div>
                ${ivrBadge}
            </div>`;
        }).join('');
    }

    setInterval(() => {
        document.querySelectorAll('[data-chip-inicio]').forEach(el => {
            const t = parseInt(el.dataset.chipInicio, 10);
            if (!isNaN(t)) el.textContent = fmtChipDur(Math.floor((Date.now() - t) / 1000));
        });
    }, 1000);

    async function loadAgentStrip() {
        try {
            const r = await fetch(`${PBX_URL}/pbx/agents/status`);
            if (!r.ok) return;
            const agents   = await r.json();
            const visibles = agents.filter(a => a.queue_connected || a.in_call || a.ivr_connected);

            const badge = document.getElementById('agents-badge-mobile');
            if (badge) { badge.textContent = visibles.length; badge.style.display = visibles.length > 0 ? 'flex' : 'none'; }

            const panelAgents = document.getElementById('panel-agents');
            const panelList   = document.getElementById('panel-agents-list');
            const panelCount  = document.getElementById('panel-agents-count');
            if (panelAgents) {
                panelAgents.style.display = visibles.length ? '' : 'none';
                if (panelCount) panelCount.textContent = visibles.length;
                if (panelList)  panelList.innerHTML    = buildChipsHTML(visibles);
            }
        } catch { /* sin red */ }
    }

    loadAgentStrip();
    setInterval(loadAgentStrip, 10000);

    (function initStripWs() {
        const ws = new WebSocket(WS_URL);
        ws.onopen = () => loadAgentStrip();
        ws.onmessage = e => {
            try {
                const { tipo } = JSON.parse(e.data);
                if (tipo === 'pbx:llamada' || tipo === 'pbx:sesion') loadAgentStrip();
            } catch {}
        };
        ws.onclose = () => setTimeout(initStripWs, 5000);
    })();

    // ── Estado SIP desde el shell padre ─────────────────────────────────────────
    const SIP_LABELS_H = { registered: 'Registrado', ringing: 'Llamada entrante', incall: 'En llamada', offline: 'Desconectado' };
    window.addEventListener('message', e => {
        if (e.source !== window.parent || e.origin !== window.location.origin || e.data?.type !== 'sip-state') return;
        const { state, extension, username, callerNumber, remoteUser } = e.data;
        const dotEl   = document.getElementById('sip-dot-hdr');
        const stripEl = document.getElementById('strip-pbx');
        if (!dotEl) return;
        dotEl.style.display = 'block';
        if (state === 'ringing' || state === 'incall') dotEl.className = state;
        stripEl?.classList.remove('sip-ringing', 'sip-incall');
        if (state === 'ringing') stripEl?.classList.add('sip-ringing');
        if (state === 'incall')  stripEl?.classList.add('sip-incall');
        document.getElementById('sip-pop-estado').textContent = SIP_LABELS_H[state] || state;
        document.getElementById('sip-pop-ext').textContent    = extension || '—';
        pbxPanel?.update(state, { extension, username, callerNumber, remoteUser });
    });

    if (window.parent !== window) {
        window.parent.postMessage({ type: 'frame-ready' }, window.location.origin);
    }
}
