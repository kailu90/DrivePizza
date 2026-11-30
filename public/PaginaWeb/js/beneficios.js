/* ============================================================
   Drive Pizza — Centro de beneficios (Paso 5)
   Sub-vistas: Movimientos · Catálogo de premios · Mis cupones
   ============================================================ */
import { supabase } from '../../Api/supabaseConfig.js';

const BACK_SVG = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`;
const COPY_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>`;
const CHECK_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

function fmtPuntos(n) {
  return (n || 0).toLocaleString('es-CO');
}

function fmtFecha(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('es-CO', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
}

function subviewShell(titulo) {
  return `
    <div class="pw-subview-wrap">
      <div class="pw-subview-header">
        <button class="pw-subview-back" id="btn-bef-back" aria-label="Volver">${BACK_SVG}</button>
        <span class="pw-subview-title">${titulo}</span>
      </div>
      <div class="pw-subview-inner" id="bef-inner">
        <div class="pw-loading"><div class="pw-spinner"></div><span>Cargando...</span></div>
      </div>
    </div>`;
}

/* ══════════════════════════════════════════════════════════
   1. Movimientos de puntos
   ══════════════════════════════════════════════════════════ */
export async function initMovimientosView(wrap, cliente, { onVolver } = {}) {
  wrap.innerHTML = subviewShell('Movimientos de puntos');
  wrap.querySelector('#btn-bef-back').addEventListener('click', () => onVolver?.());

  const { data, error } = await supabase
    .from('fid_movimientos')
    .select('pedido_id, tipo, puntos, descripcion, estado, created_at')
    .order('created_at', { ascending: false })
    .limit(100);

  const inner = wrap.querySelector('#bef-inner');
  const saldo = cliente?.puntos_saldo ?? 0;

  if (error) {
    inner.innerHTML = `<div class="pw-subview-empty"><p>No pudimos cargar los movimientos. Intenta de nuevo.</p></div>`;
    return;
  }

  const TIPO_LABEL = {
    acumulacion: 'Pedido acumulado',
    redencion:   'Premio canjeado',
    bono:        'Bono',
    ajuste:      'Ajuste manual',
    expiracion:  'Puntos vencidos',
  };

  inner.innerHTML = `
    <div class="dp-mov-saldo-card">
      <p class="dp-mov-saldo-label">Saldo disponible</p>
      <p class="dp-mov-saldo-valor">${fmtPuntos(saldo)} <span>pts</span></p>
    </div>
    ${!data?.length
      ? `<div class="pw-subview-empty" style="margin-top:1.5rem"><p>Aún no tienes movimientos de puntos.</p></div>`
      : `<div class="dp-mov-lista">
          ${data.map(m => {
            const esSuma = m.puntos > 0;
            return `
              <div class="dp-mov-item">
                <div class="dp-mov-item__icon dp-mov-item__icon--${esSuma ? 'suma' : 'resta'}">${esSuma ? '+' : '−'}</div>
                <div class="dp-mov-item__info">
                  <p class="dp-mov-item__tipo">${TIPO_LABEL[m.tipo] || m.tipo}${m.pedido_id ? ` #${m.pedido_id}` : ''}</p>
                  <p class="dp-mov-item__fecha">${fmtFecha(m.created_at)}</p>
                </div>
                <span class="dp-mov-item__puntos dp-mov-item__puntos--${esSuma ? 'suma' : 'resta'}">${esSuma ? '+' : ''}${fmtPuntos(m.puntos)} pts</span>
              </div>`;
          }).join('')}
        </div>`
    }`;
}

/* ══════════════════════════════════════════════════════════
   2. Catálogo de premios
   ══════════════════════════════════════════════════════════ */
export async function initCatalogoView(wrap, cliente, { onVolver } = {}) {
  wrap.innerHTML = subviewShell('Catálogo de premios');
  wrap.querySelector('#btn-bef-back').addEventListener('click', () => onVolver?.());

  const { data, error } = await supabase
    .from('fid_premios')
    .select('id, nombre, descripcion, puntos_requeridos, tipo, imagen_url')
    .eq('activo', true)
    .order('puntos_requeridos', { ascending: true });

  const inner = wrap.querySelector('#bef-inner');
  const saldo = cliente?.puntos_saldo ?? 0;

  if (error || !data?.length) {
    inner.innerHTML = `
      <div class="pw-subview-empty">
        <p>No hay premios disponibles aún.</p>
        <p style="font-size:.8rem;color:rgba(45,45,45,.45);margin-top:.4rem">¡Pronto habrá novedades!</p>
      </div>`;
    return;
  }

  inner.innerHTML = `
    <div class="dp-cat-saldo-banner">
      Tienes <strong>${fmtPuntos(saldo)} puntos</strong> disponibles
    </div>
    <div class="dp-cat-grid">
      ${data.map(p => {
        const pct    = Math.min(100, Math.round((saldo / p.puntos_requeridos) * 100));
        const puede  = saldo >= p.puntos_requeridos;
        const faltan = p.puntos_requeridos - saldo;
        const img    = p.imagen_url || '../Imagenes/productos/pizza-suprema-pepperoni.jpg';
        return `
          <div class="dp-cat-card${puede ? ' dp-cat-card--disponible' : ''}">
            <div class="dp-cat-card__img-wrap">
              <img class="dp-cat-card__img" src="${img}" alt="${p.nombre}">
              ${puede ? `<span class="dp-cat-card__badge">¡Puedes canjear!</span>` : ''}
            </div>
            <div class="dp-cat-card__body">
              <p class="dp-cat-card__nombre">${p.nombre}</p>
              ${p.descripcion ? `<p class="dp-cat-card__desc">${p.descripcion}</p>` : ''}
              <p class="dp-cat-card__pts-req">${fmtPuntos(p.puntos_requeridos)} puntos</p>
              <div class="dp-cat-progress"><div class="dp-cat-progress__bar" style="width:${pct}%"></div></div>
              <p class="dp-cat-card__faltan">${puede ? '¡Tienes los puntos suficientes!' : `Te faltan ${fmtPuntos(faltan)} pts`}</p>
              <button class="dp-cat-card__btn${puede ? '' : ' dp-cat-card__btn--locked'}"
                      ${puede ? '' : 'disabled'} data-premio="${p.id}">
                ${puede ? 'Canjear premio' : `Faltan ${fmtPuntos(faltan)} pts`}
              </button>
            </div>
          </div>`;
      }).join('')}
    </div>`;

  // Canjear — flujo completo en Paso 7
  inner.querySelectorAll('.dp-cat-card__btn:not([disabled])').forEach(btn => {
    btn.addEventListener('click', () => {
      _showCanjearModal(wrap, btn.dataset.premio, data, cliente, { onVolver });
    });
  });
}

function _showCanjearModal(wrap, premioId, premios, cliente, { onVolver }) {
  const premio = premios.find(p => String(p.id) === String(premioId));
  if (!premio) return;

  const overlay = document.createElement('div');
  overlay.className = 'dp-canjear-overlay';
  overlay.innerHTML = `
    <div class="dp-canjear-modal">
      <p class="dp-canjear-modal__titulo">¿Canjear este premio?</p>
      <p class="dp-canjear-modal__nombre">${premio.nombre}</p>
      <p class="dp-canjear-modal__costo">${fmtPuntos(premio.puntos_requeridos)} puntos</p>
      <p class="dp-canjear-modal__aviso">Esta acción descontará los puntos de tu saldo inmediatamente.</p>
      <div class="dp-canjear-modal__btns">
        <button class="pw-btn-outline" id="dp-canjear-cancel">Cancelar</button>
        <button class="pw-btn-primary" id="dp-canjear-confirm">Sí, canjear</button>
      </div>
      <p class="dp-canjear-modal__error" id="dp-canjear-error" hidden></p>
    </div>`;

  document.body.appendChild(overlay);
  overlay.querySelector('#dp-canjear-cancel').addEventListener('click', () => overlay.remove());

  overlay.querySelector('#dp-canjear-confirm').addEventListener('click', async () => {
    const confirmBtn = overlay.querySelector('#dp-canjear-confirm');
    const errEl      = overlay.querySelector('#dp-canjear-error');
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Canjeando...';
    errEl.hidden = true;

    try {
      const { data, error } = await supabase.rpc('fid_canjear_premio', {
        p_premio_id: premio.id,
      });

      if (error) throw new Error(error.message);

      // Invalidar cache del cliente para que Mi Cuenta muestre el nuevo saldo
      const { clearClienteCache } = await import('./auth.js');
      clearClienteCache();

      overlay.remove();
      _showCodigoExito(wrap, premio, data.codigo, data.nuevo_saldo, { onVolver });
    } catch (err) {
      // Traducir errores del RPC a mensajes amigables
      const msg = err.message || '';
      errEl.textContent = msg.includes('insuficientes') ? msg
        : msg.includes('stock')   ? 'Este premio ya no tiene stock disponible.'
        : msg.includes('existe')  ? 'El premio no está disponible.'
        : 'No se pudo completar el canje. Intenta de nuevo.';
      errEl.hidden = false;
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Sí, canjear';
    }
  });
}

function _showCodigoExito(wrap, premio, codigo, nuevoSaldo, { onVolver }) {
  const inner = wrap.querySelector('#bef-inner');
  if (!inner) return;
  inner.innerHTML = `
    <div class="dp-canjear-exito">
      <div class="dp-canjear-exito__check">
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="9 12 11.5 14.5 15 9.5"/></svg>
      </div>
      <p class="dp-canjear-exito__titulo">¡Premio canjeado!</p>
      <p class="dp-canjear-exito__nombre">${premio.nombre}</p>
      <p class="dp-canjear-exito__saldo">Saldo restante: <strong>${fmtPuntos(nuevoSaldo)} pts</strong></p>
      <p class="dp-canjear-exito__instruccion">Presenta este código al momento de tu pedido:</p>
      <div class="dp-canjear-exito__codigo-wrap">
        <span class="dp-canjear-exito__codigo" id="dp-cod-txt">${codigo}</span>
        <button class="dp-cup-card__copy" id="dp-cod-copy" title="Copiar">${COPY_SVG}</button>
      </div>
      <button class="pw-btn-outline" style="margin-top:1.5rem" id="dp-exito-volver">Volver al catálogo</button>
    </div>`;

  inner.querySelector('#dp-cod-copy').addEventListener('click', async btn => {
    try {
      await navigator.clipboard.writeText(codigo);
      inner.querySelector('#dp-cod-copy').innerHTML = CHECK_SVG;
      setTimeout(() => { inner.querySelector('#dp-cod-copy').innerHTML = COPY_SVG; }, 2000);
    } catch {}
  });

  inner.querySelector('#dp-exito-volver').addEventListener('click', () => onVolver?.());
}

/* ══════════════════════════════════════════════════════════
   3. Mis cupones
   ══════════════════════════════════════════════════════════ */
export async function initCuponesView(wrap, cliente, { onVolver } = {}) {
  wrap.innerHTML = subviewShell('Mis cupones');
  wrap.querySelector('#btn-bef-back').addEventListener('click', () => onVolver?.());

  const { data, error } = await supabase
    .from('fid_redempciones')
    .select('id, codigo, estado, puntos_usados, expira_at, created_at, fid_premios(nombre)')
    .order('created_at', { ascending: false });

  const inner = wrap.querySelector('#bef-inner');

  if (error || !data?.length) {
    inner.innerHTML = `
      <div class="pw-subview-empty">
        <p>Aún no tienes cupones canjeados.</p>
        <p style="font-size:.8rem;color:rgba(45,45,45,.45);margin-top:.4rem">
          Acumula puntos y canjéalos por premios en el catálogo.
        </p>
      </div>`;
    return;
  }

  const ESTADO_MOD   = { activo: 'verde', usado: 'gris', expirado: 'rojo', anulado: 'rojo' };
  const ESTADO_LABEL = { activo: 'Activo', usado: 'Usado', expirado: 'Expirado', anulado: 'Anulado' };

  inner.innerHTML = `
    <div class="dp-cup-lista">
      ${data.map(c => `
        <div class="dp-cup-card dp-cup-card--${ESTADO_MOD[c.estado] || 'gris'}">
          <div class="dp-cup-card__header">
            <p class="dp-cup-card__premio">${c.fid_premios?.nombre || 'Premio'}</p>
            <span class="dp-cup-card__estado dp-cup-card__estado--${ESTADO_MOD[c.estado] || 'gris'}">${ESTADO_LABEL[c.estado] || c.estado}</span>
          </div>
          <div class="dp-cup-card__codigo-wrap">
            <span class="dp-cup-card__codigo">${c.codigo}</span>
            ${c.estado === 'activo'
              ? `<button class="dp-cup-card__copy" data-code="${c.codigo}" title="Copiar código">${COPY_SVG}</button>`
              : ''}
          </div>
          <p class="dp-cup-card__meta">
            ${c.puntos_usados} pts canjeados · ${fmtFecha(c.created_at)}
            ${c.expira_at ? ` · Vence ${fmtFecha(c.expira_at)}` : ''}
          </p>
        </div>`).join('')}
    </div>`;

  inner.querySelectorAll('.dp-cup-card__copy').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.code);
        btn.innerHTML = CHECK_SVG;
        setTimeout(() => { btn.innerHTML = COPY_SVG; }, 2000);
      } catch {}
    });
  });
}
