/* ============================================================
   Drive Pizza — Servicio de sincronización: localStorage ↔ Supabase
   Paso 11: cuando el usuario está autenticado, Supabase es
   la fuente de verdad. Sin sesión → localStorage.
   ============================================================ */

import { supabase } from '../../Api/supabaseConfig.js';

const LS_DIRS   = 'dp_user_direcciones';
const LS_SYNCED = 'dp_synced_for'; // almacena el clienteId ya migrado

let _cidCache = null;

/* ── Cliente ID ───────────────────────────────────────────── */

async function _getClienteId() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) { _cidCache = null; return null; }
  if (_cidCache) return _cidCache;
  const { data } = await supabase
    .from('clientes').select('id').eq('auth_uid', session.user.id).maybeSingle();
  _cidCache = data?.id ?? null;
  return _cidCache;
}

/* ── Helpers localStorage ─────────────────────────────────── */

function _lsObtener(clave) {
  try { return JSON.parse(localStorage.getItem(clave) || '[]'); } catch { return []; }
}

function _lsGuardar(clave, arr) {
  localStorage.setItem(clave, JSON.stringify(arr));
}

function _generarId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/* ── Migración LS → Supabase (una sola vez por cliente) ───── */

export async function sincronizarAlLogin(clienteId) {
  if (!clienteId) return;
  if (localStorage.getItem(LS_SYNCED) === clienteId) return; // ya migrado

  _cidCache = clienteId;

  await _migrarDirecciones(clienteId);

  localStorage.setItem(LS_SYNCED, clienteId);
}

async function _migrarDirecciones(clienteId) {
  const local = _lsObtener(LS_DIRS);
  if (!local.length) return;

  const { data: existentes } = await supabase
    .from('direcciones_cliente').select('direccion').eq('cliente_id', clienteId);
  const yaExisten = new Set((existentes || []).map(d => (d.direccion || '').toLowerCase().trim()));

  const aInsertar = local
    .filter(d => d.direccion && !yaExisten.has(d.direccion.toLowerCase().trim()))
    .map(d => ({
      cliente_id:     clienteId,
      alias:          d.alias     || 'Mi dirección',
      icono:          d.icono     || 'home',
      direccion:      d.direccion,
      barrio:         d.barrio    || '',
      ciudad:         d.ciudad    || 'Bucaramanga',
      telefono:       d.telefono  || '',
      predeterminada: d.predeterminada || false,
    }));

  if (aInsertar.length) {
    await supabase.from('direcciones_cliente').insert(aInsertar);
  }
}

/* ── Direcciones ──────────────────────────────────────────── */

export async function getDirecciones() {
  const clienteId = await _getClienteId();
  if (clienteId) {
    const { data, error } = await supabase
      .from('direcciones_cliente')
      .select('id, alias, icono, direccion, barrio, ciudad, telefono, predeterminada')
      .eq('cliente_id', clienteId)
      .order('predeterminada', { ascending: false });
    if (!error && data) return data;
  }
  return _lsObtener(LS_DIRS);
}

export async function insertarDireccion(dir) {
  const clienteId = await _getClienteId();
  if (clienteId) {
    if (dir.predeterminada) {
      await supabase.from('direcciones_cliente')
        .update({ predeterminada: false }).eq('cliente_id', clienteId);
    }
    const { data } = await supabase.from('direcciones_cliente').insert({
      cliente_id:     clienteId,
      alias:          dir.alias,
      icono:          dir.icono,
      direccion:      dir.direccion,
      barrio:         dir.barrio    || '',
      ciudad:         dir.ciudad,
      telefono:       dir.telefono  || '',
      predeterminada: dir.predeterminada,
    }).select('id').single();
    return data?.id;
  }
  // Fallback localStorage
  const dirs = _lsObtener(LS_DIRS);
  const id = _generarId();
  if (dir.predeterminada) dirs.forEach(d => { d.predeterminada = false; });
  dirs.push({ ...dir, id });
  _lsGuardar(LS_DIRS, dirs);
  return id;
}

export async function actualizarDireccion(id, dir) {
  const clienteId = await _getClienteId();
  if (clienteId) {
    if (dir.predeterminada) {
      await supabase.from('direcciones_cliente')
        .update({ predeterminada: false }).eq('cliente_id', clienteId);
    }
    await supabase.from('direcciones_cliente').update({
      alias:          dir.alias,
      icono:          dir.icono,
      direccion:      dir.direccion,
      barrio:         dir.barrio    || '',
      ciudad:         dir.ciudad,
      telefono:       dir.telefono  || '',
      predeterminada: dir.predeterminada,
    }).eq('id', id).eq('cliente_id', clienteId);
    return;
  }
  const dirs = _lsObtener(LS_DIRS);
  if (dir.predeterminada) dirs.forEach(d => { d.predeterminada = false; });
  const idx = dirs.findIndex(x => x.id === id);
  if (idx >= 0) dirs[idx] = { ...dirs[idx], ...dir, id };
  _lsGuardar(LS_DIRS, dirs);
}

export async function eliminarDireccion(id) {
  const clienteId = await _getClienteId();
  if (clienteId) {
    await supabase.from('direcciones_cliente')
      .delete().eq('id', id).eq('cliente_id', clienteId);
    return;
  }
  _lsGuardar(LS_DIRS, _lsObtener(LS_DIRS).filter(x => x.id !== id));
}

export async function marcarPredeterminada(id) {
  const clienteId = await _getClienteId();
  if (clienteId) {
    await supabase.from('direcciones_cliente')
      .update({ predeterminada: false }).eq('cliente_id', clienteId);
    await supabase.from('direcciones_cliente')
      .update({ predeterminada: true }).eq('id', id).eq('cliente_id', clienteId);
    return;
  }
  _lsGuardar(LS_DIRS, _lsObtener(LS_DIRS).map(x => ({ ...x, predeterminada: x.id === id })));
}

