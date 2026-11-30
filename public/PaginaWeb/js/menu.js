/* ============================================================
   Drive Pizza — Menú y carrito
   ============================================================ */

import { getSedeActual, setSedeActual, cargarSedes, estaAbierta, formatHorario, formatApertura, displayNombre } from './sede.js';
import { agregarItem, actualizarCantidad, quitarItem, getCarrito, getTotal, getConteo, getTotalAdiciones, formatPrecio, pushItem, vaciarCarrito, renderItemHTML } from './carrito.js';
import { menuData, preciosBordes, CATEGORIAS_ADICIONABLES, TAMANOS_CON_BORDE, CATS_PIZZAS, PRODUCT_IMAGES, SABORES_CLASICOS, SABORES_TIPICOS_ESPECIALES } from './menuData.js';
import { initCheckoutSheet, openCheckoutSheet, actualizarHoraCuando } from './checkout-sheet.js';
import { getPromosHTML, setupPromoListeners, initPromos } from './promos.js';
import { initBottomNav } from './bottomNav.js';
import { initHeader } from './header.js';
import { initHomeView } from './home.js';
import { initCuentaView }       from './cuenta.js';
import { initMisPedidosView }   from './misPedidos.js';
import { initMisDireccionesView } from './misDirecciones.js';
import { initMisFavoritosView, isFavorito, toggleFavorito } from './misFavoritos.js';

// ── CAMBIO DE VISTA (SPA) ─────────────────────────────────────
const ALL_VIEWS = ['home', 'menu', 'cuenta', 'pedidos', 'direcciones', 'favoritos'];
let currentView  = 'cuenta';
let menuScrollY       = 0;
let _pendingCatScroll = null;   // grupo a activar al llegar al menú desde home
let _menuInited       = false;  // true cuando _initConSede ya corrió

function switchView(toView) {
  if (toView === currentView) return;
  const prev   = currentView;   // captura antes del async
  const toHome = toView === 'home';
  const toMenu = toView === 'menu';

  const t = document.createElement('div');
  t.className = `pw-page-transition pw-page-transition--${toHome ? 'cover-left' : 'cover'}`;
  t.innerHTML = '<img class="pw-page-transition-logo" src="../Imagenes/Isotipo.png" alt="Drive Pizza"><span class="pw-page-transition-slogan"><span class="pw-pts-left">HECHA PARA</span><span class="pw-pts-right">COMPARTIR</span></span>';
  document.body.appendChild(t);

  // Usamos función nombrada (no {once:true}) para poder verificar e.target === t
  // y descartar eventos animationend que burbujean desde los hijos (slogan, logo).
  async function onCoverEnd(e) {
    if (e.target !== t) return;
    t.removeEventListener('animationend', onCoverEnd);

    // Guardar scroll del menú al salir de él
    if (currentView === 'menu') menuScrollY = window.scrollY;

    // Mostrar/ocultar vistas
    ALL_VIEWS.forEach(v => {
      const el = document.getElementById(`view-${v}`);
      if (el) el.style.display = v === toView ? '' : 'none';
    });
    document.getElementById('main-footer').style.display = toMenu ? '' : 'none';
    const sedeBar = document.getElementById('sede-bar');
    if (sedeBar) sedeBar.style.display = toMenu ? '' : 'none';

    if (toHome) {
      window.scrollTo(0, 0);
      await initHomeView({
        onSedeSelected: s => { if (!_menuInited) _initConSede(s); else switchView('menu'); },
        onIrACuenta: () => switchView('cuenta'),
      });
    } else if (toMenu) {
      window.scrollTo(0, menuScrollY);
      if (_pendingCatScroll) {
        const target = _pendingCatScroll;
        _pendingCatScroll = null;
        setTimeout(() => activarGrupo(target, true), 50);
      }
    } else {
      window.scrollTo(0, 0);
      if (toView === 'cuenta') {
        await initCuentaView({
          onIrAlMenu:       () => switchView('menu'),
          onMisPedidos:     () => switchView('pedidos'),
          onMisDirecciones: () => switchView('direcciones'),
          onFavoritos:      () => switchView('favoritos'),
        });
      } else if (toView === 'pedidos') {
        await initMisPedidosView({
          onVolver:   () => switchView(prev),
          onIrAlMenu: () => switchView('menu'),
        });
      } else if (toView === 'direcciones') {
        initMisDireccionesView({
          onVolver: () => switchView(prev),
        });
      } else if (toView === 'favoritos') {
        initMisFavoritosView({
          onVolver: () => switchView(prev),
          onAgregarProducto: producto => {
            switchView('menu');
            setTimeout(() => abrirProductSheet(producto), 400);
          },
        });
      }
    }

    currentView = toView;

    // Actualizar botón activo en bottom nav
    document.getElementById('bottom-nav-inicio')?.classList.toggle('pw-bottom-nav-btn--active', toHome);
    document.getElementById('bottom-nav-menu')?.classList.toggle('pw-bottom-nav-btn--active', toMenu);
    document.getElementById('bottom-nav-favoritos')?.classList.toggle('pw-bottom-nav-btn--active', toView === 'favoritos');
    document.getElementById('bottom-nav-cuenta')?.classList.toggle('pw-bottom-nav-btn--active',
      ['cuenta', 'pedidos', 'direcciones'].includes(toView));

    // Revelar — también filtramos por e.target para ignorar hijos
    t.className = `pw-page-transition pw-page-transition--${toHome ? 'reveal-right' : 'reveal'}`;
    function onRevealEnd(e) {
      if (e.target !== t) return;
      t.removeEventListener('animationend', onRevealEnd);
      t.remove();
    }
    t.addEventListener('animationend', onRevealEnd);
  }
  t.addEventListener('animationend', onCoverEnd);
}

// Exponer para que el SW pueda navegar al abrir una notificación
window.__dpSwitchView = switchView;

// Conectar listeners comunes
initHeader();
const SHEET_TRANSITION_MS = 280; // coincide con --dp-transition (0.28s)

// ── MODAL ¿SALIR SIN FINALIZAR? ───────────────────────────────
let _salirCb = null;
function mostrarModalSalir(onConfirmar) {
  _salirCb = onConfirmar;
  document.getElementById('pw-salir-overlay').classList.add('open');
}
function cerrarModalSalir() {
  document.getElementById('pw-salir-overlay').classList.remove('open');
  _salirCb = null;
}
document.getElementById('pw-salir-quedar')?.addEventListener('click', cerrarModalSalir);
document.getElementById('pw-salir-salir')?.addEventListener('click', () => {
  const cb = _salirCb;
  cerrarModalSalir();
  cb?.();
});


initBottomNav({
  onInicio: () => {
    const sheets = [productSheet, cartSheet, checkoutSheet, promoSheet, sabor2Sheet];
    const openSheet = sheets.find(s => s?.classList.contains('open'));
    if (openSheet) {
      cerrarSheet(openSheet);
      setTimeout(() => switchView('home'), SHEET_TRANSITION_MS);
    } else {
      switchView('home');
    }
  },
  onMenu: () => {
    const sheets = [productSheet, cartSheet, checkoutSheet, promoSheet, sabor2Sheet];
    const openSheet = sheets.find(s => s?.classList.contains('open'));
    if (openSheet) { cerrarSheet(openSheet); return; }
    if (!getSedeActual()) { switchView('home'); return; }
    switchView('menu');
  },
  onCuenta:    () => switchView('cuenta'),
  onFavoritos: () => switchView('favoritos'),
});

// Exponer altura real del nav como variable CSS
(function setNavHeight() {
  const nav = document.querySelector('.pw-bottom-nav');
  if (!nav) return;
  const update = () => document.documentElement.style.setProperty('--nav-height', nav.offsetHeight + 'px');
  update();
  new ResizeObserver(update).observe(nav);
})();

// Tamaños que permiten mezcla de 2 sabores (igual que TAMANOS_CON_BORDE)
const TAMANOS_MIXABLES = TAMANOS_CON_BORDE; // Pequeña, Mediana, Grande, Jumbo


// Info visual para tarjetas de tamaño de pizza
const PIZZA_SIZES = {
  'Porción': { cms: 'Triangular', porciones: '1 porción' },
  'Pizzeta': { cms: '22 Cms', porciones: 'Personal' },
  'Pequeña': { cms: '30 Cms', porciones: '4 porciones' },
  'Mediana':  { cms: '35 Cms', porciones: '6 porciones' },
  'Grande':   { cms: '40 Cms', porciones: '8 porciones' },
  'Jumbo':    { cms: '50 Cms', porciones: '10 porciones' },
};

// Sedes donde "Porción" → "Pizzeta" en pizzas clásicas/típicas/especiales
const SEDES_PIZZETA  = new Set(['megamall', 'acropolis', 'unico', 'piedecuesta']);
const CATS_PIZZETA   = new Set(['Pizzas Clásicas', 'Pizzas Típicas', 'Pizzas Especiales']);

function adaptarProductoParaSede(producto) {
  const sedeNombre = (getSedeActual()?.name || '').toLowerCase().trim();
  if (!SEDES_PIZZETA.has(sedeNombre)) return producto;
  if (!CATS_PIZZETA.has(producto.categoria)) return producto;
  if (!producto.opciones?.['Porción']) return producto;
  const { 'Porción': precioPorcion, ...resto } = producto.opciones;
  return { ...producto, opciones: { 'Pizzeta': precioPorcion, ...resto } };
}

// Info visual para tarjetas de tamaño de calzone
const CALZONE_SIZES = {
  'Pequeño': { cms: '', porciones: '1 persona' },
  'Grande':  { cms: '', porciones: '2-3 personas' },
};



const CAT_EMOJI = {
  'Pizzas Especiales':      '🍕',
  'Pizzas Clásicas':        '🍕',
  'Pizzas Típicas':         '🍕',
  'Pizzas Estofadas':       '🍕',
  'Pizzas Super Estofadas': '🍕',
  'Pizzetas Premium':       '🍕',
  'Lasañas':                '🫕',
  'Pastas':                 '🍝',
  'Sandwiches':             '🥪',
  'Hamburguesas':           '🍔',
  'Ensaladas':              '🥗',
  'Stromboli':              '🌯',
  'Calzones':               '🫓',
  'Jugos Naturales':        '🥤',
  'Refrescos':              '🥤',
  'Limonadas':              '🍋',
  'Sodas':                  '🥤',
  'Cervezas':               '🍺',
  'Otros':                  '🥤',
  'Maicitos':               '🌽',
  'Entradas/Adición':       '🍞',
};

// ── ESTADO ────────────────────────────────────────────────────
let productoActivo         = null;
let cantActual             = 1;
let opcionActiva           = null;
let adicionesSeleccionadas = [];
let bordeSeleccionado      = null;
let mezclaState            = null; // { saboresDisponibles, sabor1, tamano, precio1 }
let saborCalzone           = null;
let proteinasSeleccionadas = []; // para pastas Mixto

// ── ELEMENTOS ─────────────────────────────────────────────────
const headerSede        = document.getElementById('sede-bar'); // franja debajo del header
const sedeSheet         = document.getElementById('sede-sheet');
const catsNav           = document.getElementById('cats-nav');
const menuBody          = document.getElementById('menu-body');
const closedBanner      = document.getElementById('closed-banner');
const closedMsg         = document.getElementById('closed-msg');
const overlay           = document.getElementById('overlay');
const productSheet      = document.getElementById('product-sheet');
const cartSheet         = document.getElementById('cart-sheet');
const sabor2Sheet       = document.getElementById('sabor2-sheet');
const promoSheet        = document.getElementById('promo-sheet');
const checkoutSheet     = document.getElementById('checkout-sheet');
const bottomCartBadge   = document.getElementById('bottom-cart-badge');
const sheetNombre       = document.getElementById('sheet-nombre');
const sheetDesc         = document.getElementById('sheet-desc');
const sheetOpcionesWrap = document.getElementById('sheet-opciones-wrap');
const sheetOpciones     = document.getElementById('sheet-opciones');
const sheetMezclaWrap   = document.getElementById('sheet-mezcla-wrap');
const sheetAdicionesWrap= document.getElementById('sheet-adiciones-wrap');
const sheetAdicionesEl  = document.getElementById('sheet-adiciones');
const sheetBordesWrap   = document.getElementById('sheet-bordes-wrap');
const sheetBordesEl     = document.getElementById('sheet-bordes');
const cantNum           = document.getElementById('cant-num');
const sheetObs          = document.getElementById('sheet-obs');
const btnAgregar        = document.getElementById('btn-agregar');
const sabor2Titulo      = document.getElementById('sabor2-titulo');
const sabor2Subtitulo   = document.getElementById('sabor2-subtitulo');
const sabor2Buscar      = document.getElementById('sabor2-buscar');
const sabor2Grid        = document.getElementById('sabor2-grid');

// ── INIT ──────────────────────────────────────────────────────
function init() {
  const sede = getSedeActual();

  // Landing siempre en cuenta (Drive Puntos)
  ALL_VIEWS.forEach(v => {
    const el = document.getElementById(`view-${v}`);
    if (el) el.style.display = v === 'cuenta' ? '' : 'none';
  });
  document.getElementById('main-footer').style.display = 'none';
  const sedeBarEl = document.getElementById('sede-bar');
  if (sedeBarEl) sedeBarEl.style.display = 'none';

  // Bottom nav: activar cuenta
  document.getElementById('bottom-nav-menu')?.classList.remove('pw-bottom-nav-btn--active');
  document.getElementById('bottom-nav-cuenta')?.classList.add('pw-bottom-nav-btn--active');
  window.scrollTo(0, 0);

  if (sede) {
    // Inicializar el menú en background (disponible sin esperas al navegar)
    _initConSede(sede);
  }

  initCuentaView({
    onIrAlMenu:       () => { if (getSedeActual()) switchView('menu'); else switchView('home'); },
    onMisPedidos:     () => switchView('pedidos'),
    onMisDirecciones: () => switchView('direcciones'),
    onFavoritos:      () => switchView('favoritos'),
  });
}

function _initConSede(sede) {
  _menuInited = true;
  const nombre = displayNombre(sede);
  if (headerSede) headerSede.innerHTML = `
    <div class="pw-sede-bar-box">
      <div class="pw-sede-bar-info">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="pw-sede-bar-pin"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/><circle cx="12" cy="9" r="2.5"/></svg>
        <div class="pw-sede-bar-text">
          <span class="pw-sede-bar-label">Preparando desde</span>
          <strong class="pw-sede-bar-nombre">${nombre}</strong>
        </div>
      </div>
      <button class="pw-sede-bar-cambiar" id="btn-cambiar-sede">Cambiar sede</button>
    </div>`;
  document.title = `Drive Pizza — ${nombre}`;
  document.getElementById('cart-sede-chip').textContent = nombre;
  document.getElementById('co-sede-chip').textContent   = nombre;

  // Links redes sociales del footer: datos de la sede o fallback Linktree
  const WA_FALLBACK = 'https://linktr.ee/drivepizzabga';
  const waUrl = sede.whatsapp ? `https://wa.me/${sede.whatsapp}` : WA_FALLBACK;
  document.querySelectorAll('.pw-footer-wa-btn, .pw-footer-social-link[aria-label="WhatsApp"]')
    .forEach(el => { el.href = waUrl; });
  if (sede.instagram) document.querySelector('.pw-footer-social-link[aria-label="Instagram"]').href = sede.instagram;
  if (sede.facebook)  document.querySelector('.pw-footer-social-link[aria-label="Facebook"]').href  = sede.facebook;
  if (sede.tiktok)    document.querySelector('.pw-footer-social-link[aria-label="TikTok"]').href    = sede.tiktok;

  if (!estaAbierta(sede)) {
    closedMsg.innerHTML = `En este momento abrimos hoy a las ${formatApertura(sede)}. Puedes explorar el menú y <strong>programar tu pedido</strong>.`;
    closedBanner.style.display = '';
  }

  initPromos({
    pushItem,
    renderCarrito,
    abrirSheet,
    cerrarSheet: () => cerrarSheet(promoSheet),
    promoSheet,
  });

  renderCategorias();
  renderProductos();
  initImgLoadListeners();
  renderCarrito();
  setupListeners();

  // Altura del header para que pw-sub-shell sepa dónde pegarse
  const menuShellEl = document.querySelector('.pw-menu-shell');
  const subShellEl  = document.querySelector('.pw-sub-shell');
  if (menuShellEl) {
    document.documentElement.style.setProperty('--pw-header-h', menuShellEl.offsetHeight + 'px');
  }
  if (menuShellEl && subShellEl) {
    document.documentElement.style.setProperty('--pw-sticky-top', (menuShellEl.offsetHeight + subShellEl.offsetHeight) + 'px');
  }

  // Buscador de productos
  const menuSearch = document.getElementById('menu-search');
  menuSearch?.addEventListener('input', () => {
    const q = menuSearch.value.trim().toLowerCase();
    menuBody.querySelectorAll('.pw-cat-section').forEach(sec => {
      let visible = 0;
      sec.querySelectorAll('.pw-product-card').forEach(card => {
        const p = JSON.parse(decodeURIComponent(card.dataset.p));
        const match = !q || p.nombre.toLowerCase().includes(q);
        card.style.display = match ? '' : 'none';
        if (match) visible++;
      });
      sec.style.display = visible === 0 ? 'none' : '';
    });
  });

  // Scroll a la categoría elegida en la página anterior
  const catParam = new URLSearchParams(location.search).get('cat');
  if (catParam && catParam !== 'null') {
    setTimeout(() => scrollToSection('sec-' + catParam.replace(/\s+/g, '-')), 80);
  }

  // Si venimos del home (primera selección de sede), mostrar el menú
  if (currentView === 'home') {
    ALL_VIEWS.forEach(v => {
      const el = document.getElementById(`view-${v}`);
      if (el) el.style.display = v === 'menu' ? '' : 'none';
    });
    document.getElementById('main-footer').style.display = '';
    const sedeBarEl = document.getElementById('sede-bar');
    if (sedeBarEl) sedeBarEl.style.display = '';
    currentView = 'menu';
  }
}

// ── NAVEGACIÓN AGRUPADA ────────────────────────────────────────
const GRUPOS_NAV = [
  { label: 'Pizzas',       cats: ['Pizzas Super Estofadas', 'Pizzas Estofadas', 'Pizzetas Premium', 'Pizzas Especiales', 'Pizzas Clásicas', 'Pizzas Típicas'] },
  { label: 'Calzones',     cats: ['Calzones'] },
  { label: 'Stromboli',    cats: ['Stromboli'] },
  { label: 'Hamburguesas', cats: ['Hamburguesas'] },
  { label: 'Sandwiches',   cats: ['Sandwiches'] },
  { label: 'Pastas',       cats: ['Pastas'] },
  { label: 'Lasañas',      cats: ['Lasañas'] },
  { label: 'Maicitos',     cats: ['Maicitos'] },
  { label: 'Entradas',     cats: ['Entradas/Adición'] },
  { label: 'Ensaladas',    cats: ['Ensaladas'] },
  { label: 'Bebidas',      cats: ['Jugos Naturales', 'Refrescos', 'Limonadas', 'Sodas', 'Cervezas', 'Otros'] },
];

const CAT_ICONS = {
  'Pizzas':       `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(0 5) rotate(150 12 12)"><g transform="translate(12 12) scale(1.2) translate(-12 -12)"><path d="M9.44 9.44Q12 4 14.56 9.44L17.44 15.56Q20 21 14 21L10 21Q4 21 6.56 15.56Z"/><circle cx="12" cy="13" r="1.2" fill="currentColor" stroke="none"/><circle cx="9.5" cy="17" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="17" r="1" fill="currentColor" stroke="none"/></g></g></svg>`,
  'Bebidas':      `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h10l-1.5 16h-7L7 3z"/><line x1="6" y1="8" x2="18" y2="8"/></svg>`,
  'Calzones':     `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 15 Q5 6 12 5 Q19 6 19 15 Q15 21 12 21 Q9 21 5 15z"/><path d="M5 15 Q12 12 19 15"/></svg>`,
  'Stromboli':    `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="8" rx="4"/><line x1="8" y1="11" x2="8" y2="13"/><line x1="12" y1="11" x2="12" y2="13"/><line x1="16" y1="11" x2="16" y2="13"/></svg>`,
  'Hamburguesas': `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8 Q12 4 20 8"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="4" y1="19" x2="20" y2="19"/></svg>`,
  'Sandwiches':   `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6 Q12 3 20 6"/><line x1="4" y1="10" x2="20" y2="10"/><line x1="4" y1="14" x2="20" y2="14"/><path d="M4 18 Q12 21 20 18"/></svg>`,
  'Ensaladas':    `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 Q17 7 15 13"/><path d="M12 3 Q7 7 9 13"/><path d="M9 13 Q12 20 15 13"/><line x1="7" y1="13" x2="17" y2="13"/></svg>`,
  'Lasañas':      `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="4" rx="1"/><rect x="3" y="10" width="18" height="4" rx="1"/><rect x="3" y="15" width="18" height="4" rx="1"/></svg>`,
  'Pastas':       `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="3" x2="12" y2="21"/><path d="M8 7 Q12 5 16 7"/><path d="M6 12 Q12 10 18 12"/><path d="M8 17 Q12 15 16 17"/></svg>`,
  'Maicitos':     `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4 Q9 2 12 2 Q15 2 15 4 Q17 7 17 13 Q17 19 12 21 Q7 19 7 13 Q7 7 9 4z"/><circle cx="12" cy="7" r="1" fill="currentColor" stroke="none"/><circle cx="10" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="14" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="15" r="1" fill="currentColor" stroke="none"/></svg>`,
  'Entradas':     `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="3" x2="8" y2="21"/><path d="M5 3h6v9a3 3 0 01-6 0V3z"/><line x1="16" y1="3" x2="16" y2="21"/></svg>`,
};


const CAT_TO_GRUPO = {};
GRUPOS_NAV.forEach(g => g.cats.forEach(c => { CAT_TO_GRUPO[c] = g.label; }));


function scrollToSection(id) {
  const sec = document.getElementById(id);
  if (!sec) return;

  const shellH    = document.querySelector('.pw-menu-shell')?.offsetHeight ?? 0;
  const subShellH = document.querySelector('.pw-sub-shell')?.offsetHeight ?? 0;
  const offset    = shellH + subShellH + 4;
  window.scrollTo({ top: sec.getBoundingClientRect().top + window.scrollY - offset, behavior: 'smooth' });
}

function activarGrupo(grupoLabel, scroll) {
  catsNav.querySelectorAll('.pw-cat-pill').forEach(p => {
    const activo = p.dataset.grupo === grupoLabel;
    p.classList.toggle('active', activo);
    if (activo) p.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  });

  if (!scroll) return;

  const grupo = GRUPOS_NAV.find(g => g.label === grupoLabel);
  const id = grupo?.cats[0]
    ? 'sec-' + grupo.cats[0].replace(/\s+/g, '-')
    : null;
  if (id) scrollToSection(id);
}

function renderCategorias() {
  catsNav.innerHTML = GRUPOS_NAV.map(g =>
    `<button class="pw-cat-pill" data-grupo="${g.label}">${CAT_ICONS[g.label] || ''}${g.label}</button>`
  ).join('');

  catsNav.querySelectorAll('.pw-cat-pill').forEach(pill => {
    pill.addEventListener('click', () => activarGrupo(pill.dataset.grupo, true));
  });

  activarGrupo('Pizzas', false);
}

// ── RENDER PRODUCTOS ──────────────────────────────────────────
function renderProductos() {
  menuBody.innerHTML = GRUPOS_NAV.flatMap(g => g.cats).map(cat => {
    const productos = menuData[cat];
    if (!productos) return '';
    const secId = 'sec-' + cat.replace(/\s+/g, '-');

    const cardsHTML = productos.map(p => {
      const precios        = Object.values(p.opciones);
      const minPrecio      = Math.min(...precios);
      const tieneVariantes = Object.keys(p.opciones).length > 1;
      const dataP          = encodeURIComponent(JSON.stringify({ ...p, categoria: cat }));
      const imgSrc         = PRODUCT_IMAGES[p.nombre];
      const emoji          = CAT_EMOJI[cat] || '🍽️';
      const imgHTML        = imgSrc
        ? `<img src="${imgSrc}" alt="${p.nombre}" loading="lazy">`
        : `<span class="pw-product-img-emoji">${emoji}</span>`;
      return `
        <div class="pw-product-card" data-p="${dataP}" tabindex="0" role="button"
             aria-label="Agregar ${p.nombre}">
          <div class="pw-product-img${imgSrc ? '' : ' pw-product-img--placeholder'}">${imgHTML}<button class="pw-product-fav-btn" tabindex="-1" aria-label="Agregar a favoritos"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 000-7.78z"/></svg></button></div>
          <div class="pw-product-info">
            <div class="pw-product-nombre">${p.nombre}</div>
            ${p.descripcion ? `<div class="pw-product-desc">${p.descripcion}</div>` : ''}
            ${cat === 'Hamburguesas' ? `<span class="pw-incluye-badge"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="#314B27"/><polyline points="4.5,8.5 7,11 11.5,5" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Incluye papas a la francesa</span>` : ''}
            <div class="pw-product-footer">
              <div class="pw-product-price">
                ${tieneVariantes ? '<span class="pw-product-desde">Desde </span>' : ''}
                ${formatPrecio(minPrecio)}
              </div>
              <div class="pw-product-add" aria-hidden="true">+</div>
            </div>
          </div>
        </div>`;
    }).join('');

    return `
      <section class="pw-cat-section" id="${secId}">
        <div class="pw-cat-section-title">${cat}</div>
        <div class="pw-product-list">${cardsHTML}</div>
      </section>`;
  }).join('');

  menuBody.querySelectorAll('.pw-product-card').forEach(card => {
    const producto = JSON.parse(decodeURIComponent(card.dataset.p));
    const abrir = () => abrirProductSheet(producto);
    card.addEventListener('click', abrir);
    card.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); }
    });

    // Corazon favorito
    const favBtn = card.querySelector('.pw-product-fav-btn');
    if (favBtn) {
      const isFav = isFavorito(producto.nombre);
      favBtn.classList.toggle('pw-product-fav-btn--active', isFav);
      if (isFav) favBtn.setAttribute('aria-label', 'Quitar de favoritos');
      favBtn.addEventListener('click', e => {
        e.stopPropagation();
        const isNowFav = toggleFavorito(producto, producto.categoria);
        favBtn.classList.toggle('pw-product-fav-btn--active', isNowFav);
        favBtn.setAttribute('aria-label', isNowFav ? 'Quitar de favoritos' : 'Agregar a favoritos');
      });
    }
  });

  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const catKey     = entry.target.id.replace('sec-', '').replace(/-/g, ' ');
      const grupoLabel = CAT_TO_GRUPO[catKey] || catKey;

      catsNav.querySelectorAll('.pw-cat-pill').forEach(p => {
        const activo = p.dataset.grupo === grupoLabel;
        p.classList.toggle('active', activo);
        if (activo) p.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      });

    });
  }, { rootMargin: '-45% 0px -55% 0px' });

  menuBody.querySelectorAll('.pw-cat-section').forEach(sec => observer.observe(sec));

  initActiveCatTitle();
}

function initImgLoadListeners() {
  menuBody.querySelectorAll('.pw-product-img img').forEach(img => {
    const c = img.parentElement;
    if (img.complete && img.naturalWidth > 0) {
      img.classList.add('pw-img-loaded');
    } else {
      c.classList.add('pw-img-loading');
      const done = () => {
        img.classList.add('pw-img-loaded');
        c.classList.remove('pw-img-loading');
      };
      img.addEventListener('load',  done, { once: true });
      img.addEventListener('error', done, { once: true });
    }
  });
}

// ── PASTAS MIXTO — selector de 2 proteínas ────────────────────
function renderProteinasSelector() {
  const proteinas = [...new Set(
    Object.keys(productoActivo.opciones).flatMap(k => k.split('/'))
  )];
  sheetOpciones.className = 'pw-opciones pw-opciones-proteinas';
  sheetOpciones.innerHTML = proteinas.map(p =>
    `<button class="pw-opcion-btn pw-proteina-btn" data-proteina="${p}">
       ${p.charAt(0).toUpperCase() + p.slice(1)}
     </button>`
  ).join('');
  sheetOpciones.querySelectorAll('.pw-proteina-btn').forEach(btn =>
    btn.addEventListener('click', () => toggleProteina(btn.dataset.proteina))
  );
}

function toggleProteina(proteina) {
  const idx = proteinasSeleccionadas.indexOf(proteina);
  if (idx >= 0) {
    proteinasSeleccionadas.splice(idx, 1);
  } else if (proteinasSeleccionadas.length < 2) {
    proteinasSeleccionadas.push(proteina);
  }

  sheetOpciones.querySelectorAll('.pw-proteina-btn').forEach(btn => {
    const p   = btn.dataset.proteina;
    const sel = proteinasSeleccionadas.includes(p);
    btn.classList.toggle('active', sel);
    btn.disabled = !sel && proteinasSeleccionadas.length >= 2;
  });

  if (proteinasSeleccionadas.length === 2) {
    const key = Object.keys(productoActivo.opciones).find(k => {
      const partes = k.split('/');
      return proteinasSeleccionadas.every(p => partes.includes(p));
    });
    if (key) {
      opcionActiva = { nombre: key, precio: productoActivo.opciones[key] };
      const valEl  = document.getElementById('tamano-selecc-val');
      if (valEl) valEl.textContent =
        `${proteinasSeleccionadas.map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(' + ')} · ${formatPrecio(opcionActiva.precio)}`;
      document.getElementById('tamano-opts').style.display   = 'none';
      document.getElementById('tamano-selecc').style.display = '';
    }
  } else {
    opcionActiva = null;
  }

  actualizarEstadoPasos();
  actualizarBtnAgregar();
}

function initActiveCatTitle() {
  const titleEl = document.getElementById('active-cat-title');
  if (!titleEl) return;

  const subShell  = document.querySelector('.pw-sub-shell');
  const catSections = [...menuBody.querySelectorAll('.pw-cat-section')];
  const catTitles   = [...menuBody.querySelectorAll('.pw-cat-section-title')];
  if (!catSections.length) return;

  // Primera tarjeta de cada sección como punto de referencia
  const firstCards = catSections.map(s => s.querySelector('.pw-product-card'));

  titleEl.textContent = catTitles[0].textContent;

  let fadeTimer = null;
  function setTitle(newText) {
    if (titleEl.dataset.pending === newText || titleEl.textContent === newText) return;
    titleEl.dataset.pending = newText;
    titleEl.style.opacity = '0';
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => {
      titleEl.textContent = newText;
      titleEl.style.opacity = '1';
      delete titleEl.dataset.pending;
    }, 130);
  }

  let ticking = false;
  function update() {
    const atBottom = (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 10);
    let activeIdx = 0;
    if (atBottom) {
      activeIdx = catSections.length - 1;
    } else {
      const anticipation = window.innerWidth >= 600 ? 120 : 90;
      const threshold = (subShell ? subShell.getBoundingClientRect().bottom : 0) + anticipation;
      for (let i = catSections.length - 1; i >= 0; i--) {
        const ref = firstCards[i] || catSections[i];
        if (ref.getBoundingClientRect().top <= threshold) {
          activeIdx = i;
          break;
        }
      }
    }
    setTitle(catTitles[activeIdx].textContent);
    ticking = false;
  }

  window.addEventListener('scroll', () => {
    if (!ticking) { requestAnimationFrame(update); ticking = true; }
  }, { passive: true });
}

// ── ESTADO DE PASOS (activar/desactivar) ──────────────────────
function actualizarEstadoPasos() {
  if (!productoActivo) return;
  const tieneVariantes = Object.keys(productoActivo.opciones).length > 1;
  const tieneSabores   = !!productoActivo.sabores;
  const opcionOk       = !tieneVariantes || opcionActiva !== null;
  const saborOk        = !tieneSabores || saborCalzone !== null;
  document.getElementById('step-sabor')?.classList.toggle('pw-step-disabled', !opcionOk);
  ['step-personalizar', 'step-cantidad', 'step-obs'].forEach(id => {
    document.getElementById(id)?.classList.toggle('pw-step-disabled', !opcionOk || !saborOk);
  });
}

// ── LABELS DE PASOS (scroll vertical) ────────────────────────
function renderStepLabels() {
  if (!productoActivo) return;
  const tieneVariantes = Object.keys(productoActivo.opciones).length > 1;
  const tieneSabores   = !!productoActivo.sabores;
  const esAdicionable  = CATS_PIZZAS.includes(productoActivo.categoria) || CATEGORIAS_ADICIONABLES[productoActivo.categoria] !== undefined;

  const visibles = [];
  if (tieneVariantes) visibles.push('tamano');
  if (tieneSabores)   visibles.push('sabor');
  if (esAdicionable)  visibles.push('personalizar');
  visibles.push('cantidad');
  visibles.push('obs');

  const total = visibles.length;

  document.getElementById('step-tamano').style.display       = tieneVariantes ? '' : 'none';
  document.getElementById('step-personalizar').style.display = esAdicionable  ? '' : 'none';

  visibles.forEach((key, i) => {
    const el = document.getElementById('step-num-' + key);
    if (el) el.textContent = `Paso ${i + 1} de ${total}`;
  });
}

// ── PRODUCT SHEET ─────────────────────────────────────────────
function abrirProductSheet(producto) {
  productoActivo         = adaptarProductoParaSede(producto);
  cantActual             = 1;
  opcionActiva           = null;
  adicionesSeleccionadas = [];
  bordeSeleccionado      = null;
  mezclaState            = null;
  saborCalzone           = null;
  proteinasSeleccionadas = [];
  sheetObs.value         = '';

  // Meta Pixel — ViewContent
  if (typeof fbq !== 'undefined') {
    const _precios    = Object.values(productoActivo.opciones).map(o => o.precio);
    const _precioMin  = _precios.length ? Math.min(..._precios) : 0;
    fbq('track', 'ViewContent', {
      content_name:     productoActivo.nombre,
      content_category: productoActivo.categoria,
      value:            _precioMin,
      currency:         'COP',
    });
  }

  const stepSaborEl = document.getElementById('step-sabor');
  if (stepSaborEl) stepSaborEl.style.display = 'none';
  const saborOptsEl   = document.getElementById('sabor-opts');
  const saborSeleccEl = document.getElementById('sabor-selecc');
  if (saborOptsEl)   saborOptsEl.style.display   = '';
  if (saborSeleccEl) saborSeleccEl.style.display = 'none';

  // Cerrar adiciones en mobile al abrir nuevo producto
  document.getElementById('sheet-adiciones-body')?.classList.remove('open');
  document.getElementById('btn-adiciones-toggle')?.setAttribute('aria-expanded', 'false');
  document.getElementById('sheet-bordes-body')?.classList.remove('open');
  document.getElementById('btn-bordes-toggle')?.setAttribute('aria-expanded', 'false');
  // Resetear tarjetas de tamaño y mezcla
  const tamanoOpts   = document.getElementById('tamano-opts');
  const tamanoSelecc = document.getElementById('tamano-selecc');
  const mezclaSelecc = document.getElementById('mezcla-selecc');
  if (tamanoOpts)   tamanoOpts.style.display   = '';
  if (tamanoSelecc) tamanoSelecc.style.display = 'none';
  if (mezclaSelecc) mezclaSelecc.style.display = 'none';

  // Imagen del producto
  const sheetImgWrap  = document.getElementById('sheet-img-wrap');
  const sheetImg      = document.getElementById('sheet-img');
  const sheetImgEmoji = document.getElementById('sheet-img-emoji');
  const imgSrc        = PRODUCT_IMAGES[productoActivo.nombre];
  if (imgSrc) {
    sheetImg.src              = imgSrc;
    sheetImg.style.display    = '';
    if (sheetImgEmoji) sheetImgEmoji.style.display = 'none';
  } else {
    sheetImg.src              = '';
    sheetImg.style.display    = 'none';
    if (sheetImgEmoji) {
      sheetImgEmoji.textContent  = CAT_EMOJI[productoActivo.categoria] || '🍽️';
      sheetImgEmoji.style.display = '';
    }
  }
  sheetImgWrap.classList.add('has-img');

  sheetNombre.textContent = producto.nombre;
  sheetDesc.textContent   = producto.descripcion || '';
  const papasBanner = document.getElementById('sheet-papas-banner');
  if (papasBanner) papasBanner.style.display = productoActivo.categoria === 'Hamburguesas' ? '' : 'none';

  const CATS_BEBIDAS    = ['Refrescos', 'Jugos Naturales', 'Limonadas', 'Sodas', 'Cervezas', 'Otros'];
  const esBebida        = CATS_BEBIDAS.includes(productoActivo.categoria);
  const esPastaMixta    = productoActivo.categoria === 'Pastas' &&
                          Object.keys(productoActivo.opciones).every(k => k.includes('/'));
  const esPastaSencilla = productoActivo.categoria === 'Pastas' &&
                          Object.keys(productoActivo.opciones).every(k => !k.includes('/') && k !== 'Unidad');

  document.getElementById('step-tamano-title').textContent =
    esBebida         ? 'Elige un sabor'
    : esPastaMixta   ? 'Elige 2 proteínas'
    : esPastaSencilla ? 'Elige 1 proteína'
    : 'Elige un tamaño';

  const opciones = Object.entries(productoActivo.opciones);

  if (esPastaMixta) {
    sheetOpcionesWrap.style.display = '';
    renderProteinasSelector();
  } else if (opciones.length === 1) {
    opcionActiva = { nombre: opciones[0][0], precio: opciones[0][1] };
    sheetOpcionesWrap.style.display = 'none';
    if (productoActivo.sabores) renderSaborStep();
  } else {
    sheetOpcionesWrap.style.display = '';
    const esCalzone = ['Calzones', 'Stromboli'].includes(productoActivo.categoria);
    const sizeMap   = esCalzone ? CALZONE_SIZES : PIZZA_SIZES;
    const usaCards  = opciones.every(([nombre]) => sizeMap[nombre]);
    sheetOpciones.className = usaCards
      ? `pw-opciones pw-opciones-grid${esCalzone ? ' pw-opciones-grid--calzone' : ''}`
      : 'pw-opciones';
    sheetOpciones.innerHTML = opciones.map(([nombre, precio]) => {
      const size = sizeMap[nombre];
      if (size) {
        return `<button class="pw-opcion-btn pw-opcion-card"
                         data-nombre="${nombre}" data-precio="${precio}">
                  <span class="pw-opcion-card-nombre">${nombre}</span>
                  ${size.cms ? `<span class="pw-opcion-card-cms">${size.cms}</span>` : ''}
                  <span class="pw-opcion-card-porciones">${size.porciones}</span>
                  <span class="pw-opcion-precio">${formatPrecio(precio)}</span>
                </button>`;
      }
      return `<button class="pw-opcion-btn"
                       data-nombre="${nombre}" data-precio="${precio}">
                ${nombre}
                <span class="pw-opcion-precio">${formatPrecio(precio)}</span>
              </button>`;
    }).join('');

    sheetOpciones.querySelectorAll('.pw-opcion-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        sheetOpciones.querySelectorAll('.pw-opcion-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        opcionActiva           = { nombre: btn.dataset.nombre, precio: Number(btn.dataset.precio) };
        cantActual             = 1;
        adicionesSeleccionadas = [];
        bordeSeleccionado      = null;
        mezclaState            = null;
        saborCalzone           = null;
        cantNum.textContent    = cantActual;
        actualizarMezclaBtn();
        renderAdicionesSection();
        actualizarResumenTamano();
        actualizarResumenBorde();
        actualizarResumenAdiciones();
        if (productoActivo.sabores) renderSaborStep();
        actualizarEstadoPasos();
        actualizarBtnAgregar();
      });
    });
  }

  cantNum.textContent = cantActual;
  actualizarMezclaBtn();
  renderAdicionesSection();
  actualizarResumenBorde();
  actualizarResumenAdiciones();
  actualizarEstadoPasos();
  renderStepLabels();
  actualizarBtnAgregar();
  abrirSheet(productSheet);
}

// ── BOTÓN ½+½ ─────────────────────────────────────────────────
function actualizarMezclaBtn() {
  const esPizza = productoActivo && CATS_PIZZAS.includes(productoActivo.categoria);
  const mixable = esPizza && (!opcionActiva || TAMANOS_MIXABLES.has(opcionActiva.nombre));
  sheetMezclaWrap.style.display = mixable ? '' : 'none';
}

// ── STEP SABOR (calzones y productos con sabores) ─────────────
function renderSaborStep() {
  const stepSabor    = document.getElementById('step-sabor');
  const saborOpts    = document.getElementById('sabor-opts');
  const saborSelecc  = document.getElementById('sabor-selecc');
  const sheetSabores = document.getElementById('sheet-sabores');
  if (!stepSabor || !sheetSabores) return;

  saborSelecc.style.display = 'none';
  saborOpts.style.display   = '';
  stepSabor.style.display   = '';

  const lista = productoActivo.sabores === 'clasicos'         ? SABORES_CLASICOS
              : productoActivo.sabores === 'tipicosEspeciales' ? SABORES_TIPICOS_ESPECIALES
              : [];
  sheetSabores.className = 'pw-opciones pw-opciones-list';
  sheetSabores.innerHTML = lista.map(s =>
    `<button class="pw-opcion-btn pw-opcion-sabor" data-sabor="${s.nombre}">
      <span class="pw-opcion-sabor-nombre">${s.nombre}</span>
      ${s.descripcion ? `<span class="pw-opcion-sabor-desc">${s.descripcion}</span>` : ''}
    </button>`
  ).join('');

  sheetSabores.querySelectorAll('.pw-opcion-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      sheetSabores.querySelectorAll('.pw-opcion-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      saborCalzone = btn.dataset.sabor;
      document.getElementById('sabor-selecc-val').textContent = saborCalzone;
      saborOpts.style.display   = 'none';
      saborSelecc.style.display = '';
      actualizarEstadoPasos();
      actualizarBtnAgregar();
    });
  });

  actualizarEstadoPasos();
  actualizarBtnAgregar();
}

function abrirSegundoSabor() {
  if (!productoActivo) return;
  if (!opcionActiva) {
    const modal = document.getElementById('modal-aviso-tamano');
    if (modal) {
      modal.style.display = '';
      const cerrar = () => { modal.style.display = 'none'; };
      document.getElementById('btn-aviso-tamano-ok').onclick    = cerrar;
      modal.onclick = (e) => { if (e.target === modal) cerrar(); };
    }
    return;
  }

  const sabor1  = productoActivo;
  const tamano  = opcionActiva.nombre;
  const precio1 = opcionActiva.precio;

  // Reúne todos los sabores de pizza (excluye Pizzetas) que tengan ese tamaño
  const llavesPizzas = CATS_PIZZAS.filter(k => k !== 'Pizzetas Premium');
  let todosSabores = [];
  llavesPizzas.forEach(key => {
    if (menuData[key]) {
      todosSabores = [...todosSabores, ...menuData[key].map(p => ({ ...p, categoria: key }))];
    }
  });

  const saboresDisponibles = todosSabores.filter(s =>
    s.nombre !== sabor1.nombre && s.opciones[tamano] !== undefined
  );

  mezclaState = { saboresDisponibles, sabor1, tamano, precio1 };

  sabor2Titulo.textContent    = `Mitad ${sabor1.nombre}`;
  sabor2Subtitulo.innerHTML = `<span class="pw-sabor2-tamano">${tamano}</span> · Elige el 2° sabor`;
  sabor2Buscar.value          = '';
  renderSabores2('');

  abrirSheet(sabor2Sheet);
  setTimeout(() => sabor2Buscar.focus(), 150);
}

function renderSabores2(filtro) {
  if (!mezclaState) return;
  const { saboresDisponibles, sabor1, tamano, precio1 } = mezclaState;

  const filtrados = filtro
    ? saboresDisponibles.filter(s => s.nombre.toLowerCase().includes(filtro.toLowerCase()))
    : saboresDisponibles;

  if (!filtrados.length) {
    sabor2Grid.innerHTML = '<p class="pw-sabor2-vacio">No se encontraron sabores.</p>';
    return;
  }

  sabor2Grid.innerHTML = filtrados.map(s => {
    const precio2     = s.opciones[tamano];
    const precioFinal = Math.max(precio1, precio2);
    return `<button class="pw-sabor2-btn"
                    data-nombre="${s.nombre}"
                    data-precio2="${precio2}"
                    data-estofada="${!!s.esEstofada}">
               <span class="pw-sabor2-nombre">${s.nombre}</span>
               ${s.descripcion ? `<span class="pw-sabor2-desc">${s.descripcion}</span>` : ''}
             </button>`;
  }).join('');

  sabor2Grid.querySelectorAll('.pw-sabor2-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const precio2     = Number(btn.dataset.precio2);
      const esEstofada2 = btn.dataset.estofada === 'true';
      mezclaState.sabor2      = { nombre: btn.dataset.nombre, esEstofada: esEstofada2 };
      mezclaState.precioFinal = Math.max(mezclaState.precio1, precio2);

      cerrarSheet(sabor2Sheet);
      actualizarResumenMezcla();
      actualizarBtnAgregar();
    });
  });
}

// ── RESUMEN DE SELECCIÓN ──────────────────────────────────────
function actualizarResumenTamano() {
  const optsEl   = document.getElementById('tamano-opts');
  const seleccEl = document.getElementById('tamano-selecc');
  const valEl    = document.getElementById('tamano-selecc-val');
  if (!optsEl || !seleccEl) return;
  if (opcionActiva) {
    if (valEl) valEl.textContent = `${opcionActiva.nombre} · ${formatPrecio(opcionActiva.precio)}`;
    optsEl.style.display   = 'none';
    seleccEl.style.display = '';
  } else {
    optsEl.style.display   = '';
    seleccEl.style.display = 'none';
  }
}

function actualizarResumenBorde() {
  const optsEl   = document.getElementById('bordes-opts');
  const seleccEl = document.getElementById('borde-selecc');
  const valEl    = document.getElementById('borde-selecc-val');
  if (!optsEl || !seleccEl) return;
  if (bordeSeleccionado) {
    if (valEl) {
      valEl.innerHTML = `<span class="pw-adicion-selecc-item">
        <span class="pw-adicion-selecc-nombre">${bordeSeleccionado.nombre.replace('Borde ', '')} <span class="pw-adicion-selecc-precio">+${formatPrecio(bordeSeleccionado.precio)}</span></span>
        <button class="pw-adicion-selecc-remove" aria-label="Quitar borde">−</button>
      </span>`;
      valEl.querySelector('.pw-adicion-selecc-remove').addEventListener('click', () => {
        bordeSeleccionado = null;
        sheetBordesEl.querySelectorAll('.pw-adicion-btn').forEach(b => b.classList.remove('active'));
        actualizarResumenBorde();
        actualizarBtnAgregar();
      });
    }
    optsEl.style.display   = 'none';
    seleccEl.style.display = '';
  } else {
    optsEl.style.display   = '';
    seleccEl.style.display = 'none';
  }
}

function actualizarResumenAdiciones() {
  const seleccEl = document.getElementById('adiciones-selecc');
  const valEl    = document.getElementById('adiciones-selecc-val');
  if (!seleccEl) return;
  if (adicionesSeleccionadas.length > 0) {
    if (valEl) {
      valEl.innerHTML = adicionesSeleccionadas.map((a, i) =>
        `<span class="pw-adicion-selecc-item">
          <span class="pw-adicion-selecc-nombre">${a.nombre.replace('Adición ', '')} <span class="pw-adicion-selecc-precio">+${formatPrecio(a.precio)}</span></span>
          <button class="pw-adicion-selecc-remove" data-i="${i}" aria-label="Quitar ${a.nombre}">−</button>
        </span>`
      ).join('');
      valEl.querySelectorAll('.pw-adicion-selecc-remove').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.i);
          const nombre = adicionesSeleccionadas[idx]?.nombre;
          adicionesSeleccionadas.splice(idx, 1);
          // Desmarcar el botón en la grilla
          sheetAdicionesEl.querySelectorAll('.pw-adicion-btn').forEach(b => {
            if (b.dataset.nombre === nombre) b.classList.remove('active');
          });
          actualizarResumenAdiciones();
          actualizarBtnAgregar();
        });
      });
    }
    seleccEl.style.display = '';
  } else {
    seleccEl.style.display = 'none';
  }
}

// ── MODAL CONFIRMACIÓN ADICIÓN EXTRA ──────────────────────────
function confirmarAdicionExtra(nombre, precio, btn) {
  const modal  = document.getElementById('modal-adicion-extra');
  const msgEl  = document.getElementById('modal-adicion-msg');
  if (!modal) return;

  const nombreLimpio = nombre.replace('Adición ', '');
  const total = adicionesSeleccionadas.length;
  if (msgEl) msgEl.textContent = `Ya tienes ${total} ingrediente${total > 1 ? 's' : ''} adicionado${total > 1 ? 's' : ''}. ¿Deseas agregar "${nombreLimpio}" como ingrediente extra?`;
  modal.style.display = '';

  const cerrar = () => {
    modal.style.display = 'none';
    document.getElementById('btn-adicion-extra-confirm').removeEventListener('click', onConfirm);
    document.getElementById('btn-adicion-extra-cancel').removeEventListener('click', onCancel);
    modal.removeEventListener('click', onOverlay);
  };
  const onConfirm = () => {
    adicionesSeleccionadas.push({ nombre, precio });
    btn.classList.add('active');
    actualizarResumenAdiciones();
    actualizarBtnAgregar();
    cerrarColapsable('sheet-adiciones-body', 'btn-adiciones-toggle');
    cerrar();
  };
  const onCancel  = () => cerrar();
  const onOverlay = (e) => { if (e.target === modal) cerrar(); };

  document.getElementById('btn-adicion-extra-confirm').addEventListener('click', onConfirm);
  document.getElementById('btn-adicion-extra-cancel').addEventListener('click', onCancel);
  modal.addEventListener('click', onOverlay);
}

// ── ADICIONES Y BORDES ────────────────────────────────────────
function cerrarColapsable(bodyId, btnId) {
  document.getElementById(bodyId)?.classList.remove('open');
  document.getElementById(btnId)?.setAttribute('aria-expanded', 'false');
}

function renderAdicionesSection() {
  if (!productoActivo || !opcionActiva) return;

  const cat        = productoActivo.categoria;
  const esPizza    = CATS_PIZZAS.includes(cat);
  const tamanoRaw  = esPizza ? opcionActiva.nombre : CATEGORIAS_ADICIONABLES[cat];
  const esAdicionable = esPizza || tamanoRaw !== undefined;

  if (!esAdicionable) {
    sheetAdicionesWrap.style.display = 'none';
    return;
  }

  // Calzone Grande: adiciones cuestan el doble que Pequeño
  const multiplicadorAdicion = (cat === 'Calzones' && opcionActiva.nombre === 'Grande') ? 2 : 1;

  sheetAdicionesWrap.style.display = '';

  const adicionesData        = menuData['Adiciones'] || [];
  const adicionesDisponibles = adicionesData
    .map(a => {
      const precio = a.opciones[tamanoRaw];
      return typeof precio === 'number' ? { nombre: a.nombre, precio: precio * multiplicadorAdicion } : null;
    })
    .filter(Boolean);

  sheetAdicionesEl.innerHTML = adicionesDisponibles.map(a => {
    const activa = adicionesSeleccionadas.some(s => s.nombre === a.nombre);
    return `<button class="pw-adicion-btn${activa ? ' active' : ''}"
                    data-nombre="${a.nombre}" data-precio="${a.precio}">
               <span class="pw-adicion-nombre">${a.nombre.replace('Adición ', '')}</span>
               <span class="pw-adicion-precio">+${formatPrecio(a.precio)}</span>
             </button>`;
  }).join('');

  sheetAdicionesEl.querySelectorAll('.pw-adicion-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const nombre = btn.dataset.nombre;
      const precio = Number(btn.dataset.precio);
      const idx = adicionesSeleccionadas.findIndex(s => s.nombre === nombre);
      if (idx >= 0) {
        adicionesSeleccionadas.splice(idx, 1);
        btn.classList.remove('active');
        actualizarResumenAdiciones();
        actualizarBtnAgregar();
      } else if (adicionesSeleccionadas.length >= 2) {
        confirmarAdicionExtra(nombre, precio, btn);
      } else {
        adicionesSeleccionadas.push({ nombre, precio });
        btn.classList.add('active');
        actualizarResumenAdiciones();
        actualizarBtnAgregar();
        cerrarColapsable('sheet-adiciones-body', 'btn-adiciones-toggle');
      }
    });
  });

  // Bordes: solo pizzas no estofadas en tamaños válidos
  const esBordeable = esPizza && !productoActivo.esEstofada && TAMANOS_CON_BORDE.has(opcionActiva.nombre);

  if (esBordeable) {
    sheetBordesWrap.style.display = '';
    const bordePrecio = preciosBordes[opcionActiva.nombre];
    const bordesData  = menuData['Bordes'] || [];

    sheetBordesEl.innerHTML = bordesData.map(b => {
      const activo = bordeSeleccionado?.nombre === b.nombre;
      return `<button class="pw-adicion-btn${activo ? ' active' : ''}"
                      data-nombre="${b.nombre}" data-precio="${bordePrecio}">
                 <span class="pw-adicion-nombre">${b.nombre.replace('Borde ', '')}</span>
                 <span class="pw-adicion-precio">+${formatPrecio(bordePrecio)}</span>
               </button>`;
    }).join('');

    sheetBordesEl.querySelectorAll('.pw-adicion-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nombre = btn.dataset.nombre;
        const precio = Number(btn.dataset.precio);
        if (bordeSeleccionado?.nombre === nombre) {
          bordeSeleccionado = null;
          btn.classList.remove('active');
        } else {
          bordeSeleccionado = { nombre, precio };
          sheetBordesEl.querySelectorAll('.pw-adicion-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          cerrarColapsable('sheet-bordes-body', 'btn-bordes-toggle');
        }
        actualizarResumenBorde();
        actualizarBtnAgregar();
      });
    });
  } else {
    sheetBordesWrap.style.display = 'none';
    bordeSeleccionado = null;
  }

}

function actualizarResumenMezcla() {
  const mezclaEl  = document.getElementById('mezcla-selecc');
  const tamanoEl  = document.getElementById('tamano-selecc');
  const optsEl    = document.getElementById('tamano-opts');
  const valEl     = document.getElementById('mezcla-selecc-val');
  if (!mezclaEl) return;
  if (mezclaState?.sabor2) {
    if (valEl) valEl.textContent = `Mitad ${mezclaState.sabor1.nombre} + mitad ${mezclaState.sabor2.nombre} · ${formatPrecio(mezclaState.precioFinal)}`;
    mezclaEl.style.display = '';
    if (tamanoEl) tamanoEl.style.display = 'none';
    if (optsEl)   optsEl.style.display   = 'none';
    sheetMezclaWrap.style.display = 'none';
  } else {
    mezclaEl.style.display = 'none';
    actualizarResumenTamano();
    actualizarMezclaBtn();
  }
}

function actualizarBtnAgregar() {
  if (!opcionActiva) {
    btnAgregar.textContent = 'Selecciona una opción';
    return;
  }
  if (productoActivo?.sabores && !saborCalzone) {
    btnAgregar.textContent = 'Selecciona un sabor';
    return;
  }
  const precioBase     = mezclaState?.sabor2 ? mezclaState.precioFinal : opcionActiva.precio;
  const adicionesTotal = adicionesSeleccionadas.reduce((s, a) => s + a.precio, 0)
                       + (bordeSeleccionado ? bordeSeleccionado.precio : 0);
  const total = (precioBase + adicionesTotal) * cantActual;
  btnAgregar.textContent = `Agregar · ${formatPrecio(total)}`;
}

// ── SLOTS DE HORARIO ──────────────────────────────────────────
function generarSlots(sede) {
  const toMin = t => { const [h, m] = (t || '00:00').split(':').map(Number); return h * 60 + (m || 0); };
  const fmt   = total => {
    const h = Math.floor(total / 60), m = total % 60;
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`;
  };
  const start = toMin(sede.horario_apertura || '11:00') + 30;
  const end   = toMin(sede.horario_cierre   || '22:00');
  const slots = [];
  for (let min = start; min <= end; min += 30) slots.push(fmt(min));
  return slots;
}

// ── PICKER DE HORA AGENDADA ───────────────────────────────────
// onConfirmar(slot) — onCancelar() opcional (si no se pasa, cierra modal)
function mostrarPickerHora(sede, { onConfirmar, onCancelar, cancelLabel = 'Cancelar' } = {}) {
  const modal = document.getElementById('modal-sede-cerrada');
  const inner = modal.querySelector('.pw-modal');
  const slots = generarSlots(sede);

  inner.innerHTML = `
    <p class="pw-modal-titulo">¿A qué hora quieres recibirlo?</p>
    <p class="pw-modal-msg">Selecciona el horario en que te gustaría recibir tu pedido.</p>
    <div class="pw-slots-grid">
      ${slots.map(s => `<button class="pw-slot-btn" data-slot="${s}">${s}</button>`).join('')}
    </div>
    <div class="pw-modal-btns pw-modal-btns--col" style="margin-top:.85rem">
      <button class="pw-modal-btn-confirm" id="btn-slot-confirmar" disabled>Confirmar horario</button>
      <button class="pw-modal-btn-cancel"  id="btn-slot-cancelar">${cancelLabel}</button>
    </div>`;

  // Preseleccionar hora actual si existe
  const horaActual = localStorage.getItem('dp_hora_agendada');
  let slotElegido  = horaActual || null;
  if (horaActual) {
    const pre = inner.querySelector(`[data-slot="${horaActual}"]`);
    if (pre) { pre.classList.add('active'); inner.querySelector('#btn-slot-confirmar').disabled = false; }
  }

  inner.querySelectorAll('.pw-slot-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      inner.querySelectorAll('.pw-slot-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      slotElegido = btn.dataset.slot;
      inner.querySelector('#btn-slot-confirmar').disabled = false;
    });
  });

  inner.querySelector('#btn-slot-cancelar').onclick = () => {
    onCancelar ? onCancelar() : (modal.style.display = 'none');
  };
  inner.querySelector('#btn-slot-confirmar').onclick = () => {
    localStorage.setItem('dp_hora_agendada', slotElegido);
    modal.style.display = 'none';
    onConfirmar?.(slotElegido);
  };

  modal.style.display = 'flex';
}

// Listener: cambiar hora desde el chip del checkout
document.addEventListener('dp:cambiar-hora', ({ detail: { sede } }) => {
  mostrarPickerHora(sede, {
    onConfirmar: (slot) => {
      actualizarHoraCuando(slot);
    },
  });
});

// ── EDITAR ITEM DESDE CHECKOUT ────────────────────────────────
let _editIdx = null;

document.addEventListener('dp:editar-item', ({ detail: { idx, item } }) => {
  _editIdx = idx;
  const nombreBase = item.nombre.replace(/ \([^)]+\)$/, '').split(' y mitad ')[0].trim();
  const producto = Object.values(menuData).flat().find(p => p.nombre === nombreBase);
  if (!producto) { _editIdx = null; return; }
  cerrarSheet(checkoutSheet);
  setTimeout(() => abrirProductSheet(producto), SHEET_TRANSITION_MS);
});

// ── RENDER CARRITO ────────────────────────────────────────────
function renderCarrito() {
  const carrito = getCarrito();
  const conteo  = getConteo();
  const total   = getTotal();

  if (bottomCartBadge) {
    bottomCartBadge.textContent = conteo;
    bottomCartBadge.classList.toggle('visible', conteo > 0);
  }

  const list   = document.getElementById('cart-items-list');
  const footer = document.getElementById('cart-footer');

  if (!carrito.length) {
    list.innerHTML   = '<div class="pw-cart-empty">Tu carrito está vacío</div>';
    footer.innerHTML = '';
    return;
  }

  list.innerHTML = carrito.map((item, idx) => renderItemHTML(item, idx)).join('');

  const totalUnidades = carrito.reduce((s, i) => s + i.cantidad, 0);
  footer.innerHTML = `
    <div class="pw-cart-footer-meta">
      <div class="pw-cart-footer-left">
        <strong class="pw-cart-footer-label">Total</strong>
        <span class="pw-cart-footer-badge">${totalUnidades} ${totalUnidades === 1 ? 'producto' : 'productos'}</span>
      </div>
      <span class="pw-cart-footer-total">${formatPrecio(total)}</span>
    </div>
    <button class="pw-btn-primary" id="btn-checkout">Continuar con el pedido</button>`;

  list.querySelectorAll('.pw-cart-qty-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      actualizarCantidad(Number(btn.dataset.idx), Number(btn.dataset.delta));
      renderCarrito();
    });
  });

  list.querySelectorAll('.pw-cart-delete-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      quitarItem(Number(btn.dataset.idx));
      renderCarrito();
    });
  });

  document.getElementById('btn-checkout')?.addEventListener('click', () => {
    const sede = getSedeActual();
    if (!estaAbierta(sede)) {
      const nombre = displayNombre(sede);
      const modal  = document.getElementById('modal-sede-cerrada');
      const inner  = modal.querySelector('.pw-modal');

      const mostrarPaso1 = () => {
        inner.innerHTML = `
          <p class="pw-modal-titulo">Esta sede aún está cerrada</p>
          <p class="pw-modal-msg"><strong>${nombre}</strong> abre hoy a las <strong>${formatApertura(sede)}</strong>. Puedes dejar tu pedido programado para más tarde.</p>
          <p class="pw-modal-pregunta">¿Qué quieres hacer?</p>
          <div class="pw-modal-btns pw-modal-btns--col">
            <button class="pw-modal-btn-confirm" id="btn-sede-cerrada-confirmar">Programar mi pedido</button>
            <button class="pw-modal-btn-cancel"  id="btn-sede-cerrada-cancel">Seguir mirando</button>
          </div>`;
        inner.querySelector('#btn-sede-cerrada-cancel').onclick    = () => { modal.style.display = 'none'; };
        inner.querySelector('#btn-sede-cerrada-confirmar').onclick = mostrarPaso2;
      };

      const mostrarPaso2 = () => {
        const slots = generarSlots(sede);
        inner.innerHTML = `
          <p class="pw-modal-titulo">¿A qué hora quieres recibirlo?</p>
          <p class="pw-modal-msg">Selecciona el horario en que te gustaría recibir tu pedido.</p>
          <div class="pw-slots-grid">
            ${slots.map(s => `<button class="pw-slot-btn" data-slot="${s}">${s}</button>`).join('')}
          </div>
          <div class="pw-modal-btns pw-modal-btns--col" style="margin-top:.85rem">
            <button class="pw-modal-btn-confirm" id="btn-slot-confirmar" disabled>Confirmar horario</button>
            <button class="pw-modal-btn-cancel"  id="btn-slot-volver">Volver</button>
          </div>`;

        let slotElegido = null;
        inner.querySelectorAll('.pw-slot-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            inner.querySelectorAll('.pw-slot-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            slotElegido = btn.dataset.slot;
            inner.querySelector('#btn-slot-confirmar').disabled = false;
          });
        });
        inner.querySelector('#btn-slot-volver').onclick    = mostrarPaso1;
        inner.querySelector('#btn-slot-confirmar').onclick = () => {
          localStorage.setItem('dp_hora_agendada', slotElegido);
          modal.style.display = 'none';
          cerrarSheet(cartSheet);
          openCheckoutSheet(sede);
          abrirSheet(checkoutSheet);
        };
      };

      mostrarPaso1();
      modal.style.display = 'flex';
      return;
    }
    localStorage.removeItem('dp_hora_agendada');
    cerrarSheet(cartSheet);
    openCheckoutSheet(sede);
    abrirSheet(checkoutSheet);
  });
}

// ── SHEETS ────────────────────────────────────────────────────
function abrirSheet(sheet) {
  overlay.classList.add('open');
  sheet.classList.add('open');
  document.body.style.overflow = 'hidden';
}

function cerrarSheet(sheet) {
  sheet.classList.remove('open');
  if (!productSheet.classList.contains('open') &&
      !cartSheet.classList.contains('open') &&
      !sabor2Sheet.classList.contains('open') &&
      !promoSheet.classList.contains('open') &&
      !checkoutSheet.classList.contains('open') &&
      !sedeSheet.classList.contains('open')) {
    overlay.classList.remove('open');
    document.body.style.overflow = '';
  }
}

function cerrarTodo() {
  productSheet.classList.remove('open');
  cartSheet.classList.remove('open');
  sabor2Sheet.classList.remove('open');
  promoSheet.classList.remove('open');
  checkoutSheet.classList.remove('open');
  sedeSheet.classList.remove('open');
  overlay.classList.remove('open');
  document.body.style.overflow = '';
}

// ── SHEET CAMBIAR SEDE ────────────────────────────────────────
const SEDE_IMGS = {
  'acropolis':   '../Imagenes/sedes/acropolis.png',
  'cabecera':    '../Imagenes/sedes/cabecera.png',
  'cañaveral':   '../Imagenes/sedes/canaveral.png',
  'canaveral':   '../Imagenes/sedes/canaveral.png',
  'megamall':    '../Imagenes/sedes/megamall.png',
  'piedecuesta': '../Imagenes/sedes/piedecuesta.png',
  'unico':       '../Imagenes/sedes/unico.jpeg',
  'único':       '../Imagenes/sedes/unico.jpeg',
};

function haversineKm(lat1, lon1, lat2, lon2) {
  const R    = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a    = Math.sin(dLat / 2) ** 2 +
               Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
               Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(a));
}

async function abrirSedeSheet() {
  const listEl = document.getElementById('sede-sheet-list');
  listEl.innerHTML = '<div class="pw-loading"><div class="pw-spinner"></div><span>Cargando sedes...</span></div>';
  abrirSheet(sedeSheet);

  try {
    const sedes      = await cargarSedes();
    const sedeActual = getSedeActual();

    // Coordenadas del usuario desde localStorage (guardadas en index.html)
    const dpDir  = JSON.parse(localStorage.getItem('dp_direccion') || 'null');
    const userLat = dpDir?.lat ?? null;
    const userLng = dpDir?.lng ?? null;

    // Calcular distancia y ordenar: activas primero, luego por distancia
    const sedesOrdenadas = sedes
      .map(s => {
        const dist = (userLat && userLng && s.lat && s.lng)
          ? haversineKm(userLat, userLng, s.lat, s.lng)
          : null;
        return { ...s, _dist: dist };
      })
      .sort((a, b) => {
        const aActiva = estaAbierta(a);
        const bActiva = estaAbierta(b);
        if (aActiva !== bActiva) return Number(bActiva) - Number(aActiva);
        if (a._dist !== null && b._dist !== null) return a._dist - b._dist;
        return 0;
      });

    listEl.innerHTML = sedesOrdenadas.map(sede => {
      const abierta  = estaAbierta(sede);
      const nombre   = displayNombre(sede);
      const img      = SEDE_IMGS[(sede.name || '').toLowerCase().trim()] || '../Imagenes/sede-placeholder.jpeg';
      const esActual = sedeActual?.id === sede.id;
      const distLabel = sede._dist !== null
        ? (sede._dist < 1
            ? `Distancia ${Math.round(sede._dist * 1000)} m`
            : `Distancia ${sede._dist.toFixed(1)} km`)
        : '';

      return `
        <div class="pw-sede-card-h${abierta ? '' : ' pw-sede-card-h--cerrada'}"
             data-sede='${JSON.stringify(sede).replace(/'/g, '&#39;')}'>
          <div class="pw-sede-card-h-img"><img src="${img}" alt="${nombre}" loading="lazy"></div>
          <div class="pw-sede-card-h-info">
            <span class="pw-sede-status pw-sede-status--${abierta ? 'abierta' : 'cerrada'}">
              ${abierta ? 'Abierto' : 'Cerrado'}
            </span>
            <div class="pw-sede-nombre">${nombre}</div>
            ${distLabel ? `<div class="pw-sede-dist">${distLabel}</div>` : ''}
            <div class="pw-sede-tiempo">🕐 45 - 60 min</div>
          </div>
          <button class="pw-sede-btn pw-sede-btn--${abierta ? 'abierta' : 'cerrada'}" ${!abierta ? 'disabled' : ''}>
            ${esActual ? 'Sede actual' : (abierta ? 'Seleccionar →' : 'Cerrado')}
          </button>
        </div>`;
    }).join('');

    listEl.querySelectorAll('.pw-sede-card-h:not(.pw-sede-card-h--cerrada)').forEach(card => {
      card.addEventListener('click', () => {
        const sede = JSON.parse(card.dataset.sede);
        if (getSedeActual()?.id === sede.id) { cerrarSheet(sedeSheet); return; }
        const doSeleccionar = () => {
          setSedeActual(sede);
          vaciarCarrito();
          window.location.reload();
        };
        getConteo() > 0 ? mostrarModalSalir(doSeleccionar) : doSeleccionar();
      });
    });
  } catch {
    listEl.innerHTML = '<p style="padding:1rem;color:#e74c3c;text-align:center;">No pudimos cargar las sedes. Intenta de nuevo.</p>';
  }
}

// ── LISTENERS ─────────────────────────────────────────────────
function setupListeners() {
  document.getElementById('btn-cambiar-sede')?.addEventListener('click', abrirSedeSheet);
  document.getElementById('btn-cerrar-sede')?.addEventListener('click', () => cerrarSheet(sedeSheet));

  document.getElementById('btn-menos').addEventListener('click', () => {
    if (cantActual > 1) { cantActual--; cantNum.textContent = cantActual; actualizarBtnAgregar(); }
  });
  document.getElementById('btn-mas').addEventListener('click', () => {
    cantActual++; cantNum.textContent = cantActual; actualizarBtnAgregar();
  });

  // Cambiar mezcla seleccionada (reabrir sabor2)
  document.getElementById('btn-mezcla-cambiar')?.addEventListener('click', () => {
    if (mezclaState) {
      mezclaState.sabor2      = null;
      mezclaState.precioFinal = null;
    }
    actualizarResumenMezcla();
    abrirSegundoSabor();
  });

  // Cambiar sabor seleccionado (calzones)
  document.getElementById('btn-sabor-cambiar')?.addEventListener('click', () => {
    saborCalzone = null;
    document.getElementById('sabor-selecc').style.display = 'none';
    document.getElementById('sabor-opts').style.display   = '';
    actualizarEstadoPasos();
    actualizarBtnAgregar();
  });

  // Cambiar tamaño seleccionado
  document.getElementById('btn-tamano-cambiar')?.addEventListener('click', () => {
    const optsEl   = document.getElementById('tamano-opts');
    const seleccEl = document.getElementById('tamano-selecc');
    if (optsEl)   optsEl.style.display   = '';
    if (seleccEl) seleccEl.style.display = 'none';
    // Pasta mixta: resetea proteínas y re-renderiza botones limpios
    if (proteinasSeleccionadas.length > 0) {
      proteinasSeleccionadas = [];
      opcionActiva           = null;
      renderProteinasSelector();
      actualizarEstadoPasos();
      actualizarBtnAgregar();
    }
  });

  // Cambiar adiciones seleccionadas
  document.getElementById('btn-adiciones-cambiar')?.addEventListener('click', () => {
    adicionesSeleccionadas = [];
    sheetAdicionesEl.querySelectorAll('.pw-adicion-btn').forEach(b => b.classList.remove('active'));
    actualizarResumenAdiciones();
    actualizarBtnAgregar();
  });

  // Agregar al carrito
  btnAgregar.addEventListener('click', () => {
    if (!opcionActiva) return;
    if (mezclaState?.sabor2) {
      const { sabor1, tamano, sabor2, precioFinal } = mezclaState;
      const esEstofadaFinal = !!(sabor1.esEstofada || sabor2.esEstofada);
      const todasAdiciones  = [...adicionesSeleccionadas];
      if (bordeSeleccionado && !esEstofadaFinal) todasAdiciones.push(bordeSeleccionado);
      agregarItem({
        nombre:        `${sabor1.nombre} y mitad ${sabor2.nombre}`,
        categoria:     sabor1.categoria,
        opcion:        tamano,
        precio:        precioFinal,
        obs:           sheetObs.value.trim(),
        adiciones:     todasAdiciones,
        esAdicionable: true,
        esEstofada:    esEstofadaFinal,
      });
    } else {
      const todasAdiciones = [...adicionesSeleccionadas];
      if (bordeSeleccionado) todasAdiciones.push(bordeSeleccionado);
      agregarItem({
        nombre:       productoActivo.nombre,
        categoria:    productoActivo.categoria,
        opcion:       saborCalzone
                        ? (Object.keys(productoActivo.opciones).length > 1
                            ? `${opcionActiva.nombre} · ${saborCalzone}`
                            : saborCalzone)
                        : opcionActiva.nombre,
        precio:       opcionActiva.precio,
        obs:          sheetObs.value.trim(),
        adiciones:    todasAdiciones,
        esAdicionable: CATS_PIZZAS.includes(productoActivo.categoria) || !!CATEGORIAS_ADICIONABLES[productoActivo.categoria],
        esEstofada:   !!productoActivo.esEstofada,
      });
    }
    // Meta Pixel — AddToCart
    if (typeof fbq !== 'undefined') {
      const _precioBase     = mezclaState?.sabor2 ? mezclaState.precioFinal : opcionActiva.precio;
      const _adicionesTotal = adicionesSeleccionadas.reduce((s, a) => s + a.precio, 0)
                            + (bordeSeleccionado ? bordeSeleccionado.precio : 0);
      fbq('track', 'AddToCart', {
        content_name:     mezclaState?.sabor2
                            ? `${mezclaState.sabor1.nombre} y mitad ${mezclaState.sabor2.nombre}`
                            : productoActivo.nombre,
        content_category: productoActivo?.categoria ?? mezclaState?.sabor1?.categoria,
        value:            (_precioBase + _adicionesTotal) * cantActual,
        currency:         'COP',
      });
    }
    cerrarSheet(productSheet);
    if (_editIdx !== null) {
      quitarItem(_editIdx);
      _editIdx = null;
      renderCarrito();
      const sede = getSedeActual();
      openCheckoutSheet(sede);
      setTimeout(() => abrirSheet(checkoutSheet), SHEET_TRANSITION_MS);
    } else {
      renderCarrito();
    }
  });

  // ½+½ mezcla
  document.getElementById('btn-mezcla').addEventListener('click', abrirSegundoSabor);
  document.getElementById('btn-cerrar-sabor2').addEventListener('click', () => {
    cerrarSheet(sabor2Sheet);
    actualizarResumenMezcla();
  });
  sabor2Buscar.addEventListener('input', () => renderSabores2(sabor2Buscar.value));

  // Cerrar sheets
  document.getElementById('btn-adiciones-toggle')?.addEventListener('click', () => {
    const body    = document.getElementById('sheet-adiciones-body');
    const btn     = document.getElementById('btn-adiciones-toggle');
    const open    = body.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(open));
  });

  document.getElementById('btn-bordes-toggle')?.addEventListener('click', () => {
    const body = document.getElementById('sheet-bordes-body');
    const btn  = document.getElementById('btn-bordes-toggle');
    const open = body.classList.toggle('open');
    btn.setAttribute('aria-expanded', String(open));
  });

  document.getElementById('btn-cerrar-producto').addEventListener('click', () => cerrarSheet(productSheet));
  document.getElementById('btn-cerrar-carrito').addEventListener('click', () => cerrarSheet(cartSheet));
  document.getElementById('btn-cerrar-promo').addEventListener('click', () => cerrarSheet(promoSheet));
  document.getElementById('btn-checkout-back').addEventListener('click', () => {
    cerrarSheet(checkoutSheet);
    abrirSheet(cartSheet);
  });

  initCheckoutSheet({
    onCarritoChange: () => {
      renderCarrito();
      if (!getCarrito().length) cerrarSheet(checkoutSheet);
    },
  });

  // Abrir/cerrar carrito
  document.getElementById('bottom-nav-cart-btn')?.addEventListener('click', () => {
    if (checkoutSheet.classList.contains('open')) {
      cerrarSheet(checkoutSheet);
      abrirSheet(cartSheet);
    } else {
      cartSheet.classList.contains('open') ? cerrarSheet(cartSheet) : abrirSheet(cartSheet);
    }
  });

  // Overlay cierra todo
  overlay.addEventListener('click', cerrarTodo);

}

// ── NAVEGACIÓN CARDS HOME ─────────────────────────────────────
const CAT_CARD_TO_GRUPO = {
  pizzas:     'Pizzas',
  sandwiches: 'Sandwiches',
  lasanas:    'Lasañas',
  promos:     'Pizzas',   // No hay grupo Promos — va al inicio del menú
};

document.querySelectorAll('.pw-cat-item[data-cat]').forEach(btn => {
  btn.addEventListener('click', () => {
    const grupo = CAT_CARD_TO_GRUPO[btn.dataset.cat] ?? null;
    if (grupo) _pendingCatScroll = grupo;
    switchView('menu');
  });
});

// ── ARRANCAR ──────────────────────────────────────────────────
init();

// Revelar overlay: espera mínimo 1.5s (slogan) + que las primeras imágenes carguen (máx 3s)
(async function revealPage() {
  const t = document.getElementById('pw-page-transition');
  if (!t) return;

  await new Promise(r => requestAnimationFrame(r));

  const minWait = new Promise(r => setTimeout(r, 1500));
  const imgs = [...menuBody.querySelectorAll('.pw-product-img img')].slice(0, 8);
  const imgWait = Promise.all(imgs.map(img => new Promise(r => {
    if (img.complete) return r();
    img.addEventListener('load',  r, { once: true });
    img.addEventListener('error', r, { once: true });
  })));

  await Promise.race([
    Promise.all([minWait, imgWait]),
    new Promise(r => setTimeout(r, 3000)),
  ]);

  console.log('revealPage: removiendo overlay');
  t.classList.add('pw-page-transition--reveal');
  // Fallback: si animationend no dispara (tab en fondo, reduced-motion, etc.) eliminar igual
  const forceRemove = setTimeout(() => t.isConnected && t.remove(), 600);
  t.addEventListener('animationend', function onReveal(e) {
    if (e.target !== t) return;
    clearTimeout(forceRemove);
    t.removeEventListener('animationend', onReveal);
    t.remove();
  });
})().then(() => {
  // Si se llegó desde otra página con ?open=X (ej: index.html → menu.html?open=cuenta)
  const openParam = new URLSearchParams(location.search).get('open');
  if (openParam && ALL_VIEWS.includes(openParam) && openParam !== currentView) {
    switchView(openParam);
  }
});
