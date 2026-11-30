import { supabase } from '../Api/supabaseConfig.js';
import { CargarHeader, CargarSidebar, capitalizarSede } from '../DrivePizza/Shared/components.js';
import { verificarAccesoPlanta } from '../Auth/plantaAuth.js';
CargarSidebar();

// ── Estado ────────────────────────────────────────────────────────────────────
let allPremios      = [];
let allRedenciones  = [];
let editingPremioId = null;
let clienteEncontrado = null;

// ── Auth guard ────────────────────────────────────────────────────────────────
verificarAccesoPlanta(async ({ username, sede }) => {
    CargarHeader(capitalizarSede(sede));
    initTabs();
    await Promise.all([loadConfig(), loadStats()]);
    await loadPremios();
});

// ── Page transition ───────────────────────────────────────────────────────────
window.addEventListener('load', () => {
    const t = document.getElementById('pw-page-transition');
    if (t) setTimeout(() => t.classList.add('pw-page-transition--done'), 400);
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
    document.querySelectorAll('.fid-tab').forEach(b =>
        b.classList.toggle('fid-tab--active', b.dataset.tab === tab));
    document.querySelectorAll('.fid-section').forEach(s =>
        s.classList.toggle('fid-section--active', s.id === `tab-${tab}`));

    if (tab === 'redenciones') await loadRedenciones();
    if (tab === 'bonos')       await loadBonosRecientes();
}

// ══════════════════════════════════════════════════════════════════════════════
// TAB: CONFIGURACION
// ══════════════════════════════════════════════════════════════════════════════
async function loadConfig() {
    const { data } = await supabase.from('fid_config').select('*').eq('id', 1).maybeSingle();
    if (!data) return;
    document.getElementById('cfg-pesos').value = data.pesos_por_punto ?? '';
    document.getElementById('cfg-dias').value  = data.dias_vigencia   ?? '';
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
    const pesos = parseInt(document.getElementById('cfg-pesos').value);
    const dias  = parseInt(document.getElementById('cfg-dias').value);
    const msg   = document.getElementById('cfg-msg');
    if (!pesos || !dias) { showMsg(msg, 'Completa ambos campos', 'error'); return; }

    const { error } = await supabase
        .from('fid_config')
        .upsert({ id: 1, pesos_por_punto: pesos, dias_vigencia: dias }, { onConflict: 'id' });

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
                <button class="fid-toggle-btn ${p.activo ? 'fid-toggle-btn--on' : 'fid-toggle-btn--off'}"
                    data-id="${p.id}" data-activo="${p.activo}">
                    ${p.activo ? 'Activo' : 'Inactivo'}
                </button>
            </td>
            <td class="ap-col-center">
                <button class="ap-btn ap-btn--ghost ap-btn--sm" data-edit-premio="${p.id}">Editar</button>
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
    editingPremioId = id;
    const modal  = document.getElementById('premio-modal');
    const p      = id != null ? allPremios.find(x => x.id === id) : null;

    document.getElementById('premio-modal-title').textContent = p ? 'Editar premio' : 'Nuevo premio';
    document.getElementById('btn-delete-premio').style.display = p ? 'inline-flex' : 'none';

    document.getElementById('f-premio-nombre').value  = p?.nombre              ?? '';
    document.getElementById('f-premio-desc').value    = p?.descripcion          ?? '';
    document.getElementById('f-premio-tipo').value    = p?.tipo                 ?? '';
    document.getElementById('f-premio-puntos').value  = p?.puntos_requeridos    ?? '';
    document.getElementById('f-premio-valor').value   = p?.valor_descuento      ?? '';
    document.getElementById('f-premio-stock').value   = p?.stock               ?? '';
    document.getElementById('f-premio-imagen').value  = p?.imagen_url          ?? '';
    document.getElementById('f-premio-activo').value  = String(p?.activo ?? true);
    document.getElementById('premio-modal-error').textContent = '';

    toggleCampoDescuento(p?.tipo ?? '');
    modal.showModal();
}

document.getElementById('f-premio-tipo').addEventListener('change', e => toggleCampoDescuento(e.target.value));

function toggleCampoDescuento(tipo) {
    document.getElementById('campo-valor-descuento').style.display = tipo === 'descuento' ? '' : 'none';
}

document.getElementById('btn-cancelar-premio').addEventListener('click', () => {
    document.getElementById('premio-modal').close();
});

document.getElementById('btn-delete-premio').addEventListener('click', async () => {
    if (!editingPremioId) return;
    if (!confirm('Eliminar este premio? Esta accion no se puede deshacer.')) return;
    const { error } = await supabase.from('fid_premios').delete().eq('id', editingPremioId);
    if (error) { document.getElementById('premio-modal-error').textContent = error.message; return; }
    document.getElementById('premio-modal').close();
    await loadPremios();
});

document.getElementById('premio-form').addEventListener('submit', async e => {
    e.preventDefault();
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
    const estado = document.getElementById('red-filtro-estado').value;
    const buscar = document.getElementById('red-filtro-buscar').value.trim().toLowerCase();

    let q = supabase
        .from('fid_redempciones')
        .select(`id, codigo, puntos_usados, estado, created_at,
                 clientes!fid_redempciones_cliente_id_fkey(nombre, telefono),
                 fid_premios!fid_redempciones_premio_id_fkey(nombre)`)
        .order('created_at', { ascending: false })
        .limit(200);

    if (estado) q = q.eq('estado', estado);

    const { data, error } = await q;
    if (error) { renderRedError(error.message); return; }

    allRedenciones = (data || []).filter(r => {
        if (!buscar) return true;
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
                <br><small class="fid-muted">${r.clientes?.telefono ?? ''}</small>
            </td>
            <td>${escHtml(r.fid_premios?.nombre ?? '—')}</td>
            <td class="ap-col-num">${(r.puntos_usados ?? 0).toLocaleString('es-CO')}</td>
            <td>${badgeEstado(r.estado)}</td>
            <td>${formatFecha(r.created_at)}</td>
            <td class="ap-col-center">
                ${r.estado === 'activo'
                    ? `<button class="ap-btn ap-btn--primary ap-btn--sm" data-usar-red="${r.id}">Marcar usado</button>
                       <button class="ap-btn ap-btn--ghost ap-btn--sm" data-anular-red="${r.id}">Anular</button>`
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

document.getElementById('red-tbody').addEventListener('click', async e => {
    const usarBtn   = e.target.closest('[data-usar-red]');
    const anularBtn = e.target.closest('[data-anular-red]');
    if (usarBtn)   await cambiarEstadoRed(parseInt(usarBtn.dataset.usarRed),     'usado');
    if (anularBtn) await cambiarEstadoRed(parseInt(anularBtn.dataset.anularRed), 'anulado');
});

async function cambiarEstadoRed(id, nuevoEstado) {
    const { error } = await supabase.from('fid_redempciones').update({ estado: nuevoEstado }).eq('id', id);
    if (error) alert('Error: ' + error.message);
    else await loadRedenciones();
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

// ══════════════════════════════════════════════════════════════════════════════
// TAB: BONOS / AJUSTES
// ══════════════════════════════════════════════════════════════════════════════
document.getElementById('btn-buscar-cliente').addEventListener('click', buscarCliente);
document.getElementById('bono-tel').addEventListener('keydown', e => { if (e.key === 'Enter') buscarCliente(); });

async function buscarCliente() {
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
    fieldsEl.style.display = '';
}

document.getElementById('btn-dar-bono').addEventListener('click', async () => {
    if (!clienteEncontrado) return;
    const puntos = parseInt(document.getElementById('bono-puntos').value);
    const motivo = document.getElementById('bono-motivo').value.trim();
    const msgEl  = document.getElementById('bono-msg');
    msgEl.textContent = '';

    if (!puntos) { showMsg(msgEl, 'Ingresa una cantidad de puntos diferente de 0', 'error'); return; }

    const { data, error } = await supabase.rpc('fid_admin_dar_bono', {
        p_telefono: clienteEncontrado.telefono,
        p_puntos:   puntos,
        p_motivo:   motivo || 'Ajuste manual',
    });

    if (error) { showMsg(msgEl, error.message, 'error'); return; }

    showMsg(msgEl,
        `Listo. Saldo anterior: ${data.saldo_anterior} pts → Nuevo saldo: ${data.nuevo_saldo} pts`,
        'ok'
    );
    clienteEncontrado.puntos_saldo = data.nuevo_saldo;
    document.getElementById('bono-cliente-saldo').textContent =
        data.nuevo_saldo.toLocaleString('es-CO') + ' pts';
    document.getElementById('bono-puntos').value = '';
    document.getElementById('bono-motivo').value = '';
    await loadBonosRecientes();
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
    return new Date(iso).toLocaleString('es-CO', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
}

function showMsg(el, text, tipo) {
    el.textContent = text;
    el.className   = `fid-msg fid-msg--${tipo}`;
    if (tipo === 'ok') setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, 4000);
}
