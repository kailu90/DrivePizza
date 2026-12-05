import { supabase } from '../Api/supabaseConfig.js';
import { revelarSplash } from '../DrivePizza/Shared/components.js';
import { initNavButtons } from './navCallCenter.js';
import { openBarriosModal } from './modalBarrios.js';
import { montarCallCenter, iniciarPanelTelefonia } from './workspaceCallCenter.js?v=sip-activo';
import { formatearFechaColombia } from '../Shared/fechasColombia.js';
import { abrirDialogoEdicion } from '../Planta/modalEdicion.js';
import { ROLES_FIDELIZACION, ROLES_FIDELIZACION_ADMIN } from './fidelizacionAcceso.js';

// ── Estado ────────────────────────────────────────────────────────────────────
let allPremios      = [];
let allRedenciones  = [];
let editingPremioId = null;
let clienteEncontrado = null;
let rolFidelizacion = '';
let esAdmin = false;
let configId = null;
let consultaRedenciones = 0;
const redencionesEnCurso = new Set();

// ── Auth guard ────────────────────────────────────────────────────────────────
async function iniciarFidelizacion() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { window.top.location.href = '../index.html'; return; }
    const { data: perfil } = await supabase.from('usuarios').select('rol, username, active').eq('id', user.id).single();
    if (!perfil?.active || !ROLES_FIDELIZACION.includes(perfil.rol)) {
        window.location.href = './callcenter.html';
        return;
    }

    rolFidelizacion = perfil.rol;
    esAdmin = ROLES_FIDELIZACION_ADMIN.includes(rolFidelizacion);
    const enIframe = window.parent !== window;
    const enviarAlShell = mensaje => window.parent.postMessage(mensaje, window.location.origin);
    montarCallCenter({ whatsappMovil: enIframe });
    document.getElementById('username').textContent = perfil.username || '—';
    document.getElementById('btn-home').addEventListener('click', () => {
        if (enIframe) enviarAlShell({ type: 'nav-switch', page: 'home' });
        else window.location.href = './callcenter.html';
    });
    document.getElementById('btn-logout').addEventListener('click', async () => {
        if (!confirm('¿Cerrar sesión?')) return;
        await supabase.auth.signOut();
        if (enIframe) enviarAlShell({ type: 'logout' });
        else window.location.href = '../index.html';
    });
    initNavButtons('fidelizacion', { onBarrios: openBarriosModal });
    iniciarPanelTelefonia('dp_panel_pbx');
    if (enIframe) {
        document.getElementById('btn-open-wa').addEventListener('click', () => enviarAlShell({ type: 'wa-toggle' }));
        enviarAlShell({ type: 'wa-visible', show: true });
    }
    if (esAdmin) {
        document.querySelectorAll('[data-fid-admin]').forEach(control => { control.hidden = false; });
        document.getElementById('fid-tab-clientes').textContent = 'Bonos / Ajustes';
        document.getElementById('fid-titulo-clientes').textContent = 'Dar / Ajustar puntos a un cliente';
    }
    initTabs();
    document.getElementById('fid-contenido').hidden = false;
    document.getElementById('fid-interfaz').hidden = false;
    document.body.classList.add('loaded');
    revelarSplash();
    await switchTab('redenciones');
}

iniciarFidelizacion().catch(error => {
    console.error('Error al iniciar Fidelización:', error);
    window.location.href = './callcenter.html';
});

// ══════════════════════════════════════════════════════════════════════════════
// TABS
// ══════════════════════════════════════════════════════════════════════════════
function initTabs() {
    document.querySelectorAll('.fid-tab').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
}

async function switchTab(tab) {
    if (!rolFidelizacion || (tab === 'config' && !esAdmin)) return;
    document.querySelectorAll('.fid-tab').forEach(b => {
        const activo = b.dataset.tab === tab;
        b.classList.toggle('fid-tab--active', activo);
        b.setAttribute('aria-selected', String(activo));
    });
    document.querySelectorAll('.fid-section').forEach(s =>
        s.classList.toggle('fid-section--active', s.id === `tab-${tab}`));

    if (tab === 'redenciones') await loadRedenciones();
    if (tab === 'premios') await loadPremios();
    if (tab === 'config') await Promise.all([loadConfig(), loadStats()]);
    if (tab === 'bonos' && esAdmin) await loadBonosRecientes();
}

// ══════════════════════════════════════════════════════════════════════════════
// TAB: CONFIGURACION
// ══════════════════════════════════════════════════════════════════════════════
async function loadConfig() {
    const { data, error } = await supabase.from('fid_config')
        .select('id, pesos_por_punto, puntos_expiran_dias').is('sede', null).maybeSingle();
    configId = data?.id ?? null;
    if (error || !data) {
        showMsg(document.getElementById('cfg-msg'), 'No se pudo cargar la configuración global.', 'error');
        return;
    }
    document.getElementById('cfg-pesos').value = data.pesos_por_punto ?? '';
    document.getElementById('cfg-dias').value  = data.puntos_expiran_dias ?? '';
}

async function loadStats() {
    const { data } = await supabase
        .from('clientes')
        .select('nivel')
        .gt('puntos_saldo', 0);
    if (!data) return;
    const counts = { bronce: 0, plata: 0, oro: 0, platino: 0 };
    data.forEach(r => { if (r.nivel in counts) counts[r.nivel]++; });
    document.getElementById('stat-total').textContent   = data.length;
    document.getElementById('stat-bronce').textContent  = counts.bronce;
    document.getElementById('stat-plata').textContent   = counts.plata;
    document.getElementById('stat-oro').textContent     = counts.oro;
    document.getElementById('stat-platino').textContent = counts.platino;
}

document.getElementById('form-config').addEventListener('submit', async e => {
    e.preventDefault();
    if (!esAdmin || configId === null) return;
    const pesos = parseInt(document.getElementById('cfg-pesos').value);
    const dias  = parseInt(document.getElementById('cfg-dias').value);
    const msg   = document.getElementById('cfg-msg');
    if (!pesos || !dias) { showMsg(msg, 'Completa ambos campos', 'error'); return; }

    const { error } = await supabase
        .from('fid_config')
        .update({ pesos_por_punto: pesos, puntos_expiran_dias: dias }).eq('id', configId);

    if (error) showMsg(msg, 'Error al guardar: ' + error.message, 'error');
    else       showMsg(msg, 'Configuracion guardada', 'ok');
});

// ══════════════════════════════════════════════════════════════════════════════
// TAB: PREMIOS
// ══════════════════════════════════════════════════════════════════════════════
async function loadPremios() {
    const { data, error } = await supabase
        .from('fid_premios')
        .select('*')
        .order('puntos_requeridos');
    if (error) { renderPremiosError(error.message); return; }
    allPremios = data || [];
    renderPremiosTable();
}

function renderPremiosTable() {
    const tbody = document.getElementById('premios-tbody');
    document.getElementById('premios-count').textContent =
        `${allPremios.length} premio${allPremios.length !== 1 ? 's' : ''}`;
    if (!allPremios.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="ap-empty">Sin premios registrados</td></tr>';
        return;
    }
    tbody.innerHTML = allPremios.map(p => `
        <tr>
            <td>${escHtml(p.nombre)}</td>
            <td>${labelTipo(p.tipo)}</td>
            <td class="ap-col-num">${p.puntos_requeridos.toLocaleString('es-CO')}</td>
            <td class="ap-col-num">${p.stock == null ? '&infin;' : p.stock}</td>
            <td class="ap-col-center">
                ${esAdmin ? `<button class="fid-toggle-btn ${p.activo ? 'fid-toggle-btn--on' : 'fid-toggle-btn--off'}"
                    data-id="${p.id}" data-activo="${p.activo}">
                    ${p.activo ? 'Activo' : 'Inactivo'}
                </button>` : 'Activo'}
            </td>
            <td class="ap-col-center">
                ${esAdmin ? `<button class="ap-btn ap-btn--edit" data-edit-premio="${p.id}">Editar</button>` : '—'}
            </td>
        </tr>
    `).join('');
}

function renderPremiosError(msg) {
    document.getElementById('premios-tbody').innerHTML =
        `<tr><td colspan="6" class="ap-error">${escHtml(msg)}</td></tr>`;
}

function labelTipo(tipo) {
    const map = {
        producto_gratis: 'Producto gratis',
        descuento:       'Descuento $',
        envio_gratis:    'Domicilio gratis',
        experiencia:     'Experiencia',
    };
    return map[tipo] || tipo;
}

// Delegacion de eventos — tabla premios
document.getElementById('premios-tbody').addEventListener('click', e => {
    if (!esAdmin) return;
    const editBtn   = e.target.closest('[data-edit-premio]');
    const toggleBtn = e.target.closest('.fid-toggle-btn');
    if (editBtn)   abrirModalPremio(parseInt(editBtn.dataset.editPremio));
    if (toggleBtn) toggleActivoPremio(parseInt(toggleBtn.dataset.id), toggleBtn.dataset.activo === 'true');
});

async function toggleActivoPremio(id, activo) {
    await supabase.from('fid_premios').update({ activo: !activo }).eq('id', id);
    await loadPremios();
}

// ── Modal premio ──────────────────────────────────────────────────────────────
document.getElementById('btn-nuevo-premio').addEventListener('click', () => abrirModalPremio(null));

function abrirModalPremio(id) {
    if (!esAdmin) return;
    editingPremioId = id;
    const modal  = document.getElementById('premio-modal');
    const p      = id != null ? allPremios.find(x => x.id === id) : null;

    document.getElementById('btn-delete-premio').style.display = p ? 'inline-flex' : 'none';

    document.getElementById('f-premio-nombre').value  = p?.nombre              ?? '';
    document.getElementById('f-premio-desc').value    = p?.descripcion          ?? '';
    document.getElementById('f-premio-tipo').value    = p?.tipo                 ?? '';
    document.getElementById('f-premio-puntos').value  = p?.puntos_requeridos    ?? '';
    document.getElementById('f-premio-valor').value   = p?.valor_descuento      ?? '';
    document.getElementById('f-premio-stock').value   = p?.stock               ?? '';
    document.getElementById('f-premio-imagen').value  = p?.imagen_url          ?? '';
    document.getElementById('f-premio-activo').value  = String(p?.activo ?? true);
    toggleCampoDescuento(p?.tipo ?? '');
    abrirDialogoEdicion(modal, document.getElementById('premio-modal-title'),
        p ? 'Editar premio' : 'Nuevo premio', document.getElementById('premio-modal-error'));
}

document.getElementById('f-premio-tipo').addEventListener('change', e => toggleCampoDescuento(e.target.value));

function toggleCampoDescuento(tipo) {
    document.getElementById('campo-valor-descuento').style.display = tipo === 'descuento' ? '' : 'none';
}

document.getElementById('btn-cancelar-premio').addEventListener('click', () => {
    document.getElementById('premio-modal').close();
});

document.getElementById('btn-delete-premio').addEventListener('click', async () => {
    if (!esAdmin || !editingPremioId) return;
    if (!confirm('Eliminar este premio? Esta accion no se puede deshacer.')) return;
    const { error } = await supabase.from('fid_premios').delete().eq('id', editingPremioId);
    if (error) { document.getElementById('premio-modal-error').textContent = error.message; return; }
    document.getElementById('premio-modal').close();
    await loadPremios();
});

document.getElementById('premio-form').addEventListener('submit', async e => {
    e.preventDefault();
    if (!esAdmin) return;
    const errEl  = document.getElementById('premio-modal-error');
    errEl.textContent = '';

    const nombre = document.getElementById('f-premio-nombre').value.trim();
    const tipo   = document.getElementById('f-premio-tipo').value;
    const puntos = parseInt(document.getElementById('f-premio-puntos').value);
    if (!nombre || !tipo || !puntos) {
        errEl.textContent = 'Nombre, tipo y puntos son obligatorios';
        return;
    }

    const payload = {
        nombre,
        descripcion:       document.getElementById('f-premio-desc').value.trim()  || null,
        tipo,
        puntos_requeridos: puntos,
        valor_descuento:   parseInt(document.getElementById('f-premio-valor').value)  || null,
        stock:             parseInt(document.getElementById('f-premio-stock').value)  || null,
        imagen_url:        document.getElementById('f-premio-imagen').value.trim()   || null,
        activo:            document.getElementById('f-premio-activo').value === 'true',
    };

    const { error } = editingPremioId
        ? await supabase.from('fid_premios').update(payload).eq('id', editingPremioId)
        : await supabase.from('fid_premios').insert(payload);

    if (error) { errEl.textContent = error.message; return; }
    document.getElementById('premio-modal').close();
    await loadPremios();
});

// ══════════════════════════════════════════════════════════════════════════════
// TAB: REDENCIONES
// ══════════════════════════════════════════════════════════════════════════════
async function loadRedenciones() {
    if (!rolFidelizacion) return;
    const consulta = ++consultaRedenciones;
    const estado = document.getElementById('red-filtro-estado').value;
    const ahora = new Date().toISOString();
    const buscar = document.getElementById('red-filtro-buscar').value.trim().toLowerCase();
    const tel = buscar.replace(/\D/g, '').slice(-10);
    const porTelefono = tel.length === 10 && /^[+\d\s()-]+$/.test(buscar);
    const clienteJoin = porTelefono ? 'clientes!fid_redempciones_cliente_id_fkey!inner'
        : 'clientes!fid_redempciones_cliente_id_fkey';

    let q = supabase
        .from('fid_redempciones')
        .select(`id, codigo, puntos_usados, estado, expira_at, created_at,
                 ${clienteJoin}(nombre, telefono),
                 fid_premios!fid_redempciones_premio_id_fkey(nombre)`)
        .order('created_at', { ascending: false })
        .limit(200);

    if (estado === 'activo') {
        q = q.eq('estado', 'activo').or(`expira_at.is.null,expira_at.gt.${ahora}`);
    } else if (estado === 'expirado') {
        q = q.or(`estado.eq.expirado,and(estado.eq.activo,expira_at.lte.${ahora})`);
    } else if (estado) {
        q = q.eq('estado', estado);
    }
    if (porTelefono) q = q.eq('clientes.telefono', tel);
    else if (/^[a-f\d]{8}$/i.test(buscar)) q = q.eq('codigo', buscar.toUpperCase());

    const { data, error } = await q;
    if (consulta !== consultaRedenciones) return;
    if (error) { renderRedError(error.message); return; }

    allRedenciones = (data || []).filter(r => {
        if (!buscar || porTelefono) return true;
        const cli = (r.clientes?.nombre   ?? '').toLowerCase();
        const tel = (r.clientes?.telefono ?? '');
        const cod = (r.codigo             ?? '').toLowerCase();
        return cli.includes(buscar) || tel.includes(buscar) || cod.includes(buscar);
    });
    renderRedenciones();
}

function renderRedenciones() {
    const tbody = document.getElementById('red-tbody');
    document.getElementById('red-count').textContent =
        `${allRedenciones.length} redencion${allRedenciones.length !== 1 ? 'es' : ''}`;
    if (!allRedenciones.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="ap-empty">Sin redenciones</td></tr>';
        return;
    }
    tbody.innerHTML = allRedenciones.map(r => `
        <tr>
            <td><code class="fid-code">${escHtml(r.codigo)}</code></td>
            <td>
                ${escHtml(r.clientes?.nombre ?? '—')}
                <br><small class="fid-muted">${escHtml(r.clientes?.telefono ?? '')}</small>
            </td>
            <td>${escHtml(r.fid_premios?.nombre ?? '—')}</td>
            <td class="ap-col-num">${(r.puntos_usados ?? 0).toLocaleString('es-CO')}</td>
            <td>${badgeEstado(estadoRedencion(r))}</td>
            <td>${formatFecha(r.created_at)}</td>
            <td class="ap-col-center">
                ${r.estado === 'activo'
                    ? `${estadoRedencion(r) === 'activo'
                            ? `<button type="button" class="ap-btn ap-btn--primary ap-btn--sm" data-usar-red="${r.id}" ${redencionesEnCurso.has(r.id) ? 'disabled' : ''}>Confirmar canje</button>`
                            : '<span class="fid-muted">Vencido</span>'}
                       ${esAdmin ? `<button type="button" class="ap-btn ap-btn--ghost ap-btn--sm" data-anular-red="${r.id}" ${redencionesEnCurso.has(r.id) ? 'disabled' : ''}>Anular</button>` : ''}`
                    : '<span class="fid-muted">—</span>'}
            </td>
        </tr>
    `).join('');
}

function renderRedError(msg) {
    document.getElementById('red-tbody').innerHTML =
        `<tr><td colspan="7" class="ap-error">${escHtml(msg)}</td></tr>`;
}

document.getElementById('red-filtro-estado').addEventListener('change', loadRedenciones);
document.getElementById('red-filtro-buscar').addEventListener('input',  loadRedenciones);
document.getElementById('red-actualizar').addEventListener('click', loadRedenciones);

document.getElementById('red-tbody').addEventListener('click', async e => {
    const usarBtn   = e.target.closest('[data-usar-red]');
    const anularBtn = e.target.closest('[data-anular-red]');
    if (usarBtn) await cambiarEstadoRed(usarBtn.dataset.usarRed, 'usado');
    if (anularBtn && esAdmin) await cambiarEstadoRed(anularBtn.dataset.anularRed, 'anulado');
});

async function cambiarEstadoRed(id, nuevoEstado) {
    if (!rolFidelizacion || redencionesEnCurso.has(id)) return;
    const mensaje = document.getElementById('red-msg');
    redencionesEnCurso.add(id);
    mensaje.textContent = '';
    renderRedenciones();

    try {
        const { data, error } = await supabase.rpc('fid_callcenter_estado_redencion', { p_id: id, p_estado: nuevoEstado });
        if (error) throw error;
        if (data) {
            showMsg(mensaje, nuevoEstado === 'usado' ? 'Canje confirmado.' : 'Canje anulado.', 'ok');
        } else {
            showMsg(mensaje, 'El canje ya fue atendido o está vencido.', 'error');
        }
        await loadRedenciones();
    } catch (error) {
        console.error('Error actualizando la redención:', error);
        showMsg(mensaje, 'No se pudo actualizar el canje.', 'error');
    } finally {
        redencionesEnCurso.delete(id);
        if (allRedenciones.some(redencion => redencion.id === id)) {
            const controles = document.querySelectorAll(`[data-usar-red="${id}"], [data-anular-red="${id}"]`);
            controles.forEach(control => { control.disabled = false; });
        }
    }
}

function badgeEstado(estado) {
    const cls = {
        activo:   'fid-badge--activo',
        usado:    'fid-badge--usado',
        expirado: 'fid-badge--expirado',
        anulado:  'fid-badge--anulado',
    };
    return `<span class="fid-badge ${cls[estado] ?? ''}">${estado}</span>`;
}

function estadoRedencion(redencion) {
    return redencion.estado === 'activo' && redencion.expira_at && Date.parse(redencion.expira_at) <= Date.now()
        ? 'expirado'
        : redencion.estado;
}

// ══════════════════════════════════════════════════════════════════════════════
// TAB: BONOS / AJUSTES
// ══════════════════════════════════════════════════════════════════════════════
document.getElementById('btn-buscar-cliente').addEventListener('click', buscarCliente);
document.getElementById('bono-tel').addEventListener('keydown', e => { if (e.key === 'Enter') buscarCliente(); });

async function buscarCliente() {
    if (!rolFidelizacion) return;
    const tel = document.getElementById('bono-tel').value.replace(/\D/g, '').slice(-10);
    if (tel.length < 7) { alert('Ingresa un telefono valido'); return; }

    const { data, error } = await supabase
        .from('clientes')
        .select('id, nombre, telefono, puntos_saldo, nivel')
        .eq('telefono', tel)
        .maybeSingle();

    const infoEl   = document.getElementById('bono-cliente-info');
    const fieldsEl = document.getElementById('bono-form-fields');
    const msgEl    = document.getElementById('bono-msg');
    msgEl.textContent = '';

    if (error || !data) {
        clienteEncontrado = null;
        infoEl.style.display   = 'none';
        fieldsEl.style.display = 'none';
        alert('No se encontro cliente con ese telefono');
        return;
    }

    clienteEncontrado = data;
    document.getElementById('bono-cliente-nombre').textContent =
        data.nombre || '(sin nombre)';
    document.getElementById('bono-cliente-saldo').textContent =
        (data.puntos_saldo ?? 0).toLocaleString('es-CO') + ' pts';
    document.getElementById('bono-cliente-nivel').textContent = data.nivel ?? 'bronce';
    infoEl.style.display   = '';
    fieldsEl.style.display = esAdmin ? '' : 'none';
}

document.getElementById('btn-dar-bono').addEventListener('click', async event => {
    const boton = event.currentTarget;
    if (!esAdmin || !clienteEncontrado || boton.disabled) return;
    const puntos = parseInt(document.getElementById('bono-puntos').value);
    const motivo = document.getElementById('bono-motivo').value.trim();
    const msgEl  = document.getElementById('bono-msg');
    msgEl.textContent = '';

    if (!puntos) { showMsg(msgEl, 'Ingresa una cantidad de puntos diferente de 0', 'error'); return; }

    boton.disabled = true;
    try {
        const cliente = clienteEncontrado;
        const { data, error } = await supabase.rpc('fid_callcenter_dar_bono', {
            p_telefono: cliente.telefono,
            p_puntos: puntos,
            p_motivo: motivo || 'Ajuste manual',
        });
        if (error) throw error;

        if (cliente === clienteEncontrado) {
            showMsg(msgEl,
                `Listo. Saldo anterior: ${data.saldo_anterior} pts → Nuevo saldo: ${data.nuevo_saldo} pts`,
                'ok'
            );
            cliente.puntos_saldo = data.nuevo_saldo;
            document.getElementById('bono-cliente-saldo').textContent = data.nuevo_saldo.toLocaleString('es-CO') + ' pts';
            document.getElementById('bono-puntos').value = '';
            document.getElementById('bono-motivo').value = '';
        }
        await loadBonosRecientes();
    } catch (error) {
        showMsg(msgEl, error.message, 'error');
    } finally {
        boton.disabled = false;
    }
});

async function loadBonosRecientes() {
    const { data, error } = await supabase
        .from('fid_movimientos')
        .select(`id, tipo, puntos, descripcion, created_at,
                 clientes!fid_movimientos_cliente_id_fkey(nombre, telefono)`)
        .in('tipo', ['bono', 'ajuste'])
        .order('created_at', { ascending: false })
        .limit(50);

    const tbody = document.getElementById('bonos-tbody');
    if (error) {
        tbody.innerHTML = `<tr><td colspan="6" class="ap-error">${escHtml(error.message)}</td></tr>`;
        return;
    }
    if (!data?.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="ap-empty">Sin registros</td></tr>';
        return;
    }
    tbody.innerHTML = data.map(m => `
        <tr>
            <td>${escHtml(m.clientes?.nombre ?? '—')}</td>
            <td>${m.clientes?.telefono ?? ''}</td>
            <td>${m.tipo === 'bono' ? 'Bono' : 'Ajuste'}</td>
            <td class="ap-col-num ${m.puntos > 0 ? 'fid-pts--pos' : 'fid-pts--neg'}">
                ${m.puntos > 0 ? '+' : ''}${m.puntos.toLocaleString('es-CO')}
            </td>
            <td>${escHtml(m.descripcion ?? '')}</td>
            <td>${formatFecha(m.created_at)}</td>
        </tr>
    `).join('');
}

// ══════════════════════════════════════════════════════════════════════════════
// HELPERS
// ══════════════════════════════════════════════════════════════════════════════
function escHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function formatFecha(iso) {
    if (!iso) return '—';
    return formatearFechaColombia(iso, {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
}

function showMsg(el, text, tipo) {
    el.textContent = text;
    el.className   = `fid-msg fid-msg--${tipo}`;
    if (tipo === 'ok') setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, 4000);
}
