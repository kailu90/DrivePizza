/* ============================================================
   Drive Pizza — Vista Mi Cuenta (auth-aware)
   ============================================================ */

import { getSession, getCliente, clearClienteCache, registrar, iniciarSesion, cerrarSesion } from './auth.js';
import { initVerificacionView } from './verificacion.js';

/* ── SVGs ─────────────────────────────────────────────────── */
const CHEVRON = `<svg class="pw-cuenta-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`;

const AVATAR_SVG = `<svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7" r="4"/><path d="M4 21v-1a8 8 0 0116 0v1"/></svg>`;

const AVATAR_LG_SVG = `<svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7" r="4"/><path d="M4 21v-1a8 8 0 0116 0v1"/></svg>`;

const EXIT_SVG = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`;

const BACK_SVG    = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`;
const EYE_SVG     = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_OFF_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

const GIFT_SVG     = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13"/><path d="M19 8H5a2 2 0 010-4c1.6 0 3.2.8 4.4 2L12 8l2.6-2C15.8 4.8 17.4 4 19 4a2 2 0 010 4z"/></svg>`;
const GIFT_SVG_LG  = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13"/><path d="M19 8H5a2 2 0 010-4c1.6 0 3.2.8 4.4 2L12 8l2.6-2C15.8 4.8 17.4 4 19 4a2 2 0 010 4z"/></svg>`;
const COINS_SVG    = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1110.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/></svg>`;
const CLOCK_SVG    = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;
const LIST_SVG     = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/></svg>`;
const COUPON_SVG   = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12V22H4V12"/><path d="M22 7H2v5h20V7z"/><path d="M12 22V7"/><path d="M12 7H7.5a2.5 2.5 0 010-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 000-5C13 2 12 7 12 7z"/></svg>`;
const MEGA_SVG     = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 010 7.07"/></svg>`;
const LOC_SVG      = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/><circle cx="12" cy="9" r="2.5"/></svg>`;
const HEART_SVG    = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 000-7.78z"/></svg>`;
const BELL_SVG     = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></svg>`;
const HELP_SVG     = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3"/><circle cx="12" cy="17" r=".5" fill="currentColor" stroke="none"/></svg>`;
const SETTINGS_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>`;
const PEDIDOS_SVG  = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="9" y1="7" x2="15" y2="7"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="17" x2="13" y2="17"/></svg>`;

/* ── Menú de accesos rápidos ─────────────────────────────── */
const MENU_ITEMS = [
  {
    id: 'pedidos',
    titulo: 'Mis pedidos',
    sub: 'Consulta tu historial y detalles',
    icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><line x1="9" y1="7" x2="15" y2="7"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="17" x2="13" y2="17"/></svg>`,
  },
  {
    id: 'direcciones',
    titulo: 'Mis direcciones',
    sub: 'Gestiona tus direcciones guardadas',
    icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/><circle cx="12" cy="9" r="2.5"/></svg>`,
  },
  {
    id: 'favoritos',
    titulo: 'Favoritos',
    sub: 'Tus productos favoritos',
    icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 000-7.78z"/></svg>`,
  },
  {
    id: 'promos',
    titulo: 'Promociones y beneficios',
    sub: 'Descubre ofertas exclusivas',
    icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><circle cx="7" cy="7" r="1.5" fill="currentColor" stroke="none"/></svg>`,
  },
  {
    id: 'ayuda',
    titulo: 'Ayuda',
    sub: 'Preguntas frecuentes y soporte',
    icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3"/><circle cx="12" cy="17" r=".5" fill="currentColor" stroke="none"/></svg>`,
  },
];

/* ── Puntos helpers ─────────────────────────────────────── */
function _fmtPuntos(n) {
  return (n || 0).toLocaleString('es-CO');
}

async function _loadPuntosExtras(supabase, saldo) {
  const [pendRes, premiosRes] = await Promise.all([
    supabase.from('fid_movimientos').select('puntos').eq('estado', 'pendiente'),
    supabase.from('fid_premios')
      .select('nombre, puntos_requeridos, imagen_url')
      .eq('activo', true)
      .gt('puntos_requeridos', saldo ?? 0)
      .order('puntos_requeridos', { ascending: true })
      .limit(1),
  ]);
  return {
    enEspera: (pendRes.data || []).reduce((s, r) => s + r.puntos, 0),
    proximo:  premiosRes.data?.[0] ?? null,
  };
}

/* ── Helpers ─────────────────────────────────────────────── */
function _showError(el, msg) {
  el.textContent = msg;
  el.hidden = false;
}

function _tradError(msg = '') {
  if (/invalid.*credentials|wrong.*password/i.test(msg)) return 'Correo o contraseña incorrectos.';
  if (/email.*already|already.*registered/i.test(msg)) return 'Este correo ya tiene una cuenta registrada.';
  if (/invalid.*email/i.test(msg)) return 'El correo electrónico no es válido.';
  if (/password.*short|weak.*password/i.test(msg)) return 'La contraseña debe tener al menos 6 caracteres.';
  if (/network|fetch/i.test(msg)) return 'Sin conexión. Revisa tu internet e intenta de nuevo.';
  return 'Algo salió mal. Intenta de nuevo.';
}

/* ── Sincroniza localStorage con datos del cliente ───────── */
function _syncLocalStorage(cliente) {
  if (!cliente) return;
  if (cliente.nombre)   localStorage.setItem('dp_nombre',   cliente.nombre);
  if (cliente.telefono) localStorage.setItem('dp_telefono', cliente.telefono);
}

/* ── Render: no hay sesión ───────────────────────────────── */
function _renderNoSesion(wrap, cbs) {
  wrap.innerHTML = `
    <div class="pw-cuenta-inner">

      <!-- Perfil placeholder -->
      <div class="pw-cuenta-perfil">
        <div class="pw-cuenta-avatar">${AVATAR_SVG}</div>
        <div class="pw-cuenta-perfil-info">
          <p class="pw-cuenta-hola">Mi cuenta</p>
          <span class="pw-cuenta-sub">Inicia sesión o regístrate</span>
        </div>
      </div>

      <!-- Drive Puntos card — misma estructura que la versión autenticada -->
      <div class="dp-puntos-card">
        <div class="dp-puntos-card__content">
          <div class="dp-puntos-card__eyebrow">${GIFT_SVG} Mis Drive Puntos</div>
          <p class="dp-puntos-card__avail" style="margin:.4rem 0 1.2rem;font-size:1.3rem;opacity:.9">
            Acumula puntos con cada pedido y canjéalos por premios, descuentos y más.
          </p>
          <div class="dp-noauth-card-btns">
            <button class="dp-promo-banner__btn" id="btn-auth-registro">Registrarme</button>
            <button class="dp-noauth-login-link" id="btn-auth-login">¿Ya tienes cuenta? <u>Inicia sesión</u></button>
          </div>
        </div>
      </div>

      <!-- Accesos rápidos — bloqueados -->
      <div class="dp-quick-grid dp-quick-grid--locked">
        <button class="dp-quick-btn" disabled>
          <div class="dp-quick-btn__icon">${GIFT_SVG_LG}</div>
          <span>Catálogo<br>de premios</span>
        </button>
        <button class="dp-quick-btn" disabled>
          <div class="dp-quick-btn__icon">${LIST_SVG}</div>
          <span>Movimientos<br>de puntos</span>
        </button>
        <button class="dp-quick-btn" disabled>
          <div class="dp-quick-btn__icon">${COUPON_SVG}</div>
          <span>Mis<br>cupones</span>
        </button>
        <button class="dp-quick-btn" disabled>
          <div class="dp-quick-btn__icon">${MEGA_SVG}</div>
          <span>Promociones<br>y ofertas</span>
        </button>
      </div>

      <!-- Mi actividad — bloqueada -->
      <h3 class="pw-cuenta-section-title">Mi actividad</h3>
      <div class="dp-actividad-grid">
        <button class="dp-actividad-btn dp-actividad-btn--disabled" disabled>
          <span class="dp-actividad-btn__icon">${PEDIDOS_SVG}</span>
          <div><p class="dp-actividad-btn__titulo">Mis pedidos</p><p class="dp-actividad-btn__sub">Historial y seguimiento</p></div>
          ${CHEVRON}
        </button>
        <button class="dp-actividad-btn dp-actividad-btn--disabled" disabled>
          <span class="dp-actividad-btn__icon">${LOC_SVG}</span>
          <div><p class="dp-actividad-btn__titulo">Mis direcciones</p><p class="dp-actividad-btn__sub">Gestiona tus direcciones</p></div>
          ${CHEVRON}
        </button>
        <button class="dp-actividad-btn dp-actividad-btn--disabled" disabled>
          <span class="dp-actividad-btn__icon">${HEART_SVG}</span>
          <div><p class="dp-actividad-btn__titulo">Favoritos</p><p class="dp-actividad-btn__sub">Tus productos preferidos</p></div>
          ${CHEVRON}
        </button>
      </div>

    </div>
  `;

  wrap.querySelector('#btn-auth-login').addEventListener('click', () => _renderFormLogin(wrap, cbs));
  wrap.querySelector('#btn-auth-registro').addEventListener('click', () => _renderFormRegistro(wrap, cbs));
}

/* ── Helper: toggle visibilidad contraseña ───────────────── */
function _bindPwToggle(wrap) {
  const btn   = wrap.querySelector('.pw-auth-pw-toggle');
  const input = wrap.querySelector('#auth-password');
  if (!btn || !input) return;
  btn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.innerHTML = show ? EYE_OFF_SVG : EYE_SVG;
    btn.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
  });
}

/* ── Render: formulario login ────────────────────────────── */
function _renderFormLogin(wrap, cbs) {
  wrap.innerHTML = `
    <div class="pw-cuenta-inner">
      <div class="pw-auth-form-header">
        <button class="pw-auth-back-btn" id="btn-auth-volver">${BACK_SVG}</button>
        <h2 class="pw-cuenta-titulo">Iniciar sesión</h2>
      </div>
      <form class="pw-auth-form" id="form-login" novalidate>
        <div class="pw-auth-field">
          <input type="email" id="auth-email" class="pw-auth-input"
            placeholder="Correo electrónico" autocomplete="email" required>
        </div>
        <div class="pw-auth-field pw-auth-pw-wrap">
          <input type="password" id="auth-password" class="pw-auth-input"
            placeholder="Contraseña" autocomplete="current-password" required>
          <button type="button" class="pw-auth-pw-toggle" aria-label="Mostrar contraseña" tabindex="-1">${EYE_SVG}</button>
        </div>
        <p class="pw-auth-error" id="auth-error" hidden></p>
        <button type="submit" class="pw-btn-primary" id="btn-login-submit">Iniciar sesión</button>
      </form>
      <p class="pw-auth-switch">
        ¿No tienes cuenta?
        <button class="pw-auth-link" id="btn-ir-registro">Crear cuenta</button>
      </p>
    </div>
  `;

  _bindPwToggle(wrap);
  wrap.querySelector('#btn-auth-volver').addEventListener('click', () => _renderNoSesion(wrap, cbs));
  wrap.querySelector('#btn-ir-registro').addEventListener('click', () => _renderFormRegistro(wrap, cbs));

  wrap.querySelector('#form-login').addEventListener('submit', async e => {
    e.preventDefault();
    const email    = wrap.querySelector('#auth-email').value.trim();
    const password = wrap.querySelector('#auth-password').value;
    const errEl    = wrap.querySelector('#auth-error');
    const btn      = wrap.querySelector('#btn-login-submit');

    btn.disabled = true;
    btn.textContent = 'Iniciando...';
    errEl.hidden = true;

    try {
      await iniciarSesion({ email, password });
      const cliente = await getCliente();
      _syncLocalStorage(cliente);
      _renderPerfil(wrap, cliente, cbs);
    } catch (err) {
      _showError(errEl, _tradError(err.message));
      btn.disabled = false;
      btn.textContent = 'Iniciar sesión';
    }
  });
}

/* ── Render: formulario registro ─────────────────────────── */
function _renderFormRegistro(wrap, cbs) {
  wrap.innerHTML = `
    <div class="pw-cuenta-inner">
      <div class="pw-auth-form-header">
        <button class="pw-auth-back-btn" id="btn-auth-volver">${BACK_SVG}</button>
      </div>
      <form class="pw-auth-form" id="form-registro" novalidate>
        <div class="pw-auth-field">
          <input type="text" id="auth-nombre" class="pw-auth-input"
            placeholder="Tu nombre" autocomplete="name" required>
        </div>
        <div class="pw-auth-field">
          <input type="tel" id="auth-telefono" class="pw-auth-input"
            placeholder="Teléfono (10 dígitos)" autocomplete="tel" inputmode="tel" required>
        </div>
        <div class="pw-auth-field">
          <input type="email" id="auth-email" class="pw-auth-input"
            placeholder="Correo electrónico" autocomplete="email" required>
        </div>
        <div class="pw-auth-field pw-auth-pw-wrap">
          <input type="password" id="auth-password" class="pw-auth-input"
            placeholder="Contraseña (mín. 6 caracteres)" autocomplete="new-password" required minlength="6">
          <button type="button" class="pw-auth-pw-toggle" aria-label="Mostrar contraseña" tabindex="-1">${EYE_SVG}</button>
        </div>
        <p class="pw-auth-error" id="auth-error" hidden></p>
        <button type="submit" class="pw-btn-primary" id="btn-registro-submit">Crear cuenta</button>
      </form>
      <p class="pw-auth-switch">
        ¿Ya tienes cuenta?
        <button class="pw-auth-link" id="btn-ir-login">Iniciar sesión</button>
      </p>
    </div>
  `;

  _bindPwToggle(wrap);
  wrap.querySelector('#btn-auth-volver').addEventListener('click', () => _renderNoSesion(wrap, cbs));
  wrap.querySelector('#btn-ir-login').addEventListener('click', () => _renderFormLogin(wrap, cbs));

  wrap.querySelector('#form-registro').addEventListener('submit', async e => {
    e.preventDefault();
    const nombre   = wrap.querySelector('#auth-nombre').value.trim();
    const telefono = wrap.querySelector('#auth-telefono').value.replace(/\D/g, '').slice(-10);
    const email    = wrap.querySelector('#auth-email').value.trim();
    const password = wrap.querySelector('#auth-password').value;
    const errEl    = wrap.querySelector('#auth-error');
    const btn      = wrap.querySelector('#btn-registro-submit');

    if (!nombre)             { _showError(errEl, 'Ingresa tu nombre.');                     return; }
    if (telefono.length < 10) { _showError(errEl, 'Ingresa un teléfono válido de 10 dígitos.'); return; }
    if (!email)              { _showError(errEl, 'Ingresa tu correo electrónico.');          return; }
    if (password.length < 6) { _showError(errEl, 'La contraseña debe tener al menos 6 caracteres.'); return; }

    btn.disabled = true;
    btn.textContent = 'Creando cuenta...';
    errEl.hidden = true;

    try {
      const authData = await registrar({ nombre, telefono, email, password });

      // Si requiere confirmación de email
      if (!authData.session) {
        _renderVerificacion(wrap, email, cbs);
        return;
      }

      localStorage.setItem('dp_nombre',   nombre);
      localStorage.setItem('dp_telefono', telefono);

      const cliente = await getCliente();
      _renderPerfil(wrap, cliente, cbs);
    } catch (err) {
      _showError(errEl, _tradError(err.message));
      btn.disabled = false;
      btn.textContent = 'Crear cuenta';
    }
  });
}

/* ── Render: pendiente verificación de email ─────────────── */
function _renderVerificacion(wrap, email, cbs) {
  wrap.innerHTML = `
    <div class="pw-cuenta-inner">
      <div class="pw-auth-verify">
        <div class="pw-auth-verify-icon">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
            <polyline points="22,6 12,13 2,6"/>
          </svg>
        </div>
        <h2 class="pw-cuenta-titulo">Verifica tu correo</h2>
        <p class="pw-auth-panel-desc">
          Enviamos un enlace a <strong>${email}</strong>.
          Revisa tu bandeja de entrada y da clic en el enlace para activar tu cuenta.
        </p>
        <button class="pw-btn-outline" id="btn-verify-login">Ya verifiqué — Iniciar sesión</button>
      </div>
    </div>
  `;

  wrap.querySelector('#btn-verify-login').addEventListener('click', () => _renderFormLogin(wrap, cbs));
}

/* ── Render: perfil (sesión activa) ──────────────────────── */
function _renderPerfil(wrap, cliente, { onMisPedidos, onMisDirecciones, onFavoritos, onIrAlMenu } = {}) {
  const nombre     = cliente?.nombre     || localStorage.getItem('dp_nombre') || 'amigo';
  const email      = cliente?.email      || '';
  const telefono   = cliente?.telefono   || '';
  const verificado = cliente?.verificado ?? false;
  const saldo      = cliente?.puntos_saldo ?? 0;
  const nivel      = cliente?.nivel      || 'bronce';

  const nivelColors = { bronce: '#CD7F32', plata: '#9e9e9e', oro: '#D4AF37', platino: '#5bbfd6' };
  const nivelBadge  = nivel !== 'bronce'
    ? `<span class="dp-nivel-badge" style="color:${nivelColors[nivel]}">● ${nivel.charAt(0).toUpperCase() + nivel.slice(1)}</span>`
    : '';

  const telBadge = telefono
    ? verificado
      ? `<span class="pw-cuenta-tel-row">
           ${telefono}
           <span class="pw-cuenta-verified-badge">
             <svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#314B27"/><polyline points="4.5,8.5 7,11 11.5,5" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
             Verificado
           </span>
         </span>`
      : `<span class="pw-cuenta-tel-row">
           ${telefono}
           <button class="pw-cuenta-verify-btn" id="btn-perfil-verificar">Verificar →</button>
         </span>`
    : '';

  wrap.innerHTML = `
    <div class="pw-cuenta-inner">

      <!-- Perfil -->
      <div class="pw-cuenta-perfil">
        <div class="pw-cuenta-avatar">${AVATAR_SVG}</div>
        <div class="pw-cuenta-perfil-info">
          <p class="pw-cuenta-hola">Hola, ${nombre} <span aria-hidden="true">👋</span> ${nivelBadge}</p>
          ${email ? `<span class="pw-cuenta-sub">${email}</span>` : ''}
          ${telBadge}
        </div>
      </div>

      <!-- Drive Puntos card -->
      <div class="dp-puntos-card">
        <div class="dp-puntos-card__content">
          <div class="dp-puntos-card__eyebrow">${GIFT_SVG} Mis Drive Puntos</div>
          <div class="dp-puntos-card__saldo">${_fmtPuntos(saldo)} <span class="dp-puntos-card__saldo-label">puntos</span></div>
          <p class="dp-puntos-card__avail">Disponibles para redimir</p>
          <div class="dp-puntos-card__divider"></div>
          <div class="dp-puntos-card__footer">
            <span class="dp-puntos-card__footer-item">${COINS_SVG} <span>Pendientes:</span> <b id="dp-pts-pendientes">— pts</b></span>
            <span class="dp-puntos-card__footer-sep">|</span>
            <span class="dp-puntos-card__footer-item">${CLOCK_SVG} <span>Por vencer:</span> <b>0 pts</b></span>
          </div>
        </div>
      </div>

      <!-- Próximo premio (relleno async) -->
      <div id="dp-premio-wrap" class="dp-premio-card" hidden>
        <img class="dp-premio-card__img" id="dp-premio-img" src="" alt="">
        <div class="dp-premio-card__info">
          <p class="dp-premio-card__label">Tu próximo premio</p>
          <p class="dp-premio-card__nombre" id="dp-premio-nombre"></p>
          <p class="dp-premio-card__pts" id="dp-premio-pts"></p>
          <div class="dp-premio-progress"><div class="dp-premio-progress__bar" id="dp-premio-bar" style="width:0%"></div></div>
          <span class="dp-premio-card__pct" id="dp-premio-pct"></span>
        </div>
        <div class="dp-premio-card__badge" id="dp-premio-faltan"></div>
      </div>

      <!-- Accesos rápidos de fidelización -->
      <div class="dp-quick-grid">
        <button class="dp-quick-btn" data-dp="catalogo">
          <div class="dp-quick-btn__icon">${GIFT_SVG_LG}</div>
          <span>Catálogo<br>de premios</span>
        </button>
        <button class="dp-quick-btn" data-dp="movimientos">
          <div class="dp-quick-btn__icon">${LIST_SVG}</div>
          <span>Movimientos<br>de puntos</span>
        </button>
        <button class="dp-quick-btn" data-dp="cupones">
          <div class="dp-quick-btn__icon">${COUPON_SVG}</div>
          <span>Mis<br>cupones</span>
        </button>
        <button class="dp-quick-btn" data-dp="promos">
          <div class="dp-quick-btn__icon">${MEGA_SVG}</div>
          <span>Promociones<br>y ofertas</span>
        </button>
      </div>

      <!-- Mi actividad -->
      <h3 class="pw-cuenta-section-title">Mi actividad</h3>
      <div class="dp-actividad-grid">
        <button class="dp-actividad-btn" data-cuenta-action="pedidos">
          <span class="dp-actividad-btn__icon">${PEDIDOS_SVG}</span>
          <div><p class="dp-actividad-btn__titulo">Mis pedidos</p><p class="dp-actividad-btn__sub">Historial y seguimiento</p></div>
          ${CHEVRON}
        </button>
        <button class="dp-actividad-btn" data-cuenta-action="direcciones">
          <span class="dp-actividad-btn__icon">${LOC_SVG}</span>
          <div><p class="dp-actividad-btn__titulo">Mis direcciones</p><p class="dp-actividad-btn__sub">Gestiona tus direcciones</p></div>
          ${CHEVRON}
        </button>
        <button class="dp-actividad-btn" data-cuenta-action="favoritos">
          <span class="dp-actividad-btn__icon">${HEART_SVG}</span>
          <div><p class="dp-actividad-btn__titulo">Favoritos</p><p class="dp-actividad-btn__sub">Tus productos preferidos</p></div>
          ${CHEVRON}
        </button>
        <button class="dp-actividad-btn dp-actividad-btn--disabled" disabled>
          <span class="dp-actividad-btn__icon">${BELL_SVG}</span>
          <div><p class="dp-actividad-btn__titulo">Notificaciones</p><p class="dp-actividad-btn__sub">Promos, puntos y pedidos</p></div>
          ${CHEVRON}
        </button>
        <button class="dp-actividad-btn dp-actividad-btn--disabled" disabled>
          <span class="dp-actividad-btn__icon">${HELP_SVG}</span>
          <div><p class="dp-actividad-btn__titulo">Ayuda y soporte</p><p class="dp-actividad-btn__sub">Preguntas frecuentes, chat</p></div>
          ${CHEVRON}
        </button>
        <button class="dp-actividad-btn dp-actividad-btn--disabled" disabled>
          <span class="dp-actividad-btn__icon">${SETTINGS_SVG}</span>
          <div><p class="dp-actividad-btn__titulo">Preferencias</p><p class="dp-actividad-btn__sub">Comunicación y privacidad</p></div>
          ${CHEVRON}
        </button>
      </div>

      <!-- Cerrar sesión -->
      <div class="pw-cuenta-menu-separator"></div>
      <button class="pw-cuenta-menu-item pw-cuenta-menu-item--danger" id="btn-cuenta-salir">
        <div class="pw-cuenta-menu-icon pw-cuenta-menu-icon--danger">${EXIT_SVG}</div>
        <div class="pw-cuenta-menu-text"><span class="pw-cuenta-menu-titulo">Cerrar sesión</span></div>
        ${CHEVRON}
      </button>
      <div style="height:1.5rem"></div>

    </div>
  `;

  // Mi actividad — listeners existentes
  wrap.querySelector('[data-cuenta-action="pedidos"]')?.addEventListener('click', () => onMisPedidos?.());
  wrap.querySelector('[data-cuenta-action="direcciones"]')?.addEventListener('click', () => onMisDirecciones?.());
  wrap.querySelector('[data-cuenta-action="favoritos"]')?.addEventListener('click', () => onFavoritos?.());

  // Accesos rápidos de fidelización
  const cuentaCbs = { onMisPedidos, onMisDirecciones, onFavoritos, onIrAlMenu };
  wrap.querySelectorAll('.dp-quick-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const { initCatalogoView, initMovimientosView, initCuponesView } = await import('./beneficios.js');
      const volver = () => _renderPerfil(wrap, cliente, cuentaCbs);
      if (btn.dataset.dp === 'catalogo')    initCatalogoView(wrap, cliente, { onVolver: volver });
      if (btn.dataset.dp === 'movimientos') initMovimientosView(wrap, cliente, { onVolver: volver });
      if (btn.dataset.dp === 'cupones')     initCuponesView(wrap, cliente, { onVolver: volver });
      if (btn.dataset.dp === 'promos')      onIrAlMenu?.();
    });
  });

  // Verificar teléfono
  wrap.querySelector('#btn-perfil-verificar')?.addEventListener('click', () => {
    const tel = (cliente?.telefono || '').replace(/\D/g, '').slice(-10);
    if (!tel) return;
    initVerificacionView(wrap, tel, {
      onVerificado: clienteActualizado => {
        _renderPerfil(wrap, clienteActualizado, { onMisPedidos, onMisDirecciones, onFavoritos, onIrAlMenu });
      },
      onCancelar: () => {
        _renderPerfil(wrap, cliente, { onMisPedidos, onMisDirecciones, onFavoritos, onIrAlMenu });
      },
    });
  });

  // Cerrar sesión
  wrap.querySelector('#btn-cuenta-salir')?.addEventListener('click', async () => {
    await cerrarSesion();
    ['dp_sede', 'dp_direccion', 'dp_nombre', 'dp_telefono'].forEach(k => localStorage.removeItem(k));
    _renderNoSesion(wrap, { onMisPedidos, onMisDirecciones, onFavoritos, onIrAlMenu });
  });

  // Cargar extras async: puntos pendientes + próximo premio
  (async () => {
    try {
      const { supabase } = await import('../../Api/supabaseConfig.js');
      const { enEspera, proximo } = await _loadPuntosExtras(supabase, saldo);

      const pendEl = wrap.querySelector('#dp-pts-pendientes');
      if (pendEl) pendEl.textContent = `${_fmtPuntos(enEspera)} pts`;

      if (proximo) {
        const progreso   = Math.min(100, Math.round((saldo / proximo.puntos_requeridos) * 100));
        const faltan     = proximo.puntos_requeridos - saldo;
        const premioWrap = wrap.querySelector('#dp-premio-wrap');
        if (premioWrap) {
          wrap.querySelector('#dp-premio-nombre').textContent = proximo.nombre;
          wrap.querySelector('#dp-premio-pts').textContent    = `${_fmtPuntos(proximo.puntos_requeridos)} puntos`;
          wrap.querySelector('#dp-premio-bar').style.width    = `${progreso}%`;
          wrap.querySelector('#dp-premio-pct').textContent    = `${progreso}%`;
          wrap.querySelector('#dp-premio-faltan').innerHTML   = `Te faltan<br><b>${_fmtPuntos(faltan)}</b> puntos`;
          const img = wrap.querySelector('#dp-premio-img');
          if (img) img.src = proximo.imagen_url || '../Imagenes/productos/pizza-suprema-pepperoni.jpg';
          premioWrap.hidden = false;
        }
      }
    } catch { /* extras son opcionales — no bloquean el render */ }
  })();
}

/* ── Render: completar perfil (usuario auth sin fila en clientes) ── */
function _renderCompletarPerfil(wrap, session, cbs) {
  const emailSugerido = session.user.email || '';

  wrap.innerHTML = `
    <div class="pw-cuenta-inner">
      <div class="pw-auth-form-header">
        <h2 class="pw-cuenta-titulo">Completa tu perfil</h2>
      </div>
      <p class="pw-auth-panel-desc" style="text-align:left;margin-bottom:.5rem">
        Tu cuenta existe pero falta vincularla. Ingresa tu nombre y teléfono para continuar.
      </p>
      <form class="pw-auth-form" id="form-completar" novalidate>
        <div class="pw-auth-field">
          <input type="text" id="auth-nombre" class="pw-auth-input"
            placeholder="Tu nombre" autocomplete="name" required>
        </div>
        <div class="pw-auth-field">
          <input type="tel" id="auth-telefono" class="pw-auth-input"
            placeholder="Teléfono (10 dígitos)" autocomplete="tel" inputmode="tel" required>
        </div>
        <p class="pw-auth-error" id="auth-error" hidden></p>
        <button type="submit" class="pw-btn-primary" id="btn-completar-submit">Guardar y continuar</button>
      </form>
    </div>
  `;

  wrap.querySelector('#form-completar').addEventListener('submit', async e => {
    e.preventDefault();
    const nombre   = wrap.querySelector('#auth-nombre').value.trim();
    const telefono = wrap.querySelector('#auth-telefono').value.replace(/\D/g, '').slice(-10);
    const errEl    = wrap.querySelector('#auth-error');
    const btn      = wrap.querySelector('#btn-completar-submit');

    if (!nombre)              { _showError(errEl, 'Ingresa tu nombre.');                         return; }
    if (telefono.length < 10) { _showError(errEl, 'Ingresa un teléfono válido de 10 dígitos.'); return; }

    btn.disabled = true;
    btn.textContent = 'Guardando...';
    errEl.hidden = true;

    try {
      const { supabase } = await import('../../Api/supabaseConfig.js');
      const uid = session.user.id;

      // ¿ya existe cliente con este teléfono? → vincular
      const { data: existing } = await supabase
        .from('clientes').select('id').eq('telefono', telefono).maybeSingle();

      if (existing) {
        await supabase.from('clientes').update({ auth_uid: uid, nombre, email: emailSugerido })
          .eq('id', existing.id);
      } else {
        await supabase.from('clientes').insert({
          auth_uid: uid, nombre, telefono, email: emailSugerido,
        });
      }

      localStorage.setItem('dp_nombre',   nombre);
      localStorage.setItem('dp_telefono', telefono);

      clearClienteCache();
      const cliente = await getCliente();
      _renderPerfil(wrap, cliente, cbs);
    } catch (err) {
      _showError(errEl, _tradError(err.message));
      btn.disabled = false;
      btn.textContent = 'Guardar y continuar';
    }
  });
}

/* ── Entrada principal ───────────────────────────────────── */
export async function initCuentaView({ onMisPedidos, onMisDirecciones, onFavoritos, onIrAlMenu } = {}) {
  const wrap = document.getElementById('cuenta-wrap');
  const cbs  = { onMisPedidos, onMisDirecciones, onFavoritos, onIrAlMenu };

  const session = await getSession();
  if (!session) {
    _renderNoSesion(wrap, cbs);
    return;
  }

  const cliente = await getCliente();

  // Usuario autenticado pero sin fila en clientes (ej: agente CC)
  if (!cliente) {
    _renderCompletarPerfil(wrap, session, cbs);
    return;
  }

  _syncLocalStorage(cliente);
  _renderPerfil(wrap, cliente, cbs);
}
