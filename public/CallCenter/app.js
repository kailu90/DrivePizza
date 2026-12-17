//********FUNCION DE RENDERIZADO DE TODOS LOS PRODUCTOS DISPONIBLE*******/
let carrito = [];
window._carritoLen = () => carrito.length;
let _modoReserva = false;
let _modoTaller  = false;
let _toppingsCC = new Set();

const ACOMP_POR_CIUDAD = {
    bucaramanga: ['Salsa Tártara', 'Orégano', 'Sal de Ajo', 'Pimienta en Hojuelas'],
    cartago:     ['Salsa Rosada', 'Miel'],
};
function _renderAcomps(ciudad) {
    const pills = ACOMP_POR_CIUDAD[ciudad] || ACOMP_POR_CIUDAD.bucaramanga;
    const container = document.getElementById('acomp-pills');
    container.innerHTML = pills.map(t =>
        `<button type="button" class="acomp-pill${_toppingsCC.has(t) ? ' active' : ''}" data-topping="${t}">${t}</button>`
    ).join('');
    container.querySelectorAll('.acomp-pill').forEach(pill => {
        pill.addEventListener('click', () => {
            const t = pill.dataset.topping;
            if (_toppingsCC.has(t)) { _toppingsCC.delete(t); pill.classList.remove('active'); }
            else                    { _toppingsCC.add(t);    pill.classList.add('active'); }
        });
    });
}

// ── Filtro de menuData por ciudad ─────────────────────────────────────────────
// Se ejecuta una sola vez al cargar app.js, antes de cualquier función.
// Solo elimina CATEGORÍAS completas (Otros en BGA). El filtro de productos
// individuales se aplica dinámicamente en renderProducts() para evitar que un
// timing race con cc_ciudad (que se setea de forma async en la auth) borre
// permanentemente productos de ciudades específicas (ej: hamburguesas Cartago).
(function _filtrarMenuPorCiudad() {
    const ciudad      = (localStorage.getItem('cc_ciudad') || 'bucaramanga').toLowerCase();
    const excluirCats = new Set(MENU_EXCLUIR?.[ciudad]?.categorias || []);
    for (const cat of Object.keys(menuData)) {
        if (excluirCats.has(cat)) delete menuData[cat];
    }
})();

// ── Activar / desactivar todas las promociones ────────────────────────────
// Promos activas hasta el 30 nov — se desactivan automáticamente desde el 1 dic.
// Para reactivar: reemplazar por `true` o ajustar la fecha.
const PROMOS_ACTIVAS = new Date() < new Date('2026-12-01');

// Sedes donde aplican las promos especiales (65K, Pepperoni, Lasaña)
const SEDES_PROMO_ESPECIAL  = new Set(['acropolis', 'megamall', 'unico']);
// Sedes donde aplica la promo 2×1 Cartago
const SEDES_PROMO_2X1_CTG   = new Set(['nuestro']);
// Sedes donde aplica la promo Duelo de Sabores 19.9K
const SEDES_PROMO_PIZZETA_CARB = new Set(['unico']);
// Sedes donde aplican pizzetas (en vez de porción triangular)
const SEDES_PIZZETA      = new Set(['megamall', 'acropolis', 'piedecuesta', 'unico']);
const SEDES_PORCION_PIZZA = new Set(['cañaveral', 'cabecera', 'prado', 'nuestro']);

function _aplicarFiltroSedes() {
    let sedeActiva = document.querySelector('.sede-toggle .sede-btn.active');
    if (sedeActiva && !SEDES_PROMO_ESPECIAL.has(sedeActiva.dataset.sede)) {
        sedeActiva.classList.remove('active');
    }
    document.querySelectorAll('.sede-toggle .sede-btn').forEach(btn => {
        if (!SEDES_PROMO_ESPECIAL.has(btn.dataset.sede)) btn.disabled = true;
    });
    if (!document.getElementById('sede-restriccion-aviso')) {
        const toggle = document.querySelector('.sede-toggle');
        if (toggle) {
            const aviso = document.createElement('p');
            aviso.id = 'sede-restriccion-aviso';
            aviso.className = 'sede-restriccion-aviso';
            aviso.textContent = '⚠️ Esta promo aplica solo en Acrópolis, Megamall y Único.';
            toggle.insertAdjacentElement('afterend', aviso);
        }
    }
}

// Resuelve opciones efectivas: opcionesSede (por sede) > opcionesCiudad > opciones base
function _resolverOpciones(p, base, ciudad, sede) {
    if (sede && p.opcionesSede?.[sede]) return p.opcionesSede[sede];
    return p.opcionesCiudad?.[ciudad] ?? base;
}

function _limpiarFiltroSedes() {
    const tienePromoRestringida = carrito.some(i => i.esPromo65k) || carrito.some(i => i.esPromoPizzetaCarb) || carrito.some(i => i.esPromoLasEsp && i.promoVariante !== 'ctg') || carrito.some(i => i.esPromoPepperoni);
    if (tienePromoRestringida) return;
    document.querySelectorAll('.sede-toggle .sede-btn').forEach(btn => {
        btn.disabled = false;
    });
    document.getElementById('sede-restriccion-aviso')?.remove();
}

function _aplicarFiltroPizzeta() {
    const ciudad = localStorage.getItem('cc_ciudad') || 'bucaramanga';
    if (ciudad !== 'bucaramanga') {
        document.getElementById('sede-restriccion-pizzeta-aviso')?.remove();
        return;
    }
    const tienePizzeta = carrito.some(i => i.esPizzeta);
    // Porción de estofadas aplica en todas las sedes — solo filtrar porciones de clásicas/típicas/especiales
    const tienePorcion = carrito.some(i => i.esPizza && !i.esPizzeta && !i.esEstofada && i.tamanoRaw === 'Porción');
    const hayOtraRestricion = carrito.some(i => i.esPromo65k) || carrito.some(i => i.esPromo2x1Ctg);
    let avisoEl = document.getElementById('sede-restriccion-pizzeta-aviso');

    if (!tienePizzeta && !tienePorcion) {
        avisoEl?.remove();
        if (!hayOtraRestricion) {
            [...SEDES_PIZZETA, ...SEDES_PORCION_PIZZA].forEach(s => {
                const btn = document.querySelector(`.sede-toggle .sede-btn[data-sede="${s}"]`);
                if (btn && !carrito.some(i => i.noSedes?.includes(s))) btn.disabled = false;
            });
        }
        return;
    }

    const toggle = document.querySelector('.sede-toggle');
    if (!avisoEl && toggle) {
        avisoEl = document.createElement('p');
        avisoEl.id = 'sede-restriccion-pizzeta-aviso';
        avisoEl.className = 'sede-restriccion-aviso';
        toggle.insertAdjacentElement('afterend', avisoEl);
    }

    if (tienePizzeta && tienePorcion) {
        if (avisoEl) avisoEl.textContent = '⚠️ Hay porción y pizzeta en el pedido: verifica la sede.';
        return;
    }

    const sedesBloquear = tienePizzeta ? SEDES_PORCION_PIZZA : SEDES_PIZZETA;
    const sedesPermitir  = tienePizzeta ? SEDES_PIZZETA : SEDES_PORCION_PIZZA;
    const texto = tienePizzeta
        ? '🍕 Pizzeta: solo Megamall, Acrópolis, Piedecuesta y Único.'
        : '🍕 Porción triangular: solo Cañaveral, Cabecera, Prado y Nuestro.';

    sedesBloquear.forEach(s => {
        const btn = document.querySelector(`.sede-toggle .sede-btn[data-sede="${s}"]`);
        if (!btn) return;
        if (btn.classList.contains('active')) btn.classList.remove('active');
        btn.disabled = true;
    });
    if (!hayOtraRestricion) {
        sedesPermitir.forEach(s => {
            const btn = document.querySelector(`.sede-toggle .sede-btn[data-sede="${s}"]`);
            if (btn && !carrito.some(i => i.noSedes?.includes(s))) btn.disabled = false;
        });
    }
    if (avisoEl) avisoEl.textContent = texto;
}

function _aplicarFiltro2x1Ctg() {
    // Bloquear domicilio: forzar Recoger
    const btnDomicilio = document.querySelector('.entrega-btn[data-tipo="domicilio"]');
    const btnRecoger   = document.querySelector('.entrega-btn[data-tipo="recoger"]');
    if (btnDomicilio) btnDomicilio.disabled = true;
    if (btnDomicilio?.classList.contains('active')) btnRecoger?.click();
    // Aviso
    if (!document.getElementById('sede-restriccion-2x1-aviso')) {
        const toggle = document.querySelector('.sede-toggle');
        if (toggle) {
            const aviso = document.createElement('p');
            aviso.id = 'sede-restriccion-2x1-aviso';
            aviso.className = 'sede-restriccion-aviso';
            aviso.textContent = '⚠️ Promo 2×1 aplica solo en CC Nuestro · Solo para recoger.';
            toggle.insertAdjacentElement('afterend', aviso);
        }
    }
}

function _limpiarFiltro2x1Ctg() {
    if (carrito.some(i => i.esPromo2x1Ctg) || carrito.some(i => i.esPromoLasEsp && i.promoVariante === 'ctg')) return;
    const btnDomicilio = document.querySelector('.entrega-btn[data-tipo="domicilio"]');
    if (btnDomicilio) btnDomicilio.disabled = false;
    document.getElementById('sede-restriccion-2x1-aviso')?.remove();
    _limpiarFiltroSedes();
}

function _aplicarFiltroPizzetaCarbUnico() {
    const sedeActiva = document.querySelector('.sede-toggle .sede-btn.active');
    if (sedeActiva && !SEDES_PROMO_PIZZETA_CARB.has(sedeActiva.dataset.sede)) {
        sedeActiva.classList.remove('active');
    }
    document.querySelectorAll('.sede-toggle .sede-btn').forEach(btn => {
        if (!SEDES_PROMO_PIZZETA_CARB.has(btn.dataset.sede)) btn.disabled = true;
    });
    if (!document.getElementById('sede-restriccion-pizzeta-carb-aviso')) {
        const toggle = document.querySelector('.sede-toggle');
        if (toggle) {
            const aviso = document.createElement('p');
            aviso.id = 'sede-restriccion-pizzeta-carb-aviso';
            aviso.className = 'sede-restriccion-aviso';
            aviso.textContent = '⚠️ Promo Duelo de Sabores 19.9K aplica solo en sede Único.';
            toggle.insertAdjacentElement('afterend', aviso);
        }
    }
}

function _limpiarFiltroPizzetaCarbUnico() {
    if (carrito.some(i => i.esPromoPizzetaCarb)) return;
    document.getElementById('sede-restriccion-pizzeta-carb-aviso')?.remove();
    _limpiarFiltroSedes();
}

// ── SALA (Jitsi Meet) ─────────────────────────────────────────────────────
const SALA_ROOM = 'DrivePizzaCallCenter';
let salaWindow = null;
let salaCheckInterval = null;

function buildSalaUrl() {
    const nombre = encodeURIComponent(window.asesorActual || 'Asesor');
    return `https://meet.jit.si/${SALA_ROOM}` +
        `#userInfo.displayName="${nombre}"` +
        `&config.prejoinPageEnabled=false` +
        `&config.startWithVideoMuted=true` +
        `&config.startWithAudioMuted=false` +
        `&config.requireDisplayName=false`;
}

function toggleSala() {
    const btnSala = document.getElementById('btn-sala');

    // Si ya está abierta, traerla al frente
    if (salaWindow && !salaWindow.closed) {
        salaWindow.focus();
        return;
    }

    // Abrir popup posicionado a la derecha de la pantalla
    const w = 430, h = 680;
    const left = window.screen.width - w - 20;
    const top  = Math.round((window.screen.height - h) / 2);

    salaWindow = window.open(
        buildSalaUrl(),
        'SalaCallCenter',
        `width=${w},height=${h},left=${left},top=${top},resizable=yes`
    );

    if (salaWindow) {
        btnSala?.classList.add('sala-activa');
        // Detecta si el agente cierra la ventana manualmente
        salaCheckInterval = setInterval(() => {
            if (salaWindow?.closed) {
                salaWindow = null;
                clearInterval(salaCheckInterval);
                btnSala?.classList.remove('sala-activa');
            }
        }, 1000);
    }
}
// ─────────────────────────────────────────────────────────────────────────

//********Variable para poder utilizar los sabores de las pizzas en los calzones*/
let modoCalzoneActivo = false;

// Tamaños que permiten mezcla ½+½ (Porción y Pizzeta quedan excluidos)
const TAMANOS_MIXABLES = new Set(["Pequeña", "Mediana", "Grande", "Jumbo"]);

// Categorías que pueden llevar adiciones → valor es el tamanoRaw para buscar en preciosAdiciones
const CATEGORIAS_ADICIONABLES = {
    "Pastas":        "Plato",
    "Lasañas":       "Plato",
    "Ensaladas":     "Plato",
    "Sandwiches":    "Unidad",
    "Hamburguesas":  "Hamburguesa",
    "Maicitos":      "Unidad",
};

// Estado temporal para la selección de segundo sabor
let _mezclaState = null;

// Inicializar interfaz y llama funciones necesarias.
function init() {
    // El carrito siempre empieza vacío al cargar — limpiar residuos de sesión anterior
    localStorage.removeItem('dp_promo65k_obs');
    localStorage.removeItem('dp_promo3x2_obs');
    localStorage.removeItem('dp_promoLasEsp_obs');
    localStorage.removeItem('dp_promoLasEspCtg_obs');
    localStorage.removeItem('dp_promo2x1Ctg_obs');
    localStorage.removeItem('dp_promoPepperoni_obs');
    localStorage.removeItem('dp_promoKit_obs');
    localStorage.removeItem('dp_promoPizzetaCarb_obs');

    renderCategories();
    crearBuscador();
    seleccionarCategoria("Pizzas");

    // Re-renderizar menú cuando cambia la ciudad
    document.addEventListener('ciudad:change', () => {
        renderCategories();
        const activaCat = document.querySelector('.cat-btn.active');
        const cat = activaCat ? activaCat.textContent.trim() : 'Pizzas';
        seleccionarCategoria(cat);
    });
}

// Inyeccción de barra buscadora por nombre de productos
function crearBuscador() {
    const wrapper = document.getElementById('search-wrapper');
    const buscadorHTML = `
        <div class="search-container no-print">
            <input type="text" id="productSearch"
                   placeholder="🔍 Buscar producto (ej: Hawaiana, Pollo, Carne...)"
                   oninput="ejecutarFiltro()"
                   style="width: 100%; padding: 12px; border: 2px solid #ddd; border-radius: 8px; font-size: 16px;">
            <div class="ciudad-alerta" id="ciudad-badge">
                <div class="ciudad-alerta__top">
                    <div class="ciudad-alerta__icono">
                        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5S10.62 6.5 12 6.5s2.5 1.12 2.5 2.5S13.38 11.5 12 11.5z"/>
                        </svg>
                    </div>
                    <span class="ciudad-alerta__label">Ciudad actual:</span>
                    <span class="ciudad-alerta__ciudad" id="ciudad-badge-texto">BUCARAMANGA</span>
                    <span class="ciudad-alerta__sedes" id="ciudad-badge-sedes">· 6 SEDES</span>
                </div>
                <div class="ciudad-alerta__aviso">
                    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                    </svg>
                    Verifica la ciudad antes de tomar el pedido
                </div>
            </div>
        </div>
    `;
    wrapper.innerHTML = buscadorHTML;
    _actualizarCiudadBadge(window.ciudadActual || 'bucaramanga');
}

const CIUDAD_CONFIG = {
    bucaramanga: { label: 'BUCARAMANGA', sedes: 6 },
    cartago:     { label: 'CARTAGO',     sedes: 2 },
};

function _actualizarCiudadBadge(ciudad) {
    const cfg = CIUDAD_CONFIG[ciudad] || CIUDAD_CONFIG.bucaramanga;
    const elCiudad = document.getElementById('ciudad-badge-texto');
    const elSedes  = document.getElementById('ciudad-badge-sedes');
    const elBadge  = document.getElementById('ciudad-badge');
    if (elCiudad) elCiudad.textContent = cfg.label;
    if (elSedes)  elSedes.textContent  = `· ${cfg.sedes} SEDES`;
    if (elBadge)  elBadge.dataset.ciudad = ciudad;
}

//Función para mostrar el sidebar lado izquierdo.
function renderCategories() {
    const nav = document.getElementById('categoryNav');
    const _ciudad = (localStorage.getItem('cc_ciudad') || 'bucaramanga').toLowerCase();
    const _excluirCat = new Set(MENU_EXCLUIR?.[_ciudad]?.categorias || []);
    const categoriasVisibles = [
        "Promociones",
        "Pizzas",
        "Bebidas",
        "Calzones Clásicos",
        "Calzones Especiales",
        "Lasañas",
        "Pastas",
        "Maicitos",
        "Hamburguesas",
        "Stromboli Clásico",
        "Stromboli Especial",
        "Sandwiches",
        "Ensaladas",
        "Entradas/Adición",
        "Otros",
    ].filter(c => !_excluirCat.has(c));

    nav.innerHTML = categoriasVisibles.map(c =>
        `<button class="cat-btn" onclick="seleccionarCategoria('${c}')">${c}</button>`
    ).join('');
    if (_ciudad !== 'cartago') {
        nav.innerHTML += `<button class="cat-btn cat-btn--reserva" onclick="abrirModalReserva()">📅 Reservas</button>`;
        nav.innerHTML += `<button class="cat-btn cat-btn--reserva" onclick="abrirModalTaller()">🍕 Reserva Pizzeritos</button>`;
    }
}

// Selección categoria para mostrar variedad según categoria.
function seleccionarCategoria(categoria) {
    modoCalzoneActivo = (categoria === "Calzones");

    // Marcar botón activo
    document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.cat-btn').forEach(b => {
        if (b.textContent.trim() === categoria) b.classList.add('active');
    });

    // Limpiar el texto de búsqueda al cambiar de categoría
    const input = document.getElementById('productSearch');
    if (input) input.value = "";
    
    renderProducts(categoria);
}

 // Muestra sabor según categoria para mostrar variedad según categoria.
function renderProducts(categoria) {
    const grid = document.getElementById('productGrid');
    let productos = [];

    if (categoria === "Promociones") {
        if (!PROMOS_ACTIVAS) {
            grid.innerHTML = `<div class="no-results" style="grid-column:1/-1;text-align:center;padding:3rem 1rem;color:#9ca3af;">
                <p style="font-size:1.5rem;font-weight:600;margin-bottom:0.5rem;">Sin promociones activas</p>
                <p style="font-size:1.3rem;">No hay promos disponibles en este momento.</p>
            </div>`;
            return;
        }
        // ── CARTAGO ─────────────────────────────────────────────────────────
        const _ciudadPromo = (window.ciudadActual || localStorage.getItem('cc_ciudad') || '').toLowerCase();
        if (_ciudadPromo === 'cartago') {
            const _hCtg  = new Date();
            const diaCtg = _hCtg.getDay();   // 0=Dom 1=Lun 2=Mar 3=Mié 4=Jue 5=Vie 6=Sáb
            const esMarJue    = diaCtg === 2 || diaCtg === 4;
            const esLunMieVie = diaCtg === 1 || diaCtg === 3 || diaCtg === 5;
            const sedeActiva  = document.querySelector('.sede-toggle .sede-btn.active')?.dataset.sede || '';
            const esSedeValida = SEDES_PROMO_2X1_CTG.has(sedeActiva);
            const esActivo2x1  = (!sedeActiva || esSedeValida) && esMarJue;
            const esActivoLas  = (!sedeActiva || esSedeValida) && esLunMieVie;
            const msgSede = '⚠️ Solo sede CC Nuestro';
            grid.innerHTML = `
                <div class="card card-promo ${esActivo2x1 ? '' : 'card-promo--inactiva'}" onclick="${esActivo2x1 ? 'abrirPromo2x1Ctg()' : ''}">
                    <div class="promo-badge">MAR · JUE</div>
                    <h4>2 × 1</h4>
                    <p class="product-desc">Compra una pizza y lleva una Clásica del mismo tamaño gratis.</p>
                    <p class="promo-elegibles">${esActivo2x1 ? 'Solo para recoger · CC Nuestro' : !esSedeValida && sedeActiva ? msgSede : 'Disponible martes y jueves'}</p>
                </div>
                <div class="card card-promo ${esActivoLas ? '' : 'card-promo--inactiva'}" onclick="${esActivoLas ? 'abrirPromoLasEspCtg()' : ''}">
                    <div class="promo-badge">LUN · MIÉ · VIE</div>
                    <h4>42.9K</h4>
                    <p class="product-desc">2 Lasañas o 2 Espaguettis<br>+ 2 Gaseosas 250ml</p>
                    <p class="promo-elegibles">${esActivoLas ? 'Disponible hoy' : !esSedeValida ? msgSede : 'Disponible lunes, miércoles y viernes'}</p>
                </div>
            `;
            return;
        }
        // ── BUCARAMANGA ─────────────────────────────────────────────────────
        const _hoyB   = new Date();
        const esMartes = _hoyB.getDay() === 2; // 0=Dom 1=Lun 2=Mar …
        grid.innerHTML = `
            <div class="card card-promo ${esMartes ? '' : 'card-promo--inactiva'}" onclick="${esMartes ? 'abrirPromo3x2()' : ''}">
                <div class="promo-badge">MARTES</div>
                <h4>3 × 2</h4>
                <p class="product-desc">Lleva 3 del mismo tamaño, paga solo 2.</p>
                <p class="promo-elegibles">${esMartes ? 'Pizzas · Lasañas · Ensaladas · Calzones' : 'Disponible solo los martes'}</p>
            </div>
            <div class="card card-promo" onclick="abrirPromo65k()">
                <div class="promo-badge">PROMO</div>
                <h4>65K</h4>
                <p class="product-desc">Pizza Grande + Gaseosa 1.5 lts</p>
                <p class="promo-elegibles">Clásica · Típica</p>
            </div>
            <div class="card card-promo" onclick="abrirPromoPepperoni()">
                <div class="promo-badge">PROMO</div>
                <h4>28K</h4>
                <p class="product-desc">Pizza Pepperoni<br>6 porciones · 30 cm</p>
            </div>
            <div class="card card-promo" onclick="abrirPromoLasEsp()">
                <div class="promo-badge">PROMO</div>
                <h4>48K</h4>
                <p class="product-desc">2 Lasañas o 2 Espaguettis<br>+ 2 Gaseosas 250ml</p>
            </div>
            <div class="card card-promo" onclick="abrirPromoKit()">
                <div class="promo-badge">PROMO</div>
                <h4>25K</h4>
                <p class="product-desc">Kit Pizzeritos<br>5 sabores disponibles</p>
            </div>
        `;
        return;
    }

    //Agrupamos los productos según la categoría seleccionada, para mostrar las diferentes variaciones.
    if (categoria === "Pizzas") {
        const llavesPizzas = ["Pizzas Super Estofadas", "Pizzas Estofadas", "Pizzas Especiales", "Pizzas Clásicas", "Pizzas Típicas", "Pizzetas Premium"];
        llavesPizzas.forEach(key => {
            if (menuData[key]) productos = [...productos, ...menuData[key].map(p => ({...p, esPizza: true, esAdicionable: true}))];
        });
    } else if (categoria === "Calzones Clásicos") {
        const llavesPizzas = [ "Pizzas Clásicas" ];
        llavesPizzas.forEach(key => {
           if (menuData[key]) {
                const saboresTransformados = menuData[key].map(saborOriginal => ({
                    ...saborOriginal,
                    nombre: `Calzone ${saborOriginal.nombre}`,
                    opciones: preciosCalzones.calzoneClasico,
                    opcionesCiudad: { cartago: preciosCalzonesCartago.calzoneClasico },
                    esAdicionable: true,
                    tamanoRaw: "Plato"
                }));
                productos = [...productos, ...saboresTransformados];
            }
        });
    } else if (categoria === "Calzones Especiales") {
        const llavesPizzas = [ "Pizzas Super Estofadas" , "Pizzas Estofadas" , "Pizzas Típicas" , "Pizzas Especiales" ];
        llavesPizzas.forEach(key => {
            if (menuData[key]) {
                const saboresTransformados = menuData[key]
                    .filter(p => !p.noCalzone)
                    .map(saborOriginal => ({
                        ...saborOriginal,
                        nombre: `Calzone ${saborOriginal.nombre}`,
                        opciones: preciosCalzones.calzoneEspecial,
                        opcionesCiudad: saborOriginal.calzoneOpcionesCiudad ?? { cartago: preciosCalzonesCartago.calzoneEspecial },
                        esAdicionable: true,
                        tamanoRaw: saborOriginal.calzoneTamanoRaw ?? "Plato"
                    }));
                productos = [...productos, ...saboresTransformados];
            }
        });
    } else if (categoria === "Stromboli Clásico") {
        const llavesPizzas = [ "Pizzas Clásicas" ];
        llavesPizzas.forEach(key => {
           if (menuData[key]) {
                const saboresTransformados = menuData[key]
                    .filter(p => !p.noCalzone)
                    .map(saborOriginal => ({
                    ...saborOriginal,
                    nombre: `Stromboli ${saborOriginal.nombre}`,
                    opciones: preciosStromboli.stromboliClasico,
                    opcionesCiudad: { cartago: preciosStrombolicartago.stromboliClasico },
                    esAdicionable: true,
                    tamanoRaw: "Unidad"
                }));
                productos = [...productos, ...saboresTransformados];
            }
        });
    } else if (categoria === "Stromboli Especial") {
        const llavesPizzas = [ "Pizzas Super Estofadas" , "Pizzas Estofadas" , "Pizzas Típicas" , "Pizzas Especiales" ];
        llavesPizzas.forEach(key => {
            if (menuData[key]) {
                const saboresTransformados = menuData[key]
                    .filter(p => !p.noCalzone)
                    .map(saborOriginal => ({
                    ...saborOriginal,
                    nombre: `Stromboli ${saborOriginal.nombre}`,
                    opciones: preciosStromboli.stromboliEspecial,
                    opcionesCiudad: { cartago: preciosStrombolicartago.stromboliEspecial },
                    esAdicionable: true,
                    tamanoRaw: "Unidad"
                }));
                productos = [...productos, ...saboresTransformados];
            }
        });
    }  
    
    
    
    else if (categoria === "Bebidas") {
        const llavesBebidas = ["Gaseosas", "Jugos Naturales", "Limonadas", "Sodas", "Refrescos", "Cervezas"];
        llavesBebidas.forEach(key => {
            if (menuData[key]) productos = [...productos, ...menuData[key]];
        });
    } else {
        const base = menuData[categoria] || [];
        const tamanoAdicion = CATEGORIAS_ADICIONABLES[categoria];
        productos = tamanoAdicion
            ? base.map(p => ({...p, esAdicionable: true, tamanoRaw: tamanoAdicion}))
            : base;
    }

    // Filtrar por ciudad activa
    const _ciudadMenu = (localStorage.getItem('cc_ciudad') || 'bucaramanga').toLowerCase();
    const _sedeMenu   = document.querySelector('.sede-btn.active')?.dataset.sede || '';
    const _excluirProds = new Set(MENU_EXCLUIR?.[_ciudadMenu]?.productos || []);
    if (_excluirProds.size) productos = productos.filter(p => !_excluirProds.has(p.nombre));

    // 2. Renderizamos las tarjetas
    grid.innerHTML = productos.map(p => {
        // SEGURIDAD: Validamos que p.opciones exista antes de usar Object.values
      let opcionesFinales;
        if (categoria === "Calzone Clásico") {
            // Ignoramos preciosPizzas.clasica y usamos los de calzone
            opcionesFinales = preciosVariedades.calzoneClasico;
        } else if (categoria === "Calzone Especial") {
            opcionesFinales = preciosVariedades.calzoneEspecial;
        } else {
            opcionesFinales = p.opciones || {};
        }
        const opcionesEfectivas = _resolverOpciones(p, opcionesFinales, _ciudadMenu, _sedeMenu);
        const listaPrecios = Object.values(opcionesEfectivas);

        // Si el producto no tiene precios (por un error en products.js), lo saltamos
        if (listaPrecios.length === 0) {
            console.error(`Error: El producto "${p.nombre}" no tiene opciones de precio.`);
            return ''; 
        }

        const precioMin = Math.min(...listaPrecios);
        const precioMostrar = listaPrecios.length > 1 
            ? `$${precioMin.toLocaleString()}+` 
            : `$${listaPrecios[0].toLocaleString()}`;

        const prefijo = modoCalzoneActivo ? "Calzone " : "";
        const nombreCompleto = `${prefijo}${p.nombre}`;

        // Fast-variante: productos con variantes de preparación → botones directos en card
        const opEfectivasRender = _resolverOpciones(p, opcionesFinales, _ciudadMenu, _sedeMenu);
        if (p.variantes?.length) {
            const preciosBase  = Object.values(opEfectivasRender);
            const precioMin    = Math.min(...preciosBase);
            const precioMax    = Math.max(...preciosBase);
            const precioDisplay = precioMin === precioMax
                ? `$${precioMin.toLocaleString()}`
                : `$${precioMin.toLocaleString()}+`;
            const pJson = JSON.stringify(p).replace(/'/g, "&#39;");
            const btnClasses = ['fast-combo-btn--sola', 'fast-combo-btn--combo'];
            return `
                <div class="card card--fast-combo" data-nombre="${nombreCompleto}">
                    <h4>${nombreCompleto}</h4>
                    ${p.descripcion ? `<p class="product-desc">${p.descripcionCiudad?.[_ciudadMenu] || p.descripcion}</p>` : ''}
                    ${p.noNuestro && _ciudadMenu === 'cartago' ? `<span class="badge-no-nuestro">⚠️ Solo El Prado</span>` : ''}
                    <div class="fast-combo-actions">
                        ${p.variantes.map((v, i) => `
                            <button class="fast-combo-btn ${btnClasses[i] || ''}" onclick='agregarRapidoVariante(${pJson}, ${JSON.stringify(v)})'>
                                ${v} &nbsp;<strong>${precioDisplay}</strong>
                            </button>
                        `).join('')}
                    </div>
                </div>
            `;
        }

        // Fast-combo: todas las hamburguesas con combo en Cartago → botones Sola/En Combo
        if (p.tieneCombo && _ciudadMenu === 'cartago') {
            const preciosBase = Object.values(opEfectivasRender);
            const precioMinBase = Math.min(...preciosBase);
            const precioMaxBase = Math.max(...preciosBase);
            const solaDisplay = precioMinBase === precioMaxBase
                ? `$${precioMinBase.toLocaleString()}`
                : `$${precioMinBase.toLocaleString()}+`;
            const precioMinCombo = p.comboPrecioFijo ?? (precioMinBase + 5000);
            const precioMaxCombo = p.comboPrecioFijo ?? (precioMaxBase + 5000);
            const comboDisplay = precioMinCombo === precioMaxCombo
                ? `$${precioMinCombo.toLocaleString()}`
                : `$${precioMinCombo.toLocaleString()}+`;
            const pJson = JSON.stringify(p).replace(/'/g, "&#39;");
            return `
                <div class="card card--fast-combo" data-nombre="${nombreCompleto}">
                    <h4>${nombreCompleto}</h4>
                    ${p.descripcion ? `<p class="product-desc">${p.descripcionCiudad?.[_ciudadMenu] || p.descripcion}</p>` : ''}
                    ${p.noNuestro ? `<span class="badge-no-nuestro">⚠️ Solo El Prado</span>` : ''}
                    <div class="fast-combo-actions">
                        <button class="fast-combo-btn fast-combo-btn--sola" onclick='agregarRapidoSola(${pJson})'>
                            Sola &nbsp;<strong>${solaDisplay}</strong>
                        </button>
                        <button class="fast-combo-btn fast-combo-btn--combo" onclick='agregarRapidoCombo(${pJson})' title="La hamburguesa va acompañada de papas a la francesa">
                            Combo &nbsp;<strong>${comboDisplay}</strong>
                        </button>
                    </div>
                </div>
            `;
        }

        const badgeNuestro = (p.noNuestro && _ciudadMenu === 'cartago')
            ? `<span class="badge-no-nuestro">⚠️ Solo El Prado</span>`
            : '';

        return `
            <div class="card" data-nombre="${nombreCompleto}" onclick='prepararSeleccion(${JSON.stringify(p).replace(/'/g, "&#39;")}, ${modoCalzoneActivo})'>
                <h4>${nombreCompleto}</h4>
                ${p.descripcion ? `<p class="product-desc">${p.descripcionCiudad?.[localStorage.getItem('cc_ciudad') || 'bucaramanga'] || p.descripcion}</p>` : ''}
                <p class="price">${precioMostrar}</p>
                ${badgeNuestro}
            </div>
        `;
    }).join('');
}

//Ejecutamos el filtro para buscar por nombre de productos ---
function ejecutarFiltro() {
    const query = document.getElementById('productSearch').value.toLowerCase();
    const cards = document.querySelectorAll('.card');

    cards.forEach(card => {
        // Obtenemos el nombre desde el atributo data-nombre que pusimos arriba
        const nombreProducto = card.getAttribute('data-nombre').toLowerCase();
        card.style.display = nombreProducto.includes(query) ? "block" : "none";
    });
}

function prepararSeleccion(producto, categoria) {
    let productoFinal = { ...producto };
    
    // Si la categoría seleccionada es de calzones, sobreescribimos nombre y precios
    if (categoria === "Calzone Clasico") {
        productoFinal.nombre = `Calzone ${producto.nombre}`;
        productoFinal.opciones = preciosVariedades.calzoneClasico;
    } else if (categoria === "Calzone Especial") {
        productoFinal.nombre = `Calzone ${producto.nombre}`;
        productoFinal.opciones = preciosVariedades.calzoneEspecial;
    }
    
    abrirSeleccion(productoFinal);
}

// Agrega producto con variante directamente al carrito (ej: Pasta Marinera — Salsa Blanca)
window.agregarRapidoVariante = function(producto, variante) {
    const ciudad = (localStorage.getItem('cc_ciudad') || 'bucaramanga').toLowerCase();
    const sede   = document.querySelector('.sede-btn.active')?.dataset.sede || '';
    const opEfectivas = _resolverOpciones(producto, producto.opciones, ciudad, sede);
    const entries = Object.entries(opEfectivas);
    const meta = {};
    if (producto.noNuestro)    meta.noNuestro    = true;
    if (producto.noSedes)      meta.noSedes      = producto.noSedes;
    if (producto.esAdicionable) { meta.esAdicionable = true; meta.tamanoRaw = producto.tamanoRaw; }
    const nombreConVariante = `${producto.nombre} en ${variante}`;
    if (entries.length === 1) {
        const [, precio] = entries[0];
        confirmarAgregar(nombreConVariante, '', precio, meta);
    } else {
        abrirOpcionesRapidas({ ...producto, nombre: nombreConVariante }, false);
    }
};

// Agrega hamburguesa directo al carrito o abre modal de opciones (fast-combo, Cartago)
window.agregarRapidoSola = function(producto) {
    const ciudad = (localStorage.getItem('cc_ciudad') || 'bucaramanga').toLowerCase();
    const sede   = document.querySelector('.sede-btn.active')?.dataset.sede || '';
    const opEfectivas = _resolverOpciones(producto, producto.opciones, ciudad, sede);
    const entries = Object.entries(opEfectivas);
    if (entries.length === 1) {
        const [tam, precio] = entries[0];
        const meta = {};
        if (producto.soloSedePrado) meta.soloSedePrado = true;
        if (producto.noNuestro) meta.noNuestro = true;
        if (producto.noSedes)   meta.noSedes   = producto.noSedes;
        if (producto.esAdicionable) { meta.esAdicionable = true; meta.tamanoRaw = producto.tamanoRaw; }
        confirmarAgregar(producto.nombre, tam, precio, meta);
    } else {
        abrirOpcionesRapidas(producto, false);
    }
};

window.agregarRapidoCombo = function(producto) {
    const ciudad = (localStorage.getItem('cc_ciudad') || 'bucaramanga').toLowerCase();
    const sede   = document.querySelector('.sede-btn.active')?.dataset.sede || '';
    const opEfectivas = _resolverOpciones(producto, producto.opciones, ciudad, sede);
    const entries = Object.entries(opEfectivas);
    if (entries.length === 1) {
        const [tam, precioBase] = entries[0];
        const precioCombo = producto.comboPrecioFijo ?? (precioBase + 5000);
        const meta = {};
        if (producto.soloSedePrado) meta.soloSedePrado = true;
        if (producto.noNuestro) meta.noNuestro = true;
        if (producto.noSedes)   meta.noSedes   = producto.noSedes;
        if (producto.esAdicionable) { meta.esAdicionable = true; meta.tamanoRaw = producto.tamanoRaw; }
        confirmarAgregar(producto.nombre, tam, precioCombo, meta);
        const parentId = carrito[carrito.length - 1].id;
        carrito.push({ id: Date.now() + 1, nombre: 'En combo con Papas', precio: 0, qty: 1, pizzaId: parentId });
        actualizarComanda();
    } else {
        abrirOpcionesRapidas(producto, true);
    }
};

function abrirOpcionesRapidas(producto, esCombo) {
    const ciudad = (localStorage.getItem('cc_ciudad') || 'bucaramanga').toLowerCase();
    // Mostrar siempre la unión: opciones ciudad + sabores exclusivos Nuestro
    const opBase    = producto.opcionesCiudad?.[ciudad] ?? producto.opciones ?? {};
    const opNuestro = (ciudad === 'cartago' && producto.opcionesSede?.nuestro) ? producto.opcionesSede.nuestro : {};
    const opDisplay = { ...opBase, ...opNuestro };
    const _excluSivasNuestro = new Set(Object.keys(opNuestro).filter(k => !opBase[k]));

    const modal = document.getElementById('modal-seleccion');
    const titulo = document.getElementById('modal-titulo');
    const gridOpciones = document.getElementById('opciones-tamano');

    titulo.innerText = producto.nombre + (esCombo ? ' — Combo' : '');
    gridOpciones.className = 'opciones-grid';
    gridOpciones.innerHTML = Object.entries(opDisplay).map(([tam, precioBase]) => {
        const precio = esCombo ? (producto.comboPrecioFijo ?? (precioBase + 5000)) : precioBase;
        const badgeEx = _excluSivasNuestro.has(tam) ? `<span class="badge-solo-nuestro">⭐ Solo Nuestro</span>` : '';
        return `
            <button class="btn-tamano" data-tam="${tam}" data-pre="${precio}">
                ${tam}<br><strong>$${precio.toLocaleString()}</strong>${badgeEx}
            </button>
        `;
    }).join('');

    gridOpciones.querySelectorAll('.btn-tamano').forEach(btn => {
        btn.addEventListener('click', () => {
            const subOpts = producto.subOpciones?.[btn.dataset.tam];
            if (subOpts) {
                abrirSubOpciones(producto, btn.dataset.tam, Number(btn.dataset.pre), subOpts, esCombo);
            } else {
                const meta = {};
                if (producto.soloSedePrado) meta.soloSedePrado = true;
                if (producto.noNuestro) meta.noNuestro = true;
                if (producto.noSedes)   meta.noSedes   = producto.noSedes;
                if (_excluSivasNuestro.has(btn.dataset.tam)) meta.soloNuestro = true;
                if (producto.esAdicionable) { meta.esAdicionable = true; meta.tamanoRaw = producto.tamanoRaw; }
                confirmarAgregar(producto.nombre, btn.dataset.tam, Number(btn.dataset.pre), meta);
                if (esCombo) {
                    const parentId = carrito[carrito.length - 1].id;
                    carrito.push({ id: Date.now() + 1, nombre: 'En combo con Papas', precio: 0, qty: 1, pizzaId: parentId });
                    actualizarComanda();
                }
                cerrarModal();
            }
        });
    });

    modal.style.display = 'flex';
}

function abrirSubOpciones(producto, tamPadre, precio, subOpts, esCombo) {
    const titulo = document.getElementById('modal-titulo');
    const gridOpciones = document.getElementById('opciones-tamano');

    titulo.innerText = `${producto.nombre} — ${tamPadre}${esCombo ? ' (Combo)' : ''}`;
    gridOpciones.className = 'opciones-grid';
    gridOpciones.innerHTML = subOpts.map(sub => `
        <button class="btn-tamano" data-sub="${sub}" data-pre="${precio}">
            ${sub}<br><strong>$${precio.toLocaleString()}</strong>
        </button>
    `).join('');

    gridOpciones.querySelectorAll('.btn-tamano').forEach(btn => {
        btn.addEventListener('click', () => {
            const meta = {};
            if (producto.soloSedePrado) meta.soloSedePrado = true;
            if (producto.noNuestro) meta.noNuestro = true;
            if (producto.noSedes)   meta.noSedes   = producto.noSedes;
            if (producto.esAdicionable) { meta.esAdicionable = true; meta.tamanoRaw = producto.tamanoRaw; }
            confirmarAgregar(producto.nombre, btn.dataset.sub, Number(btn.dataset.pre), meta);
            if (esCombo) {
                const parentId = carrito[carrito.length - 1].id;
                carrito.push({ id: Date.now() + 1, nombre: 'En combo con Papas', precio: 0, qty: 1, pizzaId: parentId });
                actualizarComanda();
            }
            cerrarModal();
        });
    });
}

// Nueva función para manejar la lógica de tamaños/opciones
function abrirSeleccion(producto) {
    // opcionesCiudad permite variantes distintas por ciudad (ej: Hamburguesa Mixta en Cartago)
    const ciudad = localStorage.getItem('cc_ciudad') || 'bucaramanga';
    const sede   = document.querySelector('.sede-btn.active')?.dataset.sede || '';
    const opEfectivas = _resolverOpciones(producto, producto.opciones, ciudad, sede);
    const opciones = Object.keys(opEfectivas);

    // Si solo tiene una opción y no aplica combo en esta ciudad, se agrega directo sin modal
    if (opciones.length === 1 && !(producto.tieneCombo && ciudad === 'cartago')) {
        const tamano = opciones[0];
        const meta = producto.esAdicionable
            ? { esAdicionable: true, tamanoRaw: producto.tamanoRaw || tamano }
            : {};
        if (producto.soloSedePrado) meta.soloSedePrado = true;
        if (producto.noNuestro) meta.noNuestro = true;
        if (producto.noSedes)   meta.noSedes   = producto.noSedes;
        // Si el tamano ya está en el nombre del producto (ej: "Pizzeta Majestuosa" + "Pizzeta"), no duplicar
        const tamanoDisplay = producto.nombre.toLowerCase().includes(tamano.toLowerCase()) ? '' : tamano;
        confirmarAgregar(producto.nombre, tamanoDisplay, opEfectivas[tamano], meta);
        return;
    }

    const modal = document.getElementById('modal-seleccion');
    const titulo = document.getElementById('modal-titulo');
    const gridOpciones = document.getElementById('opciones-tamano');

    titulo.innerText = producto.nombre;

    if (producto.esPizza) {
        // Layout especial: botón tamaño + botón ½+½ para tamaños mixables
        gridOpciones.className = 'opciones-grid opciones-pizza';
        gridOpciones.innerHTML = Object.entries(opEfectivas).map(([tam, pre]) => {
            const mixable = TAMANOS_MIXABLES.has(tam) && !producto.noMitad; // habilita el botón ½+½ en este tamaño
            if (tam === 'Porción' && !producto.esEstofada && ciudad === 'bucaramanga') {
                return `
                <div class="tamano-fila">
                    <button class="btn-tamano btn-solo" data-tam="Porción" data-pre="${pre}">
                        Porción<br><strong>$${pre.toLocaleString()}</strong>
                    </button>
                    <button class="btn-tamano btn-solo btn-pizzeta" data-tam="Pizzeta" data-pre="${pre}">
                        Pizzeta<br><strong>$${pre.toLocaleString()}</strong>
                    </button>
                    <div class="btn-mitad-placeholder"></div>
                </div>
                `;
            }
            return `
                <div class="tamano-fila">
                    <button class="btn-tamano btn-solo" data-tam="${tam}" data-pre="${pre}">
                        ${tam}<br><strong>$${pre.toLocaleString()}</strong>
                    </button>
                    ${mixable
                        ? `<button class="btn-mitad" data-tam="${tam}" data-pre="${pre}"><span class="btn-mitad-disc"></span></button>`
                        : `<div class="btn-mitad-placeholder"></div>`
                    }
                </div>
            `;
        }).join('');

        gridOpciones.querySelectorAll('.btn-solo').forEach(btn => {
            btn.addEventListener('click', () => {
                const tam = btn.dataset.tam;
                const esPizzeta = tam === 'Pizzeta';
                const prefix   = esPizzeta ? 'Pizzeta' : 'Pizza';
                const tamRaw   = esPizzeta ? 'Pizzeta' : tam;
                confirmarAgregar(`${prefix} ${producto.nombre}`, esPizzeta ? '' : tam, Number(btn.dataset.pre),
                    { esPizza: true, esAdicionable: true, tamanoRaw: tamRaw,
                      ...(esPizzeta && { esPizzeta: true }),
                      ...(producto.esEstofada && { esEstofada: true }) });
                cerrarModal();
            });
        });

        gridOpciones.querySelectorAll('.btn-mitad').forEach(btn => {
            btn.addEventListener('click', () => {
                cerrarModal();
                abrirSegundoSabor(producto, btn.dataset.tam, Number(btn.dataset.pre));
            });
        });

    } else {
        // Layout para no-pizzas (con soporte de meta para adicionables)
        gridOpciones.className = 'opciones-grid';

        const _comboBase = Object.values(opEfectivas)[0] ?? 0;
        const _comboDelta = producto.comboPrecioFijo ? (producto.comboPrecioFijo - _comboBase) : 5000;
        const toggleHtml = (producto.tieneCombo && ciudad === 'cartago')
            ? `<button id="combo-toggle-btn" class="btn-combo-toggle" type="button">🍟 En Combo <small>(+$${_comboDelta.toLocaleString()})</small></button>`
            : '';

        const _opBase    = producto.opcionesCiudad?.[ciudad] ?? producto.opciones ?? {};
        const _opNuestro = (ciudad === 'cartago' && producto.opcionesSede?.nuestro) ? producto.opcionesSede.nuestro : {};
        const _opDisplay = { ..._opNuestro, ..._opBase }; // _opBase gana en claves compartidas; _opNuestro aporta sus exclusivos
        const _excluSivasNuestro = new Set(Object.keys(_opNuestro).filter(k => !_opBase[k]));
        gridOpciones.innerHTML = toggleHtml + Object.entries(_opDisplay).map(([tam, pre]) => {
            const badgeEx = _excluSivasNuestro.has(tam) ? `<span class="badge-solo-nuestro">⭐ Solo Nuestro</span>` : '';
            return `
            <button class="btn-tamano" data-tam="${tam}" data-pre="${pre}">
                ${tam} <br> <strong>$${pre.toLocaleString()}</strong>${badgeEx}
            </button>
        `}).join('');

        let _comboActivo = false;

        if (producto.tieneCombo && ciudad === 'cartago') {
            const toggleBtn = gridOpciones.querySelector('#combo-toggle-btn');
            toggleBtn.addEventListener('click', () => {
                _comboActivo = !_comboActivo;
                toggleBtn.classList.toggle('btn-combo-toggle--active', _comboActivo);
                gridOpciones.querySelectorAll('.btn-tamano').forEach(btn => {
                    const base = Number(btn.dataset.pre);
                    const precio = _comboActivo
                        ? (producto.comboPrecioFijo ?? base + 5000)
                        : base;
                    btn.innerHTML = `${btn.dataset.tam}<br><strong>$${precio.toLocaleString()}</strong>`;
                });
            });
        }

        gridOpciones.querySelectorAll('.btn-tamano').forEach(btn => {
            btn.addEventListener('click', () => {
                const meta = producto.esAdicionable
                    ? { esAdicionable: true, tamanoRaw: producto.tamanoRaw || btn.dataset.tam }
                    : {};
                if (producto.soloSedePrado) meta.soloSedePrado = true;
                if (producto.noNuestro) meta.noNuestro = true;
                if (producto.noSedes)   meta.noSedes   = producto.noSedes;
                if (_excluSivasNuestro.has(btn.dataset.tam)) meta.soloNuestro = true;
                const precioFinal = _comboActivo
                    ? (producto.comboPrecioFijo ?? Number(btn.dataset.pre) + 5000)
                    : Number(btn.dataset.pre);
                confirmarAgregar(producto.nombre, btn.dataset.tam, precioFinal, meta);
                if (_comboActivo) {
                    const parentId = carrito[carrito.length - 1].id;
                    carrito.push({ id: Date.now() + 1, nombre: 'En combo con Papas', precio: 0, qty: 1, pizzaId: parentId });
                    actualizarComanda();
                }
                cerrarModal();
            });
        });
    }

    modal.style.display = 'flex';
}

// ── SEGUNDO SABOR: abre el modal de selección ─────────────────────
function abrirSegundoSabor(sabor1, tamano, precio1) {
    const ciudad = (localStorage.getItem('cc_ciudad') || 'bucaramanga').toLowerCase();
    const sede   = document.querySelector('.sede-btn.active')?.dataset.sede || '';

    // Reúne todos los sabores de pizza que tienen el mismo tamaño
    const llavesPizzas = ["Pizzas Super Estofadas", "Pizzas Estofadas", "Pizzas Especiales", "Pizzas Clásicas", "Pizzas Típicas"];
    let todosSabores = [];
    llavesPizzas.forEach(key => {
        if (menuData[key]) todosSabores = [...todosSabores, ...menuData[key]];
    });

    // Excluye el sabor ya elegido, los que no tienen ese tamaño (en precios efectivos), y los no combinables
    const saboresDisponibles = todosSabores.filter(s => {
        const opRes = _resolverOpciones(s, s.opciones, ciudad, sede);
        return s.nombre !== sabor1.nombre && opRes[tamano] !== undefined && !s.noMitad;
    });

    _mezclaState = { saboresDisponibles, sabor1, tamano, precio1, ciudad, sede };

    const modal = document.getElementById('modal-seleccion');
    const titulo = document.getElementById('modal-titulo');
    const gridOpciones = document.getElementById('opciones-tamano');
    const modalContent = modal.querySelector('.modal-content');

    titulo.innerHTML = `½ ${sabor1.nombre}<br><small style="font-size:1.4rem;color:#666;font-weight:normal;">${tamano} · Elige el 2° sabor</small>`;
    modalContent.classList.add('modal-sabor2');

    gridOpciones.className = 'opciones-grid opciones-sabores';
    gridOpciones.innerHTML = `
        <div class="busqueda-sabor2-wrapper">
            <input type="text" id="buscar-sabor2"
                   placeholder="🔍 Buscar sabor..."
                   oninput="filtrarSabores2(this.value)"
                   autocomplete="off">
        </div>
        <div id="sabores2-grid" class="sabores2-grid"></div>
    `;

    renderGridSabores2(saboresDisponibles);

    modal.style.display = 'flex';
    setTimeout(() => {
        const input = document.getElementById('buscar-sabor2');
        if (input) input.focus();
    }, 100);
}

function filtrarSabores2(filtro) {
    if (!_mezclaState) return;
    const filtrados = filtro
        ? _mezclaState.saboresDisponibles.filter(s => s.nombre.toLowerCase().includes(filtro.toLowerCase()))
        : _mezclaState.saboresDisponibles;
    renderGridSabores2(filtrados);
}

function renderGridSabores2(sabores) {
    const grid = document.getElementById('sabores2-grid');
    if (!grid || !_mezclaState) return;
    const { sabor1, tamano, precio1, ciudad, sede } = _mezclaState;

    if (sabores.length === 0) {
        grid.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No se encontraron sabores.</p>';
        return;
    }

    grid.innerHTML = sabores.map(s => {
        const precio2 = _resolverOpciones(s, s.opciones, ciudad, sede)[tamano];
        const precioFinal = Math.max(precio1, precio2);
        return `
            <button class="btn-sabor2" data-nombre="${s.nombre}" data-precio2="${precio2}">
                <span class="sabor2-nombre">${s.nombre}</span>
                <span class="sabor2-precio">$${precioFinal.toLocaleString()}</span>
            </button>
        `;
    }).join('');

    grid.querySelectorAll('.btn-sabor2').forEach(btn => {
        btn.addEventListener('click', () => {
            const { sabor1, tamano, precio1 } = _mezclaState;
            const sabor2 = sabores.find(s => s.nombre === btn.dataset.nombre);
            const precio2 = Number(btn.dataset.precio2);
            const precioFinal = Math.max(precio1, precio2);
            const nombreMezcla = `Pizza mitad ${sabor1.nombre} y mitad ${btn.dataset.nombre} (${tamano})`;
            const esEstofada = !!(sabor1.esEstofada || sabor2?.esEstofada);
            confirmarAgregar(nombreMezcla, '', precioFinal,
                { esPizza: true, esAdicionable: true, tamanoRaw: tamano, sabores: [sabor1.nombre, btn.dataset.nombre], ...(esEstofada && { esEstofada: true }) });
            cerrarModal();
            _mezclaState = null;
        });
    });
}

// Restricciones por sede en Cartago — llamado desde el click de sede en checkout
window._aplicarRestriccionesSede = (sede) => {
    if (sede !== 'nuestro') return;
    // Avisar si hay combos con papas (no se retiran, el asesor los quita manualmente)
    if (carrito.some(i => i.nombre === 'En combo con Papas')) {
        window._mostrarAvisoComboNuestro?.();
    }
};

function confirmarAgregar(nombre, tamano, precio, meta = {}) {
    // Si tamano viene vacío (caso mezcla ½+½), el nombre ya incluye el tamaño
    const itemPedido = {
        id: Date.now(),
        nombre: tamano ? `${nombre} (${tamano})` : nombre,
        precio: precio,
        qty: 1,
        ...meta
    };

    carrito.push(itemPedido);
    actualizarComanda();
}

function incrementarQty(id) {
    const item = carrito.find(i => i.id === id);
    if (item) { item.qty++; actualizarComanda(); }
}

function decrementarQty(id) {
    const item = carrito.find(i => i.id === id);
    if (!item) return;
    if (item.qty > 1) { item.qty--; actualizarComanda(); }
    else eliminarItem(id);
}

function cerrarModal() {
    const modal = document.getElementById('modal-seleccion');
    if (modal) {
        modal.style.display = 'none';
        // Limpiar clase de modal ampliado y estado de mezcla
        const content = modal.querySelector('.modal-content');
        if (content) content.classList.remove('modal-sabor2');
        _mezclaState = null;
        _promo3x2State = null;
        _promo65kState = null;
        _promoLasEspState = null;
    }
}
// Escuchamos el evento de clic en la ventana (window) o directamente en el modal
window.addEventListener('click', function(event) {
    const modal = document.getElementById('modal-seleccion');
    
    // Verificamos si el clic fue directamente en el fondo (el contenedor principal)
    // y no en sus elementos hijos (como el formulario o botones)
    if (event.target === modal) {
        cerrarModal();
    }
});

// Regresamos al panel de administración del CallCenter
const btnHome = document.getElementById('btn-home'); 

function regresarHome() {
    window.location.href = '../CallCenter/callcenter.html';
}

if (btnHome) {
    btnHome.addEventListener('click', regresarHome);
}



//*******FUNCIONES DEL CARRITO DONDE AÑADIMOS DATOS DE PEDIDO********/
function actualizarComanda() {
    const container = document.getElementById('orderItems');
    const totalDisp = document.getElementById('totalDisplay');
    
    const btnVaciar = document.getElementById('btn-vaciar');
    if(carrito.length === 0) {
        limpiarFormularioCheckout();
        container.innerHTML = '<p class="empty-msg">No hay productos</p>';
        totalDisp.innerText = "$0";
        if (btnVaciar) btnVaciar.style.display = 'none';
        return;
    }
    if (btnVaciar) btnVaciar.style.display = 'inline-flex';

    // Principales (sin pizzaId)
    const principales = carrito.filter(i => !i.pizzaId);
    container.innerHTML = principales.map(item => {
        const adicionesItem = carrito.filter(a => a.pizzaId === item.id);
        const botonAdicion = item.esAdicionable && item.tamanoRaw
            ? `<button class="btn-add-adicion" onclick="abrirAdicionesModal(${item.id}, '${item.tamanoRaw}')" title="Agregar adición o borde">⊕</button>`
            : '';

        const tieneObs = item.obs && item.obs.trim();
        const botonObs = `<button class="btn-obs ${tieneObs ? 'btn-obs--activo' : ''}" onclick="toggleObsItem(${item.id})" title="Agregar nota al producto">✏️</button>`;
        const obsPreview = tieneObs && !item._obsOpen
            ? `<div class="obs-preview">📝 ${item.obs}</div>` : '';
        const obsInput = `
            <div class="obs-input-wrap" id="obs-wrap-${item.id}" style="display:${item._obsOpen ? 'flex' : 'none'};">
                <input type="text" class="obs-input"
                       placeholder="Ej: sin jalapeños, dividida en 8..."
                       value="${item.obs || ''}"
                       oninput="guardarObsItem(${item.id}, this.value)"
                       onblur="cerrarObsIfEmpty(${item.id})"
                       maxlength="120">
            </div>`;

        // Tags visuales para ítems de promo
        const promoTagHtml = item.esObsequio3x2
            ? `<span class="obsequio-tag">🎁 OBSEQUIO</span>`
            : item.esObsequio2x1Ctg
            ? `<span class="obsequio-tag">🎁 OBSEQUIO</span>`
            : item.esPromo3x2
            ? `<span class="promo-tag">PROMO 3×2</span>`
            : item.esPromo65k
            ? `<span class="promo-tag">COMBO 65K</span>`
            : item.esPromoLasEsp
            ? `<span class="promo-tag">PROMO ${item.promoVariante === 'ctg' ? '42.9K' : '48K'}</span>`
            : item.esPromoPepperoni
            ? `<span class="promo-tag">PROMO 28K</span>`
            : item.esPromoKit
            ? `<span class="promo-tag">KIT PIZZERITOS</span>`
            : item.esPromoBerrionda
            ? `<span class="promo-tag">PROMO 35K</span>`
            : item.esPromo2x1Ctg
            ? `<span class="promo-tag">PROMO 2×1</span>`
            : item.esPromoPizzetaCarb
            ? `<span class="promo-tag">DUELO DE SABORES</span>`
            : '';
        const nombreDisplay = item.esPromo3x2
            ? item.nombre.replace(/^(\[PROMO 3x2\]\s*)?(🎁\s*OBSEQUIO\s*)?/, '')
            : item.nombre;
        const precioClass = (item.esObsequio3x2 || item.esGaseosa65k || item.esGaseosaLasEsp || item.esExtra28k || item.esObsequio2x1Ctg) ? 'item-precio item-precio--gratis' : 'item-precio';

        const rowPrincipal = `
            <div class="item-grupo ${item._obsOpen ? 'item-grupo--obs-open' : ''}">
                <div class="item-row" data-id="${item.id}">
                    <div class="item-nombre-wrap">
                        <span class="item-nombre">${promoTagHtml}${nombreDisplay}</span>
                        ${obsPreview}
                    </div>
                    <div class="item-controls">
                        ${botonAdicion}
                        ${/* obs: oculto en Las Especiales, Pepperoni y Kit */ (item.esPromoLasEsp || item.esPromoPepperoni || item.esPromoKit) ? '' : botonObs}
                        ${(item.esPromo3x2 || item.esPromo65k || item.esPromoLasEsp || item.esPromoPepperoni || item.esPromoKit || item.esPromoBerrionda || item.esPromo2x1Ctg || item.esPromoPizzetaCarb) ? '' : `<div class="qty-control">
                            <button class="btn-qty" onclick="decrementarQty(${item.id})">−</button>
                            <span class="qty-valor">${item.qty}</span>
                            <button class="btn-qty" onclick="incrementarQty(${item.id})">+</button>
                        </div>`}
                        <strong class="${precioClass}">$${(item.precio * item.qty).toLocaleString()}</strong>
                        <button onclick="eliminarItem(${item.id})" class="btn-delete">🗑️</button>
                    </div>
                </div>
                ${obsInput}
            </div>`;

        const rowsAdiciones = adicionesItem.map(a => `
            <div class="item-row adicion-row" data-id="${a.id}">
                <span class="item-nombre adicion-nombre">↳ ${a.nombre}</span>
                <div class="item-controls">
                    <strong class="item-precio">$${(a.precio * a.qty).toLocaleString()}</strong>
                    ${a.nombre !== 'En combo con Papas' ? `<button onclick="eliminarItem(${a.id})" class="btn-delete">🗑️</button>` : `<span class="btn-delete-placeholder"></span>`}
                </div>
            </div>`).join('');

        return rowPrincipal + rowsAdiciones;
    }).join('');

    const total = carrito.reduce((sum, item) => sum + item.precio * item.qty, 0);
    totalDisp.innerText = `$${total.toLocaleString()}`;

    // Deshabilitar sede Nuestro si hay productos exclusivos de El Prado en el carrito
    const btnNuestro = document.querySelector('.sede-btn[data-sede="nuestro"]');
    if (btnNuestro) {
        const noNuestroItems = carrito.filter(i => i.soloSedePrado || i.noNuestro);
        const tieneSoloPrado = noNuestroItems.length > 0;
        btnNuestro.disabled = tieneSoloPrado;
        let avisoSede = document.getElementById('aviso-sede-nuestro');
        if (tieneSoloPrado) {
            const count = noNuestroItems.length;
            const texto = `${count} producto${count > 1 ? 's' : ''} no disponibles`;
            if (!avisoSede) {
                avisoSede = document.createElement('span');
                avisoSede.id = 'aviso-sede-nuestro';
                avisoSede.className = 'aviso-sede-nuestro';
                btnNuestro.style.position = 'relative';
                btnNuestro.style.overflow = 'visible';
                btnNuestro.appendChild(avisoSede);
            }
            avisoSede.textContent = texto;
            if (btnNuestro.classList.contains('active')) btnNuestro.classList.remove('active');
        } else {
            avisoSede?.remove();
            btnNuestro.style.position = '';
            btnNuestro.style.overflow = '';
        }
    }

    // Deshabilitar sede El Prado si hay sabores exclusivos de Nuestro en el carrito
    const btnPrado = document.querySelector('.sede-btn[data-sede="prado"]');
    if (btnPrado) {
        const soloNuestroItems = carrito.filter(i => i.soloNuestro);
        const tieneSoloNuestro = soloNuestroItems.length > 0;
        btnPrado.disabled = tieneSoloNuestro;
        let avisoPrado = document.getElementById('aviso-sede-prado');
        if (tieneSoloNuestro) {
            const count = soloNuestroItems.length;
            const texto = `${count} sabor${count > 1 ? 'es' : ''} no disponibles`;
            if (!avisoPrado) {
                avisoPrado = document.createElement('span');
                avisoPrado.id = 'aviso-sede-prado';
                avisoPrado.className = 'aviso-sede-nuestro';
                btnPrado.style.position = 'relative';
                btnPrado.style.overflow = 'visible';
                btnPrado.appendChild(avisoPrado);
            }
            avisoPrado.textContent = texto;
            if (btnPrado.classList.contains('active')) btnPrado.classList.remove('active');
        } else {
            avisoPrado?.remove();
            btnPrado.style.position = '';
            btnPrado.style.overflow = '';
        }
    }

    _aplicarFiltroPizzeta();

    // Restricción genérica noSedes — deshabilitar sede si algún item en carrito la excluye
    const _sedesNoDisp = new Set(carrito.flatMap(i => i.noSedes || []));
    document.querySelectorAll('.sede-toggle .sede-btn[data-sede]').forEach(btn => {
        const sede = btn.dataset.sede;
        const restricted = _sedesNoDisp.has(sede);
        const avisoId = `aviso-nosedes-${sede}`;
        let aviso = document.getElementById(avisoId);
        if (restricted) {
            const count = carrito.filter(i => i.noSedes?.includes(sede)).length;
            btn.disabled = true;
            if (btn.classList.contains('active')) btn.classList.remove('active');
            if (!aviso) {
                aviso = document.createElement('span');
                aviso.id = avisoId;
                aviso.className = 'aviso-sede-nuestro';
                btn.style.position = 'relative';
                btn.style.overflow = 'visible';
                btn.appendChild(aviso);
            }
            aviso.textContent = `${count} producto${count > 1 ? 's' : ''} no disponible${count > 1 ? 's' : ''}`;
        } else if (aviso) {
            aviso.remove();
            btn.style.position = '';
            btn.style.overflow = '';
            // Re-habilitar solo si pizzeta tampoco bloquea esta sede
            const tienePizzeta = carrito.some(i => i.esPizzeta);
            const tienePorcion = carrito.some(i => i.esPizza && !i.esPizzeta && !i.esEstofada && i.tamanoRaw === 'Porción');
            const bloqPizzeta = tienePizzeta && SEDES_PORCION_PIZZA.has(sede);
            const bloqPorcion = tienePorcion && SEDES_PIZZETA.has(sede);
            if (!bloqPizzeta && !bloqPorcion) btn.disabled = false;
        }
    });

    actualizarCartBar();
}

// ── Cart bar — mobile ──────────────────────────────────────────────────────
function actualizarCartBar() {
    const bar = document.getElementById('cart-bar');
    if (!bar) return;
    // No actualizar si el panel ya está abierto
    if (document.querySelector('.order-panel')?.classList.contains('order-panel--open')) return;
    const principales = carrito.filter(i => !i.pizzaId);
    const total = carrito.reduce((sum, i) => sum + i.precio * i.qty, 0);
    if (principales.length === 0) {
        bar.classList.remove('cart-bar--visible');
        return;
    }
    bar.classList.add('cart-bar--visible');
    document.getElementById('cart-bar-count').textContent =
        `${principales.length} ${principales.length === 1 ? 'producto' : 'productos'}`;
    document.getElementById('cart-bar-total').textContent = `$${total.toLocaleString()}`;
}

function abrirCartPanel() {
    document.querySelector('.order-panel').classList.add('order-panel--open');
    document.getElementById('cart-overlay').classList.add('cart-overlay--visible');
    document.getElementById('cart-bar').classList.remove('cart-bar--visible');
}

function cerrarCartPanel() {
    document.querySelector('.order-panel').classList.remove('order-panel--open');
    document.getElementById('cart-overlay').classList.remove('cart-overlay--visible');
    actualizarCartBar();
}

function eliminarItem(id) {
    const itemTarget = carrito.find(i => i.id === id);

    // Si pertenece a una promo 3x2, eliminar los 3 juntos con confirmación
    if (itemTarget?.promoId) {
        if (!confirm('Este producto es parte de una Promo 3×2. ¿Eliminar los 3 productos de la promo?')) return;
        const promoIds = carrito.filter(i => i.promoId === itemTarget.promoId).map(i => i.id);
        promoIds.forEach(fId => {
            const fila = document.querySelector(`.item-row[data-id="${fId}"]`);
            if (fila) fila.classList.add('item-removing');
        });
        setTimeout(() => {
            carrito = carrito.filter(i => i.promoId !== itemTarget.promoId);
            if (!carrito.some(i => i.esPromo3x2)) localStorage.removeItem('dp_promo3x2_obs');
            actualizarComanda();
        }, 300);
        return;
    }

    // Si pertenece a una promo 65K, eliminar ambos productos juntos
    if (itemTarget?.promoId65k) {
        if (!confirm('Este producto es parte de una Promo 65K. ¿Eliminar los productos de la promo?')) return;
        const promoIds = carrito.filter(i => i.promoId65k === itemTarget.promoId65k).map(i => i.id);
        promoIds.forEach(fId => {
            const fila = document.querySelector(`.item-row[data-id="${fId}"]`);
            if (fila) fila.classList.add('item-removing');
        });
        setTimeout(() => {
            carrito = carrito.filter(i => i.promoId65k !== itemTarget.promoId65k);
            if (!carrito.some(i => i.esPromo65k)) localStorage.removeItem('dp_promo65k_obs');
            _limpiarFiltroSedes();
            actualizarComanda();
        }, 300);
        return;
    }

    // Si pertenece a una promo Lasaña/Espaguetti (48K BGA o 42.9K CTG), eliminar el grupo completo
    if (itemTarget?.promoIdLasEsp) {
        const promoLabel = itemTarget.promoVariante === 'ctg' ? '42.9K' : '48K';
        if (!confirm(`Este producto es parte de una Promo ${promoLabel}. ¿Eliminar los productos de la promo?`)) return;
        const promoIds = carrito.filter(i => i.promoIdLasEsp === itemTarget.promoIdLasEsp).map(i => i.id);
        promoIds.forEach(fId => {
            const fila = document.querySelector(`.item-row[data-id="${fId}"]`);
            if (fila) fila.classList.add('item-removing');
        });
        setTimeout(() => {
            carrito = carrito.filter(i => i.promoIdLasEsp !== itemTarget.promoIdLasEsp);
            if (!carrito.some(i => i.esPromoLasEsp && i.promoVariante !== 'ctg')) localStorage.removeItem('dp_promoLasEsp_obs');
            if (!carrito.some(i => i.esPromoLasEsp && i.promoVariante === 'ctg')) localStorage.removeItem('dp_promoLasEspCtg_obs');
            actualizarComanda();
        }, 300);
        return;
    }

    // Si pertenece a la promo 2×1 Cartago, eliminar el par completo
    if (itemTarget?.promoId2x1Ctg) {
        if (!confirm('Este producto es parte de la Promo 2×1. ¿Eliminar los dos productos?')) return;
        const promoIds = carrito.filter(i => i.promoId2x1Ctg === itemTarget.promoId2x1Ctg).map(i => i.id);
        promoIds.forEach(fId => {
            const fila = document.querySelector(`.item-row[data-id="${fId}"]`);
            if (fila) fila.classList.add('item-removing');
        });
        setTimeout(() => {
            carrito = carrito.filter(i => i.promoId2x1Ctg !== itemTarget.promoId2x1Ctg);
            if (!carrito.some(i => i.esPromo2x1Ctg)) localStorage.removeItem('dp_promo2x1Ctg_obs');
            _limpiarFiltro2x1Ctg();
            actualizarComanda();
        }, 300);
        return;
    }

    // IDs a eliminar: el item + sus adiciones vinculadas (si es pizza)
    const adicionIds = carrito.filter(a => a.pizzaId === id).map(a => a.id);
    const todosIds = [id, ...adicionIds];

    todosIds.forEach(fId => {
        const fila = document.querySelector(`.item-row[data-id="${fId}"]`);
        if (fila) fila.classList.add('item-removing');
    });

    setTimeout(() => {
        carrito = carrito.filter(item => item.id !== id && item.pizzaId !== id);
        if (!carrito.some(i => i.esPromoPepperoni))    localStorage.removeItem('dp_promoPepperoni_obs');
        if (!carrito.some(i => i.esPromoKit))           localStorage.removeItem('dp_promoKit_obs');
        if (!carrito.some(i => i.esPromoPizzetaCarb))   { localStorage.removeItem('dp_promoPizzetaCarb_obs'); _limpiarFiltroPizzetaCarbUnico(); }
        actualizarComanda();
    }, 300);
}

function toggleObsItem(id) {
    const item = carrito.find(i => i.id === id);
    if (!item) return;
    item._obsOpen = !item._obsOpen;
    actualizarComanda();
    if (item._obsOpen) {
        setTimeout(() => document.querySelector(`#obs-wrap-${id} input`)?.focus(), 50);
    }
}

function guardarObsItem(id, value) {
    const item = carrito.find(i => i.id === id);
    if (!item) return;
    item.obs = value;
    const btn = document.querySelector(`.item-row[data-id="${id}"] .btn-obs`);
    if (btn) btn.classList.toggle('btn-obs--activo', value.trim().length > 0);
}

function cerrarObsIfEmpty(id) {
    const item = carrito.find(i => i.id === id);
    if (!item || item.obs?.trim()) return;
    item._obsOpen = false;
    actualizarComanda();
}

function vaciarCarrito() {
    const filas = document.querySelectorAll('.item-row');
    filas.forEach((fila, i) => {
        setTimeout(() => fila.classList.add('item-removing'), i * 60);
    });
    setTimeout(() => {
        carrito = [];
        _toppingsCC = new Set();
        localStorage.removeItem('dp_promo65k_obs');
        localStorage.removeItem('dp_promo3x2_obs');
        localStorage.removeItem('dp_promoLasEsp_obs');
        localStorage.removeItem('dp_promoLasEspCtg_obs');
        localStorage.removeItem('dp_promo2x1Ctg_obs');
        localStorage.removeItem('dp_promoPepperoni_obs');
        localStorage.removeItem('dp_promoKit_obs');
        _limpiarFiltroSedes();
        document.getElementById('sede-restriccion-2x1-aviso')?.remove();
        const _btnDom = document.querySelector('.entrega-btn[data-tipo="domicilio"]');
        if (_btnDom) _btnDom.disabled = false;
        actualizarComanda();
    }, filas.length * 60 + 300);
}
function actualizarTotalCheckout() {
    if (_modoTaller) {
        document.getElementById('checkout-subtotal-row').style.display = 'none';
        document.getElementById('checkout-domicilio-row').style.display = 'none';
        return;
    }

    const totalProductos = carrito.reduce((sum, item) => sum + item.precio * item.qty, 0);
    const tipo    = document.querySelector('.entrega-btn.active')?.dataset.tipo || '';
    const sede    = document.querySelector('.sede-btn.active')?.dataset.sede    || '';
    const barrio  = document.getElementById('barrioInput')?.value               || '';
    const valDom  = ((tipo === 'domicilio' && window.domicilios?.[sede]?.[barrio]) || 0) * (window._domiUnidades || 1);

    const elSub   = document.getElementById('checkout-subtotal');
    const elDom   = document.getElementById('checkout-domicilio-val');
    const elLabel = document.getElementById('checkout-domicilio-label');
    const elTotal = document.getElementById('checkout-total-final');
    const elRow   = document.getElementById('checkout-domicilio-row');
    if (!elSub) return;

    const domiUnidades = window._domiUnidades || 1;
    elSub.textContent   = `$${totalProductos.toLocaleString()}`;
    elDom.textContent   = `$${valDom.toLocaleString()}`;
    if (elLabel) elLabel.textContent = domiUnidades > 1 ? `Domicilio (×${domiUnidades}):` : 'Domicilio:';
    elTotal.textContent = `$${(totalProductos + valDom).toLocaleString()}`;
    elRow.style.display = tipo === 'domicilio' ? 'flex' : 'none';
}
window.actualizarTotalCheckout = actualizarTotalCheckout;

//Funciónes del checkout del pedido.(datos del cliente)
function abrirCheckout() {
    if (carrito.length === 0) return alert("El carrito está vacío");

    if (_modoReserva) {
        _restaurarModoNormal();
        _modoReserva = false;
    }
    if (_modoTaller) {
        _restaurarModoNormal();
        _modoTaller = false;
    }

    const modal = document.getElementById('modal-checkout');
    modal.style.display = 'flex';
    _renderAcomps(window.ciudadActual || 'bucaramanga');
    actualizarTotalCheckout();

    // IMPORTANTE: El foco automático
    setTimeout(() => {
        document.getElementById('clienteNombre').focus();
    }, 100);
}

const SEDES_RESERVA = new Set(['cabecera', 'cañaveral', 'piedecuesta']);

// Capacidad por franja horaria — cargada desde Supabase (tabla sedes.aforo)
const _CAP_DEFAULT = 30;
let _aforoSedes = null; // null = no cargado aún

async function _getAforo(sede) {
    if (!_aforoSedes) {
        const sb = window._supabase;
        if (sb) {
            const { data } = await sb.from('sedes').select('name, aforo');
            _aforoSedes = Object.fromEntries(
                (data || []).map(s => [s.name.toLowerCase(), s.aforo ?? _CAP_DEFAULT])
            );
        } else {
            _aforoSedes = {};
        }
    }
    return _aforoSedes[sede?.toLowerCase()] ?? _CAP_DEFAULT;
}

// Cache de ocupación: key = "sede_fecha" — se invalida al crear una reserva
const _ocupacionCache = new Map();

// ── TEST: inyectar ocupación mock desde la consola del navegador ──────────────
// Uso: _testReservaOcupacion('2026-10-06')
window._testReservaOcupacion = function(fecha) {
    const mock = {
        '18:00': 10,   // 20% verde
        '18:15': 26,   // 52% naranja
        '18:30': 38,   // 76% naranja
        '18:45': 44,   // 88% rojo
        '19:00': 50,   // 100% lleno
        '19:15': 30,   // 60% naranja
        '19:30': 5,    // 10% verde
    };
    _ocupacionCache.set(`cañaveral_${fecha}`, mock);
    console.log(`[TEST] Mock inyectado para cañaveral_${fecha}`, mock);
};

async function _fetchOcupacionReserva(sede, fecha) {
    const key = `${sede}_${fecha}`;
    if (_ocupacionCache.has(key)) return _ocupacionCache.get(key);
    const sb = window._supabase;
    if (!sb) return {};
    const { data } = await sb
        .from('pedidos_callcenter')
        .select('hora_reserva, cantidad_personas')
        .eq('sede', sede)
        .eq('fecha_reserva', fecha)
        .eq('tipo', 'reserva')
        .neq('estado', 'cancelado');
    const mapa = {};
    for (const r of data || []) {
        if (!r.hora_reserva) continue;
        mapa[r.hora_reserva] = (mapa[r.hora_reserva] || 0) + (r.cantidad_personas || 0);
    }
    _ocupacionCache.set(key, mapa);
    return mapa;
}

function _formatFechaReserva(fechaStr) {
    const [y, m, d] = fechaStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const dias  = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
    const meses = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
    return `${dias[date.getDay()]} ${d} ${meses[m - 1]} ${y}`;
}

function _actualizarInfoDia(sede, fecha, capacidad) {
    const el = document.getElementById('reserva-info-dia');
    if (!el) return;
    if (!sede || !fecha) { el.style.display = 'none'; return; }
    const label = sede.charAt(0).toUpperCase() + sede.slice(1);
    el.textContent = `${label} • ${_formatFechaReserva(fecha)} • Capacidad del día: ${capacidad} personas`;
    el.style.display = 'block';
}

async function _refreshHorasReserva() {
    const sede  = document.querySelector('.sede-toggle .sede-btn.active')?.dataset.sede || '';
    const fecha = document.getElementById('fechaReserva')?.value || '';
    const cap   = await _getAforo(sede);
    _actualizarInfoDia(sede, fecha, cap);
    if (!sede || !fecha) { renderHorariosReserva({}, cap); return; }
    const ocupacion = await _fetchOcupacionReserva(sede, fecha);
    renderHorariosReserva(ocupacion, cap);
}

function _generarSlots(desde, hasta) {
    const slots = [];
    let [h, m] = desde;
    const [hf, mf] = hasta;
    while (h < hf || (h === hf && m <= mf)) {
        const h12 = h > 12 ? h - 12 : h;
        const ampm = h >= 12 ? 'PM' : 'AM';
        const label = `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
        const value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        slots.push({ label, value });
        m += 15;
        if (m >= 60) { m -= 60; h++; }
    }
    return slots;
}

function renderHorariosReserva(ocupacion = {}, capacidad = _CAP_DEFAULT) {
    const grid = document.getElementById('hora-reserva-grid');
    const slotsPrimarios  = _generarSlots([18, 0],  [21, 0]);
    const slotsEarly      = _generarSlots([15, 15], [17, 45]);
    const slotsLate       = _generarSlots([21, 15], [23, 0]);

    function _colorClass(pct) {
        if (pct >= 100) return 'hora-btn--lleno';
        if (pct >= 80)  return 'hora-btn--rojo';
        if (pct >= 50)  return 'hora-btn--naranja';
        if (pct > 0)    return 'hora-btn--verde';
        return ''; // 0% → blanco sin clase
    }

    function crearBotones(slots, ocultos = false) {
        return slots.map(s => {
            const ocupadas = ocupacion[s.value] || 0;
            const pct      = capacidad > 0 ? Math.min(100, Math.round((ocupadas / capacidad) * 100)) : 0;
            const disp     = Math.max(0, capacidad - ocupadas);
            const clase    = _colorClass(pct);
            const lleno    = pct >= 100;
            const dispHtml = lleno
                ? `<span class="hora-btn__disp">Sin sillas</span>`
                : `<span class="hora-btn__disp">Disponible ${disp} sillas</span>`;
            return `
            <button type="button"
                class="hora-btn ${clase}${ocultos ? ' hora-btn--extra' : ''}"
                data-hora="${s.value}"
                ${lleno ? 'disabled' : ''}
                onclick="seleccionarHora(this)">
                <span class="hora-btn__time">${s.label}</span>
                <span class="hora-btn__pers"><span class="hora-btn__dot"></span>${ocupadas} pers.</span>
                ${dispHtml}
            </button>`;
        }).join('');
    }

    // Preservar selección activa si el usuario ya eligió una hora
    const horaActiva = document.getElementById('horaReserva')?.value || '';

    grid.innerHTML = `
        ${crearBotones(slotsPrimarios)}
        <div id="horarios-extra" style="display:none; width:100%;">
            ${crearBotones(slotsEarly)}
            ${crearBotones(slotsLate)}
        </div>
        <button type="button" id="btn-ver-mas-horarios" class="hora-btn-vermas"
            onclick="toggleHorariosExtra()">+ Ver otros horarios ▾</button>
    `;

    // Restaurar clase .active si la hora aún sigue seleccionada
    if (horaActiva) {
        const btn = grid.querySelector(`[data-hora="${horaActiva}"]`);
        if (btn && !btn.disabled) btn.classList.add('active');
        else if (btn?.disabled) document.getElementById('horaReserva').value = '';
    }
}

window.seleccionarHora = function(btn) {
    document.querySelectorAll('.hora-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('horaReserva').value = btn.dataset.hora;
    // Mostrar cantidad de personas al elegir hora (solo en modo reserva)
    if (_modoReserva) {
        const wrap = document.getElementById('reserva-personas-wrap');
        wrap.style.display = 'flex';
        document.getElementById('cantidadPersonas').focus();
    }
};

window.toggleHorariosExtra = function() {
    const extra = document.getElementById('horarios-extra');
    const btn   = document.getElementById('btn-ver-mas-horarios');
    const visible = extra.style.display !== 'none';
    extra.style.display = visible ? 'none' : 'flex';
    btn.textContent = visible ? '+ Ver otros horarios ▾' : '− Ocultar ▴';
};

function renderHorariosTaller() {
    const grid = document.getElementById('hora-taller-grid');
    const slotsPrimarios = _generarSlots([18, 0],  [21, 0]);
    const slotsEarly     = _generarSlots([15, 15], [17, 45]);
    const slotsLate      = _generarSlots([21, 15], [23, 0]);

    function crearBotones(slots, ocultos = false) {
        return slots.map(s => `
            <button type="button"
                class="hora-btn${ocultos ? ' hora-btn--extra' : ''}"
                data-hora="${s.value}"
                onclick="seleccionarHoraTaller(this)">
                ${s.label}
            </button>`).join('');
    }

    grid.innerHTML = `
        ${crearBotones(slotsPrimarios)}
        <div id="horarios-extra-taller" style="display:none;">
            ${crearBotones(slotsEarly)}
            ${crearBotones(slotsLate)}
        </div>
        <button type="button" id="btn-ver-mas-horarios-taller" class="hora-btn-vermas"
            onclick="toggleHorariosExtraTaller()">+ Ver otros horarios ▾</button>
    `;
}

window.seleccionarHoraTaller = function(btn) {
    document.querySelectorAll('#hora-taller-grid .hora-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('horaTaller').value = btn.dataset.hora;
};

window.toggleHorariosExtraTaller = function() {
    const extra = document.getElementById('horarios-extra-taller');
    const btn   = document.getElementById('btn-ver-mas-horarios-taller');
    const visible = extra.style.display !== 'none';
    extra.style.display = visible ? 'none' : 'flex';
    btn.textContent = visible ? '+ Ver otros horarios ▾' : '− Ocultar ▴';
};

window.actualizarTotalKits = function() {
    const kits  = parseInt(document.getElementById('cantidadKits').value, 10) || 0;
    const total = kits * 25000;
    document.getElementById('checkout-total-final').textContent =
        total > 0 ? `$${total.toLocaleString('es-CO')}` : '$0';
};

function abrirModalReserva() {
    limpiarFormularioCheckout();

    // Activar modo reserva: ocultar secciones de pedido, mostrar personas
    document.getElementById('modal-checkout-titulo').textContent = 'NUEVA RESERVA';
    document.getElementById('entrega-toggle-section').style.display = 'none';
    document.getElementById('pago-section').style.display = 'none';
    document.getElementById('acomp-section').style.display = 'none';
    document.getElementById('checkout-total-box').style.display = 'none';
    document.getElementById('personas-section').style.display = 'block';
    document.getElementById('btn-enviar-pedido').style.display = 'none';
    document.getElementById('btn-crear-reserva').style.display = 'block';

    // Progressive disclosure: esperar sede → fecha → hora → personas
    document.getElementById('fechaReserva').disabled = true;
    document.getElementById('reserva-msg-fecha').style.display = 'block';
    document.getElementById('reserva-hora-section').style.display = 'none';
    document.getElementById('reserva-personas-wrap').style.display = 'none';

    // Restringir sedes a las que aplican reservas
    document.querySelectorAll('.sede-toggle .sede-btn').forEach(btn => {
        if (!SEDES_RESERVA.has(btn.dataset.sede)) btn.disabled = true;
    });

    _modoReserva = true;

    const modal = document.getElementById('modal-checkout');
    modal.style.display = 'flex';

    setTimeout(() => {
        document.getElementById('clienteNombre').focus();
    }, 100);
}

async function procesarReservaFinal() {
    const canal     = document.querySelector('.canal-btn.active')?.dataset.canal || '';
    const sede      = document.querySelector('.sede-btn.active')?.dataset.sede   || '';
    const nombre    = document.getElementById('clienteNombre').value.trim();
    const telefono  = document.getElementById('clienteTelefono').value.trim();
    const fecha     = document.getElementById('fechaReserva').value.trim();
    const hora      = document.getElementById('horaReserva').value.trim();
    const personas  = parseInt(document.getElementById('cantidadPersonas').value, 10);
    const obs       = document.getElementById('observaciones').value.trim();

    if (!canal)               return alert('⚠️ Selecciona el canal (WhatsApp o IVR).');
    if (!sede)                return alert('⚠️ Selecciona una sede.');
    if (!nombre)              return alert('⚠️ El nombre del cliente es obligatorio.');
    const telNorm = normalizarTelefono(telefono);
    if (!telNorm)             return alert('⚠️ Por favor validar el número de teléfono.');
    if (!fecha)               return alert('⚠️ La fecha de la reserva es obligatoria.');
    if (!hora)                return alert('⚠️ La hora de la reserva es obligatoria.');
    if (!personas || personas < 1) return alert('⚠️ Ingresa la cantidad de personas (mínimo 1).');

    // Validar cupo disponible en el slot seleccionado
    const _cap        = await _getAforo(sede);
    const _ocupSlot   = (_ocupacionCache.get(`${sede}_${fecha}`) || {})[hora] || 0;
    const _disponibles = Math.max(0, _cap - _ocupSlot);
    if (personas > _disponibles) {
        return alert(`⚠️ Solo quedan ${_disponibles} lugar${_disponibles !== 1 ? 'es' : ''} disponibles en ese horario.`);
    }

    const datos = {
        tipo: 'reserva',
        canal,
        sede,
        nombre,
        telefono: telNorm,
        fechaReserva: fecha,
        horaReserva: hora,
        cantidadPersonas: personas,
        obs,
        impreso: false
    };

    window.mostrarOverlay?.('Creando reserva...');
    try {
        const pedidoId = await window.enviarAFirebase(datos);

        // Invalidar cache de ocupación para que el próximo acceso sea fresco
        _ocupacionCache.delete(`${sede}_${fecha}`);

        cerrarCheckout();
        limpiarFormularioCheckout();

        const asesor = window.asesorActual || 'Asesor';
        const sedeLabel = sede.charAt(0).toUpperCase() + sede.slice(1).toLowerCase();
        window.ocultarOverlay?.(true, { asesor, pedidoId, sede: sedeLabel });

    } catch (error) {
        console.error('Error al crear reserva:', error);
        window.ocultarOverlay?.(false);
        alert('Hubo un error al crear la reserva.');
    }
}




function abrirModalTaller() {
    limpiarFormularioCheckout();
    renderHorariosTaller();

    document.getElementById('modal-checkout-titulo').textContent = '🍕 RESERVA PIZZERITOS';
    document.getElementById('entrega-toggle-section').style.display = 'none';
    document.getElementById('pago-section').style.display = 'none';
    document.getElementById('acomp-section').style.display = 'none';
    document.getElementById('personas-section').style.display = 'none';
    document.getElementById('taller-section').style.display = 'block';
    document.getElementById('btn-enviar-pedido').style.display = 'none';
    document.getElementById('btn-crear-taller').style.display = 'block';

    document.getElementById('checkout-subtotal-row').style.display = 'none';
    document.getElementById('checkout-domicilio-row').style.display = 'none';
    document.getElementById('checkout-total-final').textContent = '$0';

    // Restringir sedes a las que aplican reservas Pizzeritos
    document.querySelectorAll('.sede-toggle .sede-btn').forEach(btn => {
        if (!SEDES_RESERVA.has(btn.dataset.sede)) btn.disabled = true;
    });

    _modoTaller = true;
    document.getElementById('modal-checkout').style.display = 'flex';
    setTimeout(() => document.getElementById('clienteNombre').focus(), 100);
}

async function procesarTallerFinal() {
    const nombre   = document.getElementById('clienteNombre').value.trim();
    const telefono = document.getElementById('clienteTelefono').value.trim();
    const obs      = document.getElementById('observaciones').value.trim();
    const canal    = document.querySelector('.canal-btn.active')?.dataset.canal || 'whatsapp';
    const sede     = document.querySelector('.sede-btn.active')?.dataset.sede   || '';
    const fecha    = document.getElementById('fechaTaller').value.trim();
    const hora     = document.getElementById('horaTaller').value.trim();
    const kits     = parseInt(document.getElementById('cantidadKits').value, 10);

    if (!nombre)           return alert('⚠️ El nombre del cliente es obligatorio.');
    const telNorm = normalizarTelefono(telefono);
    if (!telNorm)          return alert('⚠️ Por favor validar el número de teléfono.');
    if (!sede)             return alert('⚠️ Selecciona una sede.');
    if (!fecha)            return alert('⚠️ La fecha es obligatoria.');
    if (!hora)             return alert('⚠️ La hora es obligatoria.');
    if (!kits || kits < 1) return alert('⚠️ Ingresa la cantidad de kits (mínimo 1).');

    const datos = {
        tipo: 'reserva_pizzeritos',
        canal,
        sede,
        nombre,
        telefono: telNorm,
        fechaReserva: fecha,
        horaReserva:  hora,
        cantidadPersonas: kits,
        obs,
        impreso: false
    };

    window.mostrarOverlay?.('Creando reserva Pizzeritos...');
    try {
        const pedidoId = await window.enviarAFirebase(datos);
        cerrarCheckout();
        limpiarFormularioCheckout();
        const asesor = window.asesorActual || 'Asesor';
        const sedeLabel = sede.charAt(0).toUpperCase() + sede.slice(1).toLowerCase();
        window.ocultarOverlay?.(true, { asesor, pedidoId, sede: sedeLabel });
    } catch (error) {
        console.error('Error al registrar reserva Pizzeritos:', error);
        window.ocultarOverlay?.(false);
        alert('Hubo un error al crear la reserva Pizzeritos.');
    }
}

function _restaurarModoNormal() {
    document.getElementById('modal-checkout-titulo').textContent = 'DATOS CLIENTE';
    document.getElementById('entrega-toggle-section').style.display = '';
    document.getElementById('pago-section').style.display = '';
    document.getElementById('acomp-section').style.display = '';
    document.getElementById('personas-section').style.display = 'none';
    document.getElementById('taller-section').style.display = 'none';
    document.getElementById('checkout-total-box').style.display = '';
    document.getElementById('checkout-subtotal-row').style.display = '';
    document.getElementById('checkout-total-final').textContent = '$0';
    document.getElementById('btn-enviar-pedido').style.display = '';
    document.getElementById('btn-crear-reserva').style.display = 'none';
    document.getElementById('btn-crear-taller').style.display = 'none';
    document.querySelectorAll('.sede-toggle .sede-btn').forEach(btn => { btn.disabled = false; });
}

function limpiarFormularioCheckout() {
    document.getElementById('clienteNombre').value = '';
    const telInput = document.getElementById('clienteTelefono');
    telInput.value = '';
    telInput.style.borderColor = '';
    telInput.style.outlineColor = '';
    document.getElementById('clienteDireccion').value = '';
    document.getElementById('barrioInput').value = '';
    window.setDomiUnidades?.(1);
    document.getElementById('observaciones').value = '';
    document.getElementById('fechaReserva').value = '';
    document.getElementById('horaReserva').value = '';
    document.getElementById('cantidadPersonas').value = '';
    document.getElementById('hora-reserva-grid').innerHTML = '';
    const _infoEl = document.getElementById('reserva-info-dia');
    if (_infoEl) _infoEl.style.display = 'none';
    // Resetear progressive disclosure
    const _fechaEl = document.getElementById('fechaReserva');
    if (_fechaEl) _fechaEl.disabled = true;
    const _msgFecha = document.getElementById('reserva-msg-fecha');
    if (_msgFecha) _msgFecha.style.display = 'block';
    const _horaSection = document.getElementById('reserva-hora-section');
    if (_horaSection) _horaSection.style.display = 'none';
    const _persWrap = document.getElementById('reserva-personas-wrap');
    if (_persWrap) _persWrap.style.display = 'none';
    document.getElementById('fechaTaller').value = '';
    document.getElementById('horaTaller').value = '';
    document.getElementById('cantidadKits').value = '';
    document.getElementById('hora-taller-grid').innerHTML = '';

    document.querySelectorAll('.sede-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.canal-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.entrega-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.pago-btn').forEach(b => b.classList.remove('active'));
    _toppingsCC = new Set();
    document.querySelectorAll('#acomp-pills .acomp-pill').forEach(p => p.classList.remove('active'));
    document.getElementById('direccion-section').style.display = 'none';
    document.getElementById('domicilio-precio').textContent = '';
    const _dc = document.getElementById('dir-chips');
    if (_dc) { _dc.innerHTML = ''; _dc.style.display = 'none'; }
    const _dvl = document.getElementById('dir-ver-link');
    if (_dvl) _dvl.style.display = 'none';

    _restaurarModoNormal();
}

//Cerramos el modal al hacer click por fuera de él.
function cerrarCheckout() {
    const modal = document.getElementById('modal-checkout');
    if (modal) {
        modal.style.display = 'none';
    }
}
// ── Normalización del teléfono ──────────────────────────────────────────────
// Extrae el primer número colombiano válido (3 + 9 dígitos) de cualquier string.
// Funciona con: 573183312050 / 53183312050 / +57 318-331 2050 / 3183312050
function normalizarTelefono(raw) {
    const digits = String(raw).replace(/\D/g, '');
    const match  = digits.match(/3\d{9}/);
    return match ? match[0] : null;
}

document.getElementById('clienteTelefono').addEventListener('input', function () {
    // Solo dígitos, máx 12 caracteres (prefijo + número)
    this.value = this.value.replace(/\D/g, '').slice(0, 12);

    const norm  = normalizarTelefono(this.value);
    const vacio = this.value.length === 0;
    this.style.borderColor  = vacio ? '' : norm ? 'var(--color-primario)' : '#e53e3e';
    this.style.outlineColor = vacio ? '' : norm ? 'var(--color-primario)' : '#e53e3e';
});

// ── Listeners para ocupación de reservas ─────────────────────────────────────
// Al cambiar la fecha: mostrar grilla y cargar ocupación real
document.getElementById('fechaReserva').addEventListener('change', () => {
    if (!_modoReserva) return;
    // Mostrar sección de horas y ocultar personas hasta que elija slot
    document.getElementById('reserva-hora-section').style.display = 'block';
    document.getElementById('reserva-personas-wrap').style.display = 'none';
    document.getElementById('horaReserva').value = '';
    _refreshHorasReserva();
});

// Al cambiar de sede estando en modo reserva: habilitar fecha y refrescar grilla
document.addEventListener('click', (e) => {
    const btn = e.target.closest('.sede-toggle .sede-btn');
    if (!btn || !_modoReserva) return;
    setTimeout(() => {
        // Habilitar fecha y quitar mensaje guía
        const fechaInput = document.getElementById('fechaReserva');
        fechaInput.disabled = false;
        document.getElementById('reserva-msg-fecha').style.display = 'none';
        // Si ya había una fecha elegida, refrescar disponibilidad
        if (fechaInput.value) {
            _refreshHorasReserva();
        } else {
            // Ocultar grilla hasta que elija fecha
            document.getElementById('reserva-hora-section').style.display = 'none';
            document.getElementById('reserva-personas-wrap').style.display = 'none';
            document.getElementById('horaReserva').value = '';
            _actualizarInfoDia('', '', 0);
        }
        fechaInput.focus();
    }, 0);
});

// Solo cerramos si el mousedown Y el click terminaron sobre el overlay (no al arrastrar desde un input)
let _checkoutMousedownTarget = null;
const _modalCheckout = document.getElementById('modal-checkout');
_modalCheckout.addEventListener('mousedown', (e) => { _checkoutMousedownTarget = e.target; });
_modalCheckout.addEventListener('click', (e) => {
    if (e.target === _modalCheckout && _checkoutMousedownTarget === _modalCheckout) {
        if (_modoReserva) {
            limpiarFormularioCheckout();
            _modoReserva = false;
        }
        if (_modoTaller) {
            limpiarFormularioCheckout();
            _modoTaller = false;
        }
        cerrarCheckout();
    }
    _checkoutMousedownTarget = null;
});



//función para realizar el proceso del pago y capturar toda la información necesaria.
// Agregamos 'async' para poder esperar la respuesta de Firebase
async function procesarPedidoFinal() {
    const datos = {
        telefono: document.getElementById('clienteTelefono').value,
        nombre: document.getElementById('clienteNombre').value,
        direccion: document.getElementById('clienteDireccion').value,
        pago: document.querySelector('.pago-btn.active')?.dataset.pago || '',
        obs: document.getElementById('observaciones').value.trim(),
        acompanamientos: _toppingsCC.size ? [..._toppingsCC].join(', ') : null,
        sede: document.querySelector('.sede-btn.active')?.dataset.sede || '',
        canal: document.querySelector('.canal-btn.active')?.dataset.canal || '',
        productos: carrito
            .filter(item => !item.pizzaId && !item.esObsequio3x2)
            .map(item => {
                const prod = { nombre: item.nombre, precio: item.precio, qty: item.qty };
                if (item.obs?.trim()) prod.obs = item.obs.trim();
                const adiciones = carrito
                    .filter(a => a.pizzaId === item.id)
                    .map(a => {
                        const ad = { nombre: a.nombre, precio: a.precio, qty: a.qty };
                        if (a.alcance) { ad.alcance = a.alcance; ad.saborObjetivo = a.saborObjetivo ?? null; }
                        return ad;
                    });
                if (adiciones.length > 0) prod.adiciones = adiciones;
                return prod;
            }),
        total: carrito.reduce((sum, item) => sum + item.precio * item.qty, 0),
        impreso: false
    };

    // Anteponer etiqueta de promo si hay una en el carrito (fuente: items del carrito, nunca localStorage)
    if (carrito.some(i => i.esPromo3x2)) {
        const obsequios = carrito.filter(i => i.esObsequio3x2);
        const label = 'PROMO 3X2 - ' + obsequios.map((o, i) => {
            let txt = `Obs #${i + 1} ${o.nombreObsequio}${o.tamanoObsequio ? ` (${o.tamanoObsequio})` : ''}`;
            if (o.obs?.trim()) txt += `: ${o.obs.trim()}`;
            return txt;
        }).join(' | ');
        datos.obs = datos.obs.trim() ? `${label} — ${datos.obs.trim()}` : label;
    } else if (carrito.some(i => i.esPromo65k)) {
        const label = 'PROMO 65K';
        datos.obs = datos.obs.trim() ? `${label} — ${datos.obs.trim()}` : label;
    } else if (carrito.some(i => i.esPromoLasEsp && i.promoVariante === 'ctg')) {
        const item = carrito.find(i => i.esPromoLasEsp && i.promoVariante === 'ctg');
        const label = item?.promoCategoria ? `PROMO 42.9K - ${item.promoCategoria}` : 'PROMO 42.9K';
        datos.obs = datos.obs.trim() ? `${label} — ${datos.obs.trim()}` : label;
    } else if (carrito.some(i => i.esPromoLasEsp)) {
        const item = carrito.find(i => i.esPromoLasEsp);
        const label = item?.promoCategoria ? `PROMO 48K - ${item.promoCategoria}` : 'PROMO 48K';
        datos.obs = datos.obs.trim() ? `${label} — ${datos.obs.trim()}` : label;
    } else if (carrito.some(i => i.esPromo2x1Ctg)) {
        const obsequio = carrito.find(i => i.esObsequio2x1Ctg);
        const label = obsequio?.tamanoObsequio ? `PROMO 2X1 - ${obsequio.tamanoObsequio}` : 'PROMO 2X1';
        datos.obs = datos.obs.trim() ? `${label} — ${datos.obs.trim()}` : label;
    } else if (carrito.some(i => i.esPromoPepperoni)) {
        const label = 'PROMO PEPPERONI 28K';
        datos.obs = datos.obs.trim() ? `${label} — ${datos.obs.trim()}` : label;
    } else if (carrito.some(i => i.esPromoKit)) {
        const label = 'KIT PIZZERITOS 25K';
        datos.obs = datos.obs.trim() ? `${label} — ${datos.obs.trim()}` : label;
    } else if (carrito.some(i => i.esPromoBerrionda)) {
        const label = 'PROMO BERRIONDA 35K';
        datos.obs = datos.obs.trim() ? `${label} — ${datos.obs.trim()}` : label;
    } else if (carrito.some(i => i.esPromoPizzetaCarb)) {
        const label = 'PROMO DUELO DE SABORES 19.9K - SOLO ÚNICO';
        datos.obs = datos.obs.trim() ? `${label} — ${datos.obs.trim()}` : label;
    }

    // Domicilio (no suma al total)
    const tipoEntrega = document.querySelector('.entrega-btn.active')?.dataset.tipo || '';
    if (tipoEntrega === 'recoger') {
        datos.domicilio = { tipo: 'recoger', valor: 0 };
    } else {
        const barrioVal = document.getElementById('barrioInput')?.value?.trim() || '';
        if (barrioVal && window.domicilios) {
            const domiU    = window._domiUnidades || 1;
            const valorDom = (window.domicilios[datos.sede]?.[barrioVal] || 0) * domiU;
            datos.domicilio = { barrio: barrioVal, valor: valorDom, ...(domiU > 1 && { unidades: domiU }) };
        }
    }

    // Validación
    if (!datos.canal) return alert("⚠️ Selecciona el canal (WhatsApp o IVR).");
    if (!datos.sede) return alert("⚠️ Selecciona una sede antes de enviar.");
    if (!tipoEntrega) return alert("⚠️ Selecciona el tipo de entrega (Domicilio o Recoger en tienda).");
    if (!datos.pago) return alert("⚠️ Selecciona el método de pago.");
    if (!datos.nombre) return alert("⚠️ El nombre del cliente es obligatorio.");
    const telNorm = normalizarTelefono(datos.telefono);
    if (!telNorm) return alert("⚠️ Por favor validar el número de teléfono.");
    datos.telefono = telNorm;
    const esDomicilio = tipoEntrega !== 'recoger';
    if (esDomicilio && !datos.direccion) {
        return alert("⚠️ Ingresa la dirección del cliente.");
    }
    const barrioVisible = document.getElementById('barrio-field')?.style.display !== 'none';
    const barrioVal     = document.getElementById('barrioInput')?.value?.trim() || '';
    if (esDomicilio && barrioVisible && !barrioVal) {
        return alert("⚠️ Selecciona el barrio para calcular el domicilio.");
    }

    window.mostrarOverlay?.('Enviando pedido...');
    try {
        const pedidoId = await window.enviarAFirebase(datos);
        console.log("Pedido guardado con éxito. ID:", pedidoId);

        cerrarCheckout();
        limpiarFormularioCheckout();
        carrito = [];
        localStorage.removeItem('dp_promo65k_obs');
        localStorage.removeItem('dp_promo3x2_obs');
        localStorage.removeItem('dp_promoLasEsp_obs');
        localStorage.removeItem('dp_promoLasEspCtg_obs');
        localStorage.removeItem('dp_promo2x1Ctg_obs');
        localStorage.removeItem('dp_promoPepperoni_obs');
        localStorage.removeItem('dp_promoKit_obs');
        _limpiarFiltro2x1Ctg();
        actualizarComanda();

        const asesor = window.asesorActual || 'Asesor';
        const sede   = datos.sede.charAt(0).toUpperCase() + datos.sede.slice(1).toLowerCase();
        window.ocultarOverlay?.(true, { asesor, pedidoId, sede });

    } catch (error) {
        console.error("Error:", error);
        window.ocultarOverlay?.(false);
        alert("Hubo un error al enviar el pedido.");
    }
}

// Ahora recibe el 'pedidoId' de Firebase
function confirmarImpresion(datos, pedidoId) {
    const container = document.getElementById('orderItems');
    
    // 1. Evitar duplicados
    const seccionesPrevias = container.querySelectorAll('.info-cliente-ticket');
    seccionesPrevias.forEach(s => s.remove());

    // 2. Usamos los últimos 5 caracteres del ID de Firebase como número de pedido
    // Esto es mucho más profesional que un número aleatorio
    const nPedido = pedidoId;

    // 3. Crear el HTML (He actualizado el nombre a MOLLE PIZZA si es el caso)
    const infoHtml = `
        <div class="info-cliente-ticket" style="font-family: 'Courier New', monospace; color: black;">
            <h2 style="text-align:center; margin:0; font-size: 16pt;">DRIVE PIZZA</h2>
            <p style="text-align:center; margin:5px 0; font-size: 12pt;">${datos.sede.toUpperCase()}</p>
            
            <div style="border: 3px solid black; text-align: center; padding: 10px; margin: 10px 0;">
                <span style="display: block; font-size: 14pt; font-weight: bold;">PEDIDO N°</span>
                <span style="display: block; font-size: 32pt; font-weight: 900;">#${nPedido}</span>
            </div>

            <div style="border-top: 1px dashed black; margin: 10px 0;"></div>
            
            <p style="margin: 4px 0;"><strong>CLIENTE:</strong> ${datos.nombre}</p>
            <p style="margin: 4px 0;"><strong>TEL:</strong> ${datos.telefono}</p>
            <p style="margin: 4px 0;"><strong>DIR:</strong> ${datos.direccion}</p>
            <p style="margin: 4px 0;"><strong>PAGO:</strong> ${datos.pago}</p>
            ${datos.obs ? `<p style="margin: 4px 0;"><strong>OBS:</strong> ${datos.obs}</p>` : ''}
            
            <div style="border-top: 1px solid black; margin: 10px 0;"></div>
            <p style="text-align:center; font-weight:bold; margin-bottom: 10px;">DETALLE DEL PEDIDO</p>
        </div>
    `;
    
    container.insertAdjacentHTML('afterbegin', infoHtml);
    alert(`Pedido #${pedidoId} enviado correctamente a la sede ${datos.sede.toUpperCase()}`);
    carrito = [];
    actualizarComanda();
}
// ── MODAL DE ADICIONES / BORDES VINCULADO A UNA PIZZA ────────────
function abrirAdicionesModal(itemId, tamanoRaw) {
    const itemPadre = carrito.find(i => i.id === itemId);
    if (!itemPadre) return;

    const modal        = document.getElementById('modal-seleccion');
    const titulo       = document.getElementById('modal-titulo');
    const gridOpciones = document.getElementById('opciones-tamano');
    const modalContent = modal.querySelector('.modal-content');

    modalContent.classList.add('modal-sabor2');
    gridOpciones.className = 'opciones-grid opciones-adiciones';

    const nombreLower     = itemPadre.nombre?.toLowerCase() || '';
    const esCalzoneGrande = nombreLower.includes('calzone') && itemPadre.nombre.includes('(Grande)');
    const esStromboli     = nombreLower.includes('stromboli');
    const multiplicador   = (esCalzoneGrande || esStromboli) ? 2 : 1;
    const _ciudadAdic = (localStorage.getItem('cc_ciudad') || 'bucaramanga').toLowerCase();
    const _sedeAdic   = document.querySelector('.sede-btn.active')?.dataset.sede || '';

    const adiciones = (menuData["Adiciones"] || []).filter(a => a.opciones[tamanoRaw] !== undefined);
    const bordes    = itemPadre.esEstofada
        ? []
        : (menuData["Bordes"] || []).filter(b => b.opciones[tamanoRaw] !== undefined);

    const _conteo = (nombre) =>
        carrito.filter(c => c.pizzaId === itemId && (c.nombre === nombre || c.nombre.startsWith(nombre + ' —'))).length;

    // ── Vista 1: Selector de adición / borde ────────────────────────────────
    function mostrarVistaSelector() {
        titulo.innerHTML = `⊕ Adición<br>
            <small style="font-size:1.3rem;color:#666;font-weight:normal;">${itemPadre.nombre}</small>`;

        if (adiciones.length === 0 && bordes.length === 0) {
            gridOpciones.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No hay adiciones disponibles para este tamaño.</p>';
            modal.style.display = 'flex';
            return;
        }

        const renderBtn = (prod, esBorde) => {
            const opEfectivas = _resolverOpciones(prod, prod.opciones, _ciudadAdic, _sedeAdic);
            const precio  = opEfectivas[tamanoRaw] * multiplicador;
            const conteo  = _conteo(prod.nombre);
            const claseEx = esBorde ? ' btn-adicion--borde' : '';
            return `<button class="btn-adicion${claseEx}${conteo > 0 ? ' adicion-agregada' : ''}"
                        data-nombre="${prod.nombre}" data-precio="${precio}">
                <span class="adicion-nombre">${prod.nombre}</span>
                <span class="adicion-precio">$${precio.toLocaleString()}</span>
                ${conteo > 0 ? `<span class="adicion-badge">${conteo}</span>` : ''}
            </button>`;
        };

        gridOpciones.innerHTML = `
            <div class="adicion-section-title">Adiciones</div>
            ${adiciones.map(a => renderBtn(a, false)).join('')}
            ${bordes.length > 0 ? `
                <div class="adicion-section-title">Bordes</div>
                ${bordes.map(b => renderBtn(b, true)).join('')}
            ` : ''}
            <button class="btn-listo-adiciones" id="btn-listo-adic">✓ Listo</button>
        `;

        document.getElementById('btn-listo-adic').addEventListener('click', cerrarModal);

        // Adiciones → Vista 2 solo para pizzas no-porción; porción y demás productos → Completa directo
        gridOpciones.querySelectorAll('.btn-adicion:not(.btn-adicion--borde)').forEach(btn => {
            btn.addEventListener('click', () => {
                if (itemPadre.esPizza && tamanoRaw !== 'Porción') {
                    mostrarVistaAlcance(btn.dataset.nombre, Number(btn.dataset.precio));
                } else {
                    carrito.push({
                        id:            Date.now(),
                        nombre:        btn.dataset.nombre,
                        precio:        Number(btn.dataset.precio),
                        qty:           1,
                        pizzaId:       itemId,
                        alcance:       'completa',
                        saborObjetivo: null,
                        precioBase:    Number(btn.dataset.precio),
                    });
                    actualizarComanda();
                    mostrarVistaSelector();
                }
            });
        });

        // Bordes → agregar directo (solo completo, aplica solo a pizzas no estofadas)
        gridOpciones.querySelectorAll('.btn-adicion--borde').forEach(btn => {
            btn.addEventListener('click', () => {
                carrito.push({
                    id:            Date.now(),
                    nombre:        btn.dataset.nombre,
                    precio:        Number(btn.dataset.precio),
                    qty:           1,
                    pizzaId:       itemId,
                    alcance:       'completa',
                    saborObjetivo: null,
                    precioBase:    Number(btn.dataset.precio),
                });
                actualizarComanda();
                mostrarVistaSelector();
            });
        });
    }

    // ── Vista 2: Completa o Media/Mitad (solo adiciones) ────────────────────
    function mostrarVistaAlcance(nombreAdicion, precioCompleta) {
        const precioMedia = Math.round(precioCompleta / 2);
        const sabores     = itemPadre.sabores || null; // [s1, s2] para pizza ½+½
        const sinMedia    = tamanoRaw === 'Porción' || tamanoRaw === 'Pizzeta';

        titulo.innerHTML = `⊕ ${nombreAdicion}<br>
            <small style="font-size:1.3rem;color:#666;font-weight:normal;">${itemPadre.nombre}</small>`;

        const botonesMedia = sabores
            ? `<button class="btn-tamano btn-alcance-pick" data-alcance="mitad1" data-precio="${precioMedia}">
                   Mitad ${sabores[0]}<br><strong>$${precioMedia.toLocaleString()}</strong>
               </button>
               <button class="btn-tamano btn-alcance-pick" data-alcance="mitad2" data-precio="${precioMedia}">
                   Mitad ${sabores[1]}<br><strong>$${precioMedia.toLocaleString()}</strong>
               </button>`
            : `<button class="btn-tamano btn-alcance-pick" data-alcance="media" data-precio="${precioMedia}">
                   Media<br><strong>$${precioMedia.toLocaleString()}</strong>
               </button>`;

        gridOpciones.innerHTML = `
            <button class="btn-tamano btn-alcance-pick" data-alcance="completa" data-precio="${precioCompleta}">
                Completa<br><strong>$${precioCompleta.toLocaleString()}</strong>
            </button>
            ${/* sinMedia=true en Porción y Pizzeta — no tienen opción Media */ sinMedia ? '' : botonesMedia}
            <button id="btn-volver-adic"
                style="grid-column:1/-1;background:none;border:none;color:#999;font-size:1.2rem;cursor:pointer;padding:6px;margin-top:4px;">← Volver</button>
        `;

        document.getElementById('btn-volver-adic').addEventListener('click', mostrarVistaSelector);

        gridOpciones.querySelectorAll('.btn-alcance-pick').forEach(btn => {
            btn.addEventListener('click', () => {
                const alcance = btn.dataset.alcance;
                const etiqAlcance = alcance === 'completa' ? 'Completa'
                    : alcance === 'mitad1' ? `Mitad ${sabores[0]}`
                    : alcance === 'mitad2' ? `Mitad ${sabores[1]}`
                    : 'Media';
                carrito.push({
                    id:            Date.now(),
                    nombre:        `${nombreAdicion} — ${etiqAlcance}`,
                    precio:        Number(btn.dataset.precio),
                    qty:           1,
                    pizzaId:       itemId,
                    alcance:       btn.dataset.alcance,
                    saborObjetivo: null,
                    precioBase:    precioCompleta,
                });
                actualizarComanda();
                mostrarVistaSelector();
            });
        });
    }

    mostrarVistaSelector();
    modal.style.display = 'flex';
}

// ── CONSULTA DE DOMICILIOS ────────────────────────────────────────────────
let _consultaSede = null;

document.getElementById('btn-consulta-domicilio').addEventListener('click', () => {
    document.getElementById('modal-domicilios').style.display = 'flex';
    document.getElementById('domicilio-buscador').value = '';
    document.getElementById('domicilio-resultados').innerHTML =
        '<p style="text-align:center;color:#aaa;padding:20px;margin:0;">Selecciona una sede para comenzar</p>';
    _consultaSede = null;
    document.querySelectorAll('#domicilio-sede-toggle .sede-btn').forEach(b => b.classList.remove('active'));
});

document.getElementById('domicilio-sede-toggle').addEventListener('click', async e => {
    const btn = e.target.closest('.sede-btn');
    if (!btn) return;
    document.querySelectorAll('#domicilio-sede-toggle .sede-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    _consultaSede = btn.dataset.sede;

    // Siempre recargar por sede (evita límite 1000 filas de cargarTodosBarrios)
    if (typeof window.cargarBarriosSede === 'function') {
        document.getElementById('domicilio-resultados').innerHTML =
            '<p style="text-align:center;color:#aaa;padding:20px;margin:0;">Cargando...</p>';
        try {
            const data = await window.cargarBarriosSede(_consultaSede);
            if (!window.domicilios) window.domicilios = {};
            window.domicilios[_consultaSede] = Object.fromEntries(data.map(r => [r.barrio, r.valor]));
        } catch {}
    }
    filtrarConsultaDomicilio();
    document.getElementById('domicilio-buscador').focus();
});

window.filtrarConsultaDomicilio = function() {
    const contenedor = document.getElementById('domicilio-resultados');
    if (!_consultaSede) return;

    const q       = document.getElementById('domicilio-buscador').value.toLowerCase().trim();
    const barrios = window.domicilios?.[_consultaSede] || {};
    const entradas = Object.entries(barrios).filter(([nombre]) =>
        !q || nombre.toLowerCase().includes(q)
    );

    if (entradas.length === 0) {
        contenedor.innerHTML = `
            <p style="text-align:center;padding:20px;margin:0;color:#e74c3c;font-weight:600;">
                ⚠️ Barrio no encontrado — verificar con la pizzería valor domi
            </p>`;
        return;
    }

    contenedor.innerHTML = entradas.map(([nombre, valor]) => `
        <div style="display:flex;justify-content:space-between;align-items:center;
                    padding:10px 14px;border-bottom:1px solid #f0f0f0;">
            <span style="font-size:14px;">${nombre}</span>
            <span style="font-weight:700;color:#27ae60;white-space:nowrap;margin-left:12px;">
                $${valor.toLocaleString('es-CO')}
            </span>
        </div>
    `).join('');
};

window.cerrarConsultaDomicilio = function() {
    document.getElementById('modal-domicilios').style.display = 'none';
};

document.getElementById('modal-domicilios').addEventListener('click', e => {
    if (e.target === document.getElementById('modal-domicilios')) cerrarConsultaDomicilio();
});

// ── PROMO 65K ──────────────────────────────────────────────────────────────
let _promo65kState = null;

window.abrirPromo65k = function () {
    _promo65kState = { step: 1, pizza: null, mezcla: false, sabor1: null, tipo: null, gaseosa: null };
    _p65kAbrirModal();
};

function _p65kAbrirModal() {
    const modal        = document.getElementById('modal-seleccion');
    const titulo       = document.getElementById('modal-titulo');
    const gridOpciones = document.getElementById('opciones-tamano');
    modal.querySelector('.modal-content').classList.add('modal-sabor2');

    const stepBar = (activo) => `
        <span style="color:${activo === 1 ? 'var(--color-primario)' : '#555'};font-weight:${activo === 1 ? '900' : 'normal'};">1. Pizza Grande</span>
        <span style="color:#ddd;margin:0 5px;">›</span>
        <span style="color:${activo === 2 ? 'var(--color-primario)' : '#ccc'};font-weight:${activo === 2 ? '900' : 'normal'};">2. Gaseosa 1.5 lts</span>`;

    if (_promo65kState.step === 1) {
        titulo.innerHTML = `
            <div style="font-size:1.15rem;margin-bottom:6px;">${stepBar(1)}</div>
            <small id="p65k-subtitulo" style="font-size:1.3rem;color:#666;font-weight:normal;">Elige el sabor de la pizza</small>`;

        gridOpciones.className = 'opciones-grid opciones-sabores';
        gridOpciones.innerHTML = `
            <div class="busqueda-sabor2-wrapper p65k-search-row">
                <input type="text" id="buscar-p65k"
                    placeholder="🔍 Buscar pizza..."
                    oninput="_p65kFiltrarPizzas(this.value)"
                    autocomplete="off">
                <button id="btn-p65k-mezcla" class="btn-mitad btn-mitad--p65k" onclick="_p65kToggleMezcla()" title="Combinar ½+½">
                    <span class="btn-mitad-disc"></span>
                </button>
            </div>
            <div id="p65k-pizza-grid" class="sabores2-grid"></div>`;

        _p65kRenderPizzas('');
        modal.style.display = 'flex';
        setTimeout(() => document.getElementById('buscar-p65k')?.focus(), 100);

    } else if (_promo65kState.step === 2) {
        titulo.innerHTML = `
            <div style="font-size:1.15rem;margin-bottom:6px;">${stepBar(2)}</div>
            <small style="font-size:1.3rem;color:#666;font-weight:normal;">Elige el sabor de la gaseosa · Pizza <strong>${_promo65kState.pizza}</strong></small>`;

        const sabores = Object.keys(preciosBebidas.gaseosa1500ml);
        gridOpciones.className = 'opciones-grid';
        gridOpciones.innerHTML = sabores.map(s =>
            `<button class="btn-tamano" onclick="_p65kSelGaseosa('${s}')">${s}</button>`
        ).join('');
        modal.style.display = 'flex';
    }
}

function _p65kRenderPizzas(q) {
    const clasicas = (menuData["Pizzas Clásicas"] || []).map(p => ({ nombre: p.nombre, tipo: 'Clásica' }));
    const tipicas  = (menuData["Pizzas Típicas"]  || []).map(p => ({ nombre: p.nombre, tipo: 'Típica' }));
    let todas = [...clasicas, ...tipicas];

    // En modo mezcla con sabor1 ya elegido: excluir solo el sabor ya elegido
    if (_promo65kState.mezcla && _promo65kState.sabor1) {
        todas = todas.filter(p => p.nombre !== _promo65kState.sabor1);
    }

    const filtradas = q ? todas.filter(p => p.nombre.toLowerCase().includes(q.toLowerCase())) : todas;
    const grid = document.getElementById('p65k-pizza-grid');
    if (!grid) return;

    // Actualizar subtítulo
    const sub = document.getElementById('p65k-subtitulo');
    if (sub) {
        if (_promo65kState.mezcla && _promo65kState.sabor1) {
            sub.textContent = 'Elige la segunda mitad de la pizza';
        } else if (_promo65kState.mezcla) {
            sub.textContent = 'Elige la primera mitad de la pizza';
        } else {
            sub.textContent = 'Elige el sabor de la pizza';
        }
    }

    // Estado visual del botón combinar
    const btnMezcla = document.getElementById('btn-p65k-mezcla');
    if (btnMezcla) btnMezcla.classList.toggle('activo', _promo65kState.mezcla);

    // Banner primera mitad ya elegida
    let bannerHTML = '';
    if (_promo65kState.mezcla && _promo65kState.sabor1) {
        bannerHTML = `<div class="p65k-sabor1-banner">
            <span class="p65k-sabor1-texto">½ <strong>${_promo65kState.sabor1}</strong> + ½ …</span>
            <button class="p65k-sabor1-quitar" onclick="_p65kQuitarSabor1()">✕ Cambiar</button>
        </div>`;
    }

    grid.innerHTML = bannerHTML + (filtradas.length === 0
        ? '<p style="text-align:center;color:#999;padding:20px;">No se encontraron pizzas.</p>'
        : filtradas.map(p => `
            <button class="btn-sabor2" onclick="_p65kSelPizza('${p.nombre.replace(/'/g, "\\'")}', '${p.tipo}')">
                <span class="sabor2-nombre">${p.nombre}</span>
                <span class="sabor2-precio">${p.tipo}</span>
            </button>`).join(''));
}

window._p65kFiltrarPizzas = function (q) { _p65kRenderPizzas(q); };

window._p65kToggleMezcla = function () {
    _promo65kState.mezcla = !_promo65kState.mezcla;
    _promo65kState.sabor1 = null;
    _promo65kState.tipo   = null;
    const inp = document.getElementById('buscar-p65k');
    if (inp) inp.value = '';
    _p65kRenderPizzas('');
};

window._p65kQuitarSabor1 = function () {
    _promo65kState.sabor1 = null;
    _promo65kState.tipo   = null;
    const inp = document.getElementById('buscar-p65k');
    if (inp) inp.value = '';
    _p65kRenderPizzas('');
};

window._p65kSelPizza = function (sabor, tipo) {
    if (_promo65kState.mezcla) {
        if (!_promo65kState.sabor1) {
            // Primera mitad elegida — filtrar grid a mismo tipo
            _promo65kState.sabor1 = sabor;
            _promo65kState.tipo   = tipo;
            const inp = document.getElementById('buscar-p65k');
            if (inp) inp.value = '';
            _p65kRenderPizzas('');
        } else {
            // Segunda mitad elegida → combinar y avanzar
            _promo65kState.pizza = `${_promo65kState.sabor1} y mitad ${sabor}`;
            _promo65kState.step  = 2;
            _p65kAbrirModal();
        }
    } else {
        _promo65kState.pizza = sabor;
        _promo65kState.step  = 2;
        _p65kAbrirModal();
    }
};

window._p65kSelGaseosa = function (sabor) {
    _promo65kState.gaseosa = sabor;
    _p65kFinalizarCarrito();
};

function _p65kFinalizarCarrito() {
    const now = Date.now();
    carrito.push({
        id: now,
        nombre: `Pizza Grande ${_promo65kState.pizza}`,
        precio: 65000,
        qty: 1,
        esPromo65k: true,
        promoId65k: now,
        esAdicionable: true,
        tamanoRaw: 'Grande',
    });
    carrito.push({
        id: now + 1,
        nombre: `Gaseosa 1.5 lts ${_promo65kState.gaseosa}`,
        precio: 0,
        qty: 1,
        esPromo65k: true,
        esGaseosa65k: true,
        promoId65k: now
    });
    localStorage.setItem('dp_promo65k_obs', 'PROMO 65K');
    _aplicarFiltroSedes();
    cerrarModal();
    actualizarComanda();
}

// ── PROMO 3×2 ──────────────────────────────────────────────────────────────

function getProductosPromo3x2() {
    const grupos = {};

    // Pizzas (sin Pizzetas Premium)
    const llavesPizzas = ["Pizzas Super Estofadas", "Pizzas Estofadas", "Pizzas Especiales", "Pizzas Clásicas", "Pizzas Típicas"];
    grupos["Pizzas"] = [];
    llavesPizzas.forEach(key => {
        (menuData[key] || []).forEach(p => grupos["Pizzas"].push({ ...p, esPizza: true, categoriaPromo: "Pizzas" }));
    });

    // Calzones (clásicos + especiales, derivados de sabores de pizza)
    grupos["Calzones"] = [];
    (menuData["Pizzas Clásicas"] || []).forEach(p => grupos["Calzones"].push({
        ...p, nombre: `Calzone ${p.nombre}`, opciones: preciosCalzones.calzoneClasico, categoriaPromo: "Calzones"
    }));
    ["Pizzas Super Estofadas", "Pizzas Estofadas", "Pizzas Típicas", "Pizzas Especiales"].forEach(key => {
        (menuData[key] || []).forEach(p => grupos["Calzones"].push({
            ...p, nombre: `Calzone ${p.nombre}`, opciones: preciosCalzones.calzoneEspecial, categoriaPromo: "Calzones"
        }));
    });

    // Stromboli (clásico + especial, derivados de sabores de pizza)
    grupos["Stromboli"] = [];
    (menuData["Pizzas Clásicas"] || []).forEach(p => grupos["Stromboli"].push({
        ...p, nombre: `Stromboli ${p.nombre}`, opciones: preciosStromboli.stromboliClasico, categoriaPromo: "Stromboli"
    }));
    ["Pizzas Super Estofadas", "Pizzas Estofadas", "Pizzas Típicas", "Pizzas Especiales"].forEach(key => {
        (menuData[key] || []).forEach(p => grupos["Stromboli"].push({
            ...p, nombre: `Stromboli ${p.nombre}`, opciones: preciosStromboli.stromboliEspecial, categoriaPromo: "Stromboli"
        }));
    });

    // Categorías directas de menuData
    grupos["Lasañas"]     = (menuData["Lasañas"]     || []).map(p => ({ ...p, categoriaPromo: "Lasañas" }));
    grupos["Pastas"]      = (menuData["Pastas"]      || []).map(p => ({ ...p, categoriaPromo: "Pastas" }));
    grupos["Maicitos"]    = (menuData["Maicitos"]    || []).map(p => ({ ...p, categoriaPromo: "Maicitos" }));
    grupos["Hamburguesas"]= (menuData["Hamburguesas"]|| []).map(p => ({ ...p, categoriaPromo: "Hamburguesas" }));
    grupos["Sandwiches"]  = (menuData["Sandwiches"]  || []).map(p => ({ ...p, categoriaPromo: "Sandwiches" }));
    grupos["Ensaladas"]   = (menuData["Ensaladas"]   || []).map(p => ({ ...p, categoriaPromo: "Ensaladas" }));

    return grupos;
}

let _promo3x2State = null;

function abrirPromo3x2() {
    //if (new Date().getDay() !== 2) return;
    _promo3x2State = { step: 0 };
    _promo3x2AbrirModal();
}

// Categorías que pueden mezclarse entre sí en la promo 3x2
const PROMO3X2_CATEGORIAS_COMPATIBLES = {
    'Lasañas': ['Lasañas'],
    'Pastas':  ['Pastas'],
};

// Productos permitidos como obsequio por categoría en la promo 3x2
const PROMO3X2_OBSEQUIO_PIZZAS    = ["Hawaiana", "Tres Carnes"];
const PROMO3X2_OBSEQUIO_ENSALADAS = ["Ensalada Cesar"];
const PROMO3X2_OBSEQUIO_LASAÑAS   = ["Lasaña Sencilla"];
const PROMO3X2_OBSEQUIO_CALZONES  = ["Calzone Hawaiana", "Calzone Tres Carnes"];
const PROMO3X2_PASTAS_EXCLUIDAS        = ["Pasta Carbonara", "Pasta Pesto Camaron", "Pasta Matriziana", "Pasta Marinera", "Pasta Alfredo",
                                          "Macaroni Sencillo", "Macaroni Mixto", "Macaroni Remix",
                                          "Fetuccine sencillo", "Fetuccine mixto", "Fetuccine remix"];
const PROMO3X2_OBSEQUIO_PASTAS         = ["Pasta Spaguetti Sencillo"];
const PROMO3X2_OBSEQUIO_HAMBURGUESAS   = ["hamburguesa Clasica"];
const PROMO3X2_OBSEQUIO_SANDWICHES     = ["Sandwiche Jamon"];

function _promo3x2GetFlat(tamanoFijo, soloCategoria) {
    const esObsequio = _promo3x2State?.step === 3;
    let todos = [];
    const categoriasPermitidas = soloCategoria
        ? (PROMO3X2_CATEGORIAS_COMPATIBLES[soloCategoria] || [soloCategoria])
        : null;
    Object.entries(getProductosPromo3x2()).forEach(([cat, prods]) => {
        if (categoriasPermitidas && !categoriasPermitidas.includes(cat)) return;
        // Ignorar filtro de tamaño cuando las variantes son incompatibles entre tipos
        const ignorarTamano = cat === "Lasañas" || cat === "Pastas" || cat === "Hamburguesas" || cat === "Sandwiches";
        let filtrados = (tamanoFijo && !ignorarTamano) ? prods.filter(p => p.opciones?.[tamanoFijo] !== undefined) : prods;
        // Restricciones de obsequio por categoría
        if (esObsequio && cat === "Pizzas")    filtrados = filtrados.filter(p => PROMO3X2_OBSEQUIO_PIZZAS.includes(p.nombre));
        if (esObsequio && cat === "Ensaladas") filtrados = filtrados.filter(p => PROMO3X2_OBSEQUIO_ENSALADAS.includes(p.nombre));
        if (esObsequio && cat === "Lasañas")   filtrados = filtrados.filter(p => PROMO3X2_OBSEQUIO_LASAÑAS.includes(p.nombre));
        if (esObsequio && cat === "Calzones")  filtrados = filtrados.filter(p => PROMO3X2_OBSEQUIO_CALZONES.includes(p.nombre));
        if (cat === "Pastas") {
            filtrados = filtrados.filter(p => !PROMO3X2_PASTAS_EXCLUIDAS.includes(p.nombre));
            if (esObsequio) filtrados = filtrados.filter(p => PROMO3X2_OBSEQUIO_PASTAS.includes(p.nombre));
        }
        if (esObsequio && cat === "Hamburguesas")   filtrados = filtrados.filter(p => PROMO3X2_OBSEQUIO_HAMBURGUESAS.includes(p.nombre));
        if (esObsequio && cat === "Sandwiches")     filtrados = filtrados.filter(p => PROMO3X2_OBSEQUIO_SANDWICHES.includes(p.nombre));
        todos = [...todos, ...filtrados];
    });
    return todos;
}

function _promo3x2AbrirModal() {
    const state = _promo3x2State;
    const modal = document.getElementById('modal-seleccion');
    const titulo = document.getElementById('modal-titulo');
    const gridOpciones = document.getElementById('opciones-tamano');
    modal.querySelector('.modal-content').classList.add('modal-sabor2');

    // ── PASO 0: selección de categoría ──────────────────────────
    if (state.step === 0) {
        titulo.innerHTML = `3×2 Martes<br><small style="font-size:1.3rem;color:#666;font-weight:normal;">Selecciona la categoría para empezar</small>`;
        gridOpciones.className = 'opciones-grid promo-cat-grid';
        gridOpciones.innerHTML = ['Pizzas', 'Calzones', 'Lasañas', 'Pastas', 'Maicitos', 'Hamburguesas', 'Stromboli', 'Sandwiches', 'Ensaladas'].map(cat => `
            <button class="btn-tamano promo-cat-btn" data-cat="${cat}">
                <strong>${cat}</strong>
            </button>
        `).join('');
        gridOpciones.querySelectorAll('.promo-cat-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                state.categoriaSeleccionada = btn.dataset.cat;
                state.step = 1;
                _promo3x2AbrirModal();
            });
        });
        modal.style.display = 'flex';
        return;
    }

    // ── PASOS 1-3: búsqueda + grid ───────────────────────────────
    const stepLabels = ['1. Producto 1', '2. Producto 2', '3. Obsequio 🎁'];
    const stepBar = stepLabels.map((lbl, i) => {
        const n = i + 1;
        const color = n === state.step ? 'var(--color-primario)' : n < state.step ? '#555' : '#ccc';
        const weight = n === state.step ? '900' : 'normal';
        return `<span style="color:${color};font-weight:${weight};">${lbl}</span>`;
    }).join(`<span style="color:#ddd;margin:0 5px;">›</span>`);

    const subtitulo = state.step === 2
        ? `<small style="font-size:1.3rem;color:#666;font-weight:normal;">Selecciona el segundo producto de la promo · Mismo tamaño: <strong>${state.prod1?.tamano}</strong></small>`
        : state.step === 3
        ? `<small style="font-size:1.3rem;color:#666;font-weight:normal;">Elige el producto de obsequio 🎁</small>`
        : `<small style="font-size:1.3rem;color:#666;font-weight:normal;">${state.categoriaSeleccionada} · Elige el primer producto de la promo</small>`;

    titulo.innerHTML = `
        <div style="font-size:1.15rem;margin-bottom:6px;">${stepBar}</div>
        ${subtitulo}
    `;

    gridOpciones.className = 'opciones-grid opciones-sabores';

    const tamanoFijo = state.prod1?.tamano || null;
    const soloCategoria = state.prod1?.categoriaPromo || state.categoriaSeleccionada;
    const todos = _promo3x2GetFlat(tamanoFijo, soloCategoria);

    gridOpciones.innerHTML = `
        <div class="busqueda-sabor2-wrapper">
            <input type="text" id="buscar-promo"
                   placeholder="🔍 Buscar producto..."
                   oninput="_promo3x2Filtrar(this.value)"
                   autocomplete="off">
        </div>
        <div id="promo-grid" class="sabores2-grid"></div>
    `;

    _promo3x2RenderGrid(todos);
    modal.style.display = 'flex';
    setTimeout(() => document.getElementById('buscar-promo')?.focus(), 100);
}

function _promo3x2Filtrar(q) {
    if (!_promo3x2State) return;
    const tamanoFijo = _promo3x2State.prod1?.tamano || null;
    const soloCategoria = _promo3x2State.prod1?.categoriaPromo || _promo3x2State.categoriaSeleccionada;
    const todos = _promo3x2GetFlat(tamanoFijo, soloCategoria);
    _promo3x2RenderGrid(q ? todos.filter(p => p.nombre.toLowerCase().includes(q.toLowerCase())) : todos);
}

function _promo3x2RenderGrid(productos) {
    const grid = document.getElementById('promo-grid');
    if (!grid || !_promo3x2State) return;
    const state = _promo3x2State;
    const tamanoFijo = state.prod1?.tamano;
    const esPizzaStep2 = state.step === 2 && state.prod1?.categoriaPromo === 'Pizzas' && TAMANOS_MIXABLES.has(tamanoFijo);

    grid.className = esPizzaStep2 ? 'opciones-pizza' : 'sabores2-grid';

    if (productos.length === 0) {
        grid.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No se encontraron productos.</p>';
        return;
    }

    grid.innerHTML = productos.map(p => {
        const precios = Object.values(p.opciones || {});
        const precioFijo = tamanoFijo ? p.opciones[tamanoFijo] : undefined;
        const precioTexto = precioFijo !== undefined
            ? `$${precioFijo.toLocaleString()}`
            : precios.length > 1
                ? `$${Math.min(...precios).toLocaleString()}+`
                : `$${(precios[0] ?? 0).toLocaleString()}`;
        if (esPizzaStep2) {
            return `
                <div class="tamano-fila">
                    <button class="btn-sabor2 btn-solo p3x2-sel-btn" data-nombre="${p.nombre}" data-cat="${p.categoriaPromo}">
                        <span class="sabor2-nombre">${p.nombre}</span>
                        <span class="sabor2-precio">${precioTexto}</span>
                    </button>
                    <button class="btn-mitad p3x2-disc-step2" data-nombre="${p.nombre}" data-cat="${p.categoriaPromo}" title="Combinar ½+½">
                        <span class="btn-mitad-disc"></span>
                    </button>
                </div>`;
        }
        return `
            <button class="btn-sabor2 p3x2-sel-btn" data-nombre="${p.nombre}" data-cat="${p.categoriaPromo}">
                <span class="sabor2-nombre">${p.nombre}</span>
                <span class="sabor2-precio">${precioTexto}</span>
            </button>`;
    }).join('');

    grid.querySelectorAll('.p3x2-sel-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const producto = getProductosPromo3x2()[btn.dataset.cat]?.find(p => p.nombre === btn.dataset.nombre);
            if (producto) _promo3x2ClickProducto(producto);
        });
    });

    grid.querySelectorAll('.p3x2-disc-step2').forEach(btn => {
        btn.addEventListener('click', () => {
            const producto = getProductosPromo3x2()[btn.dataset.cat]?.find(p => p.nombre === btn.dataset.nombre);
            if (producto) _promo3x2MostrarSegundoSabor(producto, tamanoFijo);
        });
    });
}

function _promo3x2ClickProducto(producto) {
    const state = _promo3x2State;
    const tamanoFijo = state.prod1?.tamano;

    // Categorías donde siempre se muestra el picker (opciones son variantes, no tamaños compartidos)
    const siemprePicker = ["Hamburguesas", "Lasañas"].includes(producto.categoriaPromo);

    // Pasos 2 y 3: tamaño ya fijo y el producto lo tiene → confirmar directo (excepto siemprePicker)
    if (tamanoFijo && !siemprePicker && producto.opciones?.[tamanoFijo] !== undefined) {
        _promo3x2ConfirmarItem(producto, tamanoFijo, producto.opciones[tamanoFijo]);
        return;
    }

    // Paso 1: producto con una sola opción → confirmar directo
    const opciones = Object.keys(producto.opciones || {});
    if (opciones.length === 1) {
        _promo3x2ConfirmarItem(producto, opciones[0], producto.opciones[opciones[0]]);
        return;
    }

    // Paso 1: producto con múltiples tamaños → mostrar selector con disc para mix
    document.getElementById('modal-titulo').innerHTML = `
        <div style="font-size:1.15rem;margin-bottom:6px;color:#aaa;">3×2 Martes — Producto ${state.step}</div>
        ${producto.nombre}<br>
        <small style="font-size:1.3rem;color:#666;font-weight:normal;">Elige el tamaño</small>
    `;
    const gridOpciones = document.getElementById('opciones-tamano');
    gridOpciones.className = 'opciones-grid opciones-pizza';
    gridOpciones.innerHTML = opciones.map(tam => {
        const mixable = TAMANOS_MIXABLES.has(tam);
        return `
            <div class="tamano-fila">
                <button class="btn-tamano btn-solo p3x2-tam-btn" data-tam="${tam}" data-pre="${producto.opciones[tam]}">
                    ${tam}<br><strong>$${producto.opciones[tam].toLocaleString()}</strong>
                </button>
                ${mixable
                    ? `<button class="btn-mitad p3x2-disc-btn" data-tam="${tam}" data-pre="${producto.opciones[tam]}" title="Combinar ½+½"><span class="btn-mitad-disc"></span></button>`
                    : `<div class="btn-mitad-placeholder"></div>`}
            </div>`;
    }).join('');

    gridOpciones.querySelectorAll('.p3x2-tam-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            _promo3x2ConfirmarItem(producto, btn.dataset.tam, Number(btn.dataset.pre));
        });
    });
    gridOpciones.querySelectorAll('.p3x2-disc-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            _promo3x2MostrarSegundoSabor(producto, btn.dataset.tam);
        });
    });
}

// Segundo sabor (compartido paso 1 y paso 2) — se elige desde el disco
function _promo3x2MostrarSegundoSabor(sabor1Producto, tam) {
    const precio1 = sabor1Producto.opciones[tam];
    document.getElementById('modal-titulo').innerHTML = `
        <div style="font-size:1.15rem;margin-bottom:6px;color:#aaa;">3×2 Martes — Producto ${_promo3x2State.step}</div>
        ½ ${sabor1Producto.nombre}<br>
        <small style="font-size:1.3rem;color:#666;font-weight:normal;">${tam} · Elige la 2ª mitad</small>
    `;
    const todas = _promo3x2GetFlat(tam, 'Pizzas').filter(p => p.nombre !== sabor1Producto.nombre);
    const gridOpciones = document.getElementById('opciones-tamano');
    gridOpciones.className = 'opciones-grid opciones-sabores';
    gridOpciones.innerHTML = `
        <div class="busqueda-sabor2-wrapper">
            <input type="text" id="buscar-p3x2-mezcla"
                   placeholder="🔍 Buscar 2ª mitad..."
                   autocomplete="off">
        </div>
        <div id="p3x2-mezcla-grid" class="sabores2-grid"></div>`;

    function renderGrid(pizzas) {
        const grid = document.getElementById('p3x2-mezcla-grid');
        if (!grid) return;
        grid.innerHTML = pizzas.length === 0
            ? '<p style="text-align:center;color:#999;padding:20px;">No se encontraron pizzas.</p>'
            : pizzas.map(p => `
                <button class="btn-sabor2" data-nombre="${p.nombre}" data-precio2="${p.opciones[tam] ?? precio1}">
                    <span class="sabor2-nombre">${p.nombre}</span>
                    <span class="sabor2-precio">$${Math.max(precio1, p.opciones[tam] ?? precio1).toLocaleString()}</span>
                </button>`).join('');
        grid.querySelectorAll('.btn-sabor2').forEach(btn => {
            btn.addEventListener('click', () => {
                const precioFinal = Math.max(precio1, Number(btn.dataset.precio2));
                const productoMix = {
                    nombre: `${sabor1Producto.nombre} y mitad ${btn.dataset.nombre}`,
                    categoriaPromo: 'Pizzas',
                    opciones: { [tam]: precioFinal }
                };
                _promo3x2ConfirmarItem(productoMix, tam, precioFinal);
            });
        });
    }

    document.getElementById('buscar-p3x2-mezcla').addEventListener('input', function () {
        const q = this.value.toLowerCase();
        renderGrid(q ? todas.filter(p => p.nombre.toLowerCase().includes(q)) : todas);
    });

    renderGrid(todas);
    setTimeout(() => document.getElementById('buscar-p3x2-mezcla')?.focus(), 100);
}


function _promo3x2ConfirmarItem(producto, tamano, precio) {
    const state = _promo3x2State;
    const nombreCompleto = `${producto.nombre} (${tamano})`;

    if (state.step === 1) {
        state.prod1 = { nombre: nombreCompleto, tamano, precio, categoriaPromo: producto.categoriaPromo };
        state.step = 2;
        _promo3x2AbrirModal();
    } else if (state.step === 2) {
        state.prod2 = { nombre: nombreCompleto, precio };
        state.step = 3;
        _promo3x2AbrirModal();
    } else {
        cerrarModal();
        const now = Date.now();
        carrito.push({ id: now,     nombre: state.prod1.nombre, precio: state.prod1.precio, qty: 1, esPromo3x2: true, promoId: now, esAdicionable: true, tamanoRaw: state.prod1.tamano });
        carrito.push({ id: now + 1, nombre: state.prod2.nombre, precio: state.prod2.precio, qty: 1, esPromo3x2: true, promoId: now, esAdicionable: true, tamanoRaw: state.prod1.tamano });
        carrito.push({ id: now + 2, nombre: `🎁 OBSEQUIO ${nombreCompleto}`, precio: 0, qty: 1, esPromo3x2: true, esObsequio3x2: true, promoId: now, nombreObsequio: producto.nombre, tamanoObsequio: tamano });
        actualizarComanda();
    }
}

// ── PROMO LASAÑA/ESPAGUETTI 48K ────────────────────────────────────────────

const PROMO_LAS_ESP_EXCLUIDAS_LASAÑAS = ["Lasaña Drive", "Lasaña Vegetariana"];

const PROMO_LAS_ESP_PASTAS_PASO1 = [
    "Pasta Spaguetti Sencillo", "Pasta Spaguetti Mixto", "Pasta Spaguetti Remix"
];

function _promoLasEspGetProductos(categoria) {
    if (categoria === 'Lasañas') {
        return (menuData["Lasañas"] || [])
            .filter(p => !PROMO_LAS_ESP_EXCLUIDAS_LASAÑAS.includes(p.nombre))
            .map(p => ({ ...p, categoriaPromo: 'Lasañas' }));
    }
    // Espaguetti paso 1: solo sencillo/mixto/remix
    return (menuData["Pastas"] || [])
        .filter(p => PROMO_LAS_ESP_PASTAS_PASO1.includes(p.nombre))
        .map(p => ({ ...p, categoriaPromo: 'Espaguetti' }));
}

// Paso 2: lasañas + espaguettis (sin macaroni, fetuccine ni premium)
function _promoLasEspGetProductosPaso2() {
    const lasañas = (menuData["Lasañas"] || [])
        .filter(p => !PROMO_LAS_ESP_EXCLUIDAS_LASAÑAS.includes(p.nombre))
        .map(p => ({ ...p, categoriaPromo: 'Lasañas' }));
    const pastas = (menuData["Pastas"] || [])
        .filter(p => PROMO_LAS_ESP_PASTAS_PASO1.includes(p.nombre))
        .map(p => ({ ...p, categoriaPromo: 'Espaguetti' }));
    return [...lasañas, ...pastas];
}

const _PROMO_LAS_ESP_CFGS = {
    bga: { precio: 48000, label: '48K',   gaseosas: 2,                   obsKey: 'dp_promoLasEsp_obs',    obsLabel: 'PROMO 48K - '   },
    ctg: { precio: 42900, label: '42.9K', gaseosas: 2, variante: 'ctg', obsKey: 'dp_promoLasEspCtg_obs', obsLabel: 'PROMO 42.9K - ' },
};

let _promoLasEspState = null;

window.abrirPromoLasEsp = function () {
    _promoLasEspState = { step: 0, categoria: null, prod1: null, prod2: null, gaseosa1: null, cfg: _PROMO_LAS_ESP_CFGS.bga };
    _promoLasEspAbrirModal();
};

window.abrirPromoLasEspCtg = function () {
    _promoLasEspState = { step: 0, categoria: null, prod1: null, prod2: null, gaseosa1: null, cfg: _PROMO_LAS_ESP_CFGS.ctg };
    _promoLasEspAbrirModal();
};

function _promoLasEspAbrirModal() {
    const state        = _promoLasEspState;
    const cfg          = state.cfg || _PROMO_LAS_ESP_CFGS.bga;
    const modal        = document.getElementById('modal-seleccion');
    const titulo       = document.getElementById('modal-titulo');
    const gridOpciones = document.getElementById('opciones-tamano');
    modal.querySelector('.modal-content').classList.add('modal-sabor2');

    const stepBar = () => {
        const pasos = cfg.gaseosas > 1
            ? ['1. Producto 1', '2. Producto 2', '3. Gaseosa 1', '4. Gaseosa 2']
            : ['1. Producto 1', '2. Producto 2', '3. Gaseosa'];
        return pasos.map((lbl, i) => {
            const n = i + 1;
            const activo = n === state.step;
            const pasado = n < state.step;
            const color  = activo ? 'var(--color-primario)' : pasado ? '#555' : '#ccc';
            const weight = activo ? '900' : 'normal';
            return `<span style="color:${color};font-weight:${weight};">${lbl}</span>`;
        }).join(`<span style="color:#ddd;margin:0 5px;">›</span>`);
    };

    // ── PASO 0: elegir categoría ─────────────────────────────────
    if (state.step === 0) {
        titulo.innerHTML = `Promo ${cfg.label}<br><small style="font-size:1.3rem;color:#666;font-weight:normal;">¿Deseas promo de lasaña o de espaguetti?</small>`;
        gridOpciones.className = 'opciones-grid promo-cat-grid';
        gridOpciones.innerHTML = ['Lasañas', 'Espaguetti'].map(cat => `
            <button class="btn-tamano promo-cat-btn" data-cat="${cat}">
                <strong>${cat}</strong>
            </button>
        `).join('');
        gridOpciones.querySelectorAll('.promo-cat-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                state.categoria = btn.dataset.cat;
                state.step = 1;
                _promoLasEspAbrirModal();
            });
        });
        modal.style.display = 'flex';
        return;
    }

    // ── PASOS 1-4: grid de productos / gaseosas ──────────────────
    const esPasoGaseosa = state.step >= 3;

    if (esPasoGaseosa) {
        const numGas  = state.step === 3 ? 1 : 2;
        const gasLabel = cfg.gaseosas > 1 ? ` ${numGas}` : '';
        titulo.innerHTML = `
            <div style="font-size:1.15rem;margin-bottom:6px;">${stepBar()}</div>
            <small style="font-size:1.3rem;color:#666;font-weight:normal;">Elige el sabor de la gaseosa${gasLabel} · <strong>${state.prod1?.nombre} / ${state.prod2?.nombre}</strong></small>`;

        const sabores = Object.keys(preciosBebidas.gaseosa400ml);
        gridOpciones.className = 'opciones-grid';
        gridOpciones.innerHTML = sabores.map(s =>
            `<button class="btn-tamano" onclick="_promoLasEspSelGaseosa('${s}')">${s}</button>`
        ).join('');
        modal.style.display = 'flex';
        return;
    }

    // Pasos 1 y 2: grid de productos
    const subtitulo = state.step === 1
        ? `${state.categoria} · Elige el primer producto`
        : `Elige el segundo producto · Lasañas o Espaguetti`;

    titulo.innerHTML = `
        <div style="font-size:1.15rem;margin-bottom:6px;">${stepBar()}</div>
        <small style="font-size:1.3rem;color:#666;font-weight:normal;">${subtitulo}</small>`;

    const productos = state.step === 2
        ? _promoLasEspGetProductosPaso2()
        : _promoLasEspGetProductos(state.categoria);
    gridOpciones.className = 'opciones-grid opciones-sabores';
    gridOpciones.innerHTML = `
        <div class="busqueda-sabor2-wrapper">
            <input type="text" id="buscar-las-esp"
                   placeholder="🔍 Buscar producto..."
                   oninput="_promoLasEspFiltrar(this.value)"
                   autocomplete="off">
        </div>
        <div id="las-esp-grid" class="sabores2-grid"></div>`;

    _promoLasEspRenderGrid(productos);
    modal.style.display = 'flex';
    setTimeout(() => document.getElementById('buscar-las-esp')?.focus(), 100);
}

window._promoLasEspFiltrar = function (q) {
    if (!_promoLasEspState) return;
    const todos = _promoLasEspState.step === 2
        ? _promoLasEspGetProductosPaso2()
        : _promoLasEspGetProductos(_promoLasEspState.categoria);
    _promoLasEspRenderGrid(q
        ? todos.filter(p => p.nombre.toLowerCase().includes(q.toLowerCase()))
        : todos);
};

function _promoLasEspRenderGrid(productos) {
    const grid = document.getElementById('las-esp-grid');
    if (!grid || !_promoLasEspState) return;

    if (productos.length === 0) {
        grid.innerHTML = '<p style="text-align:center;color:#999;padding:20px;">No se encontraron productos.</p>';
        return;
    }

    grid.innerHTML = productos.map(p => {
        const precios = Object.values(p.opciones || {});
        const precioTexto = precios.length > 1
            ? `$${Math.min(...precios).toLocaleString()}+`
            : `$${(precios[0] ?? 0).toLocaleString()}`;
        return `<button class="btn-sabor2 las-esp-sel-btn" data-nombre="${p.nombre}" data-cat="${p.categoriaPromo}">
            <span class="sabor2-nombre">${p.nombre}</span>
            <span class="sabor2-precio">${precioTexto}</span>
        </button>`;
    }).join('');

    grid.querySelectorAll('.las-esp-sel-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const pool = _promoLasEspState.step === 2
                ? _promoLasEspGetProductosPaso2()
                : _promoLasEspGetProductos(_promoLasEspState.categoria);
            const prod = pool.find(p => p.nombre === btn.dataset.nombre);
            if (prod) _promoLasEspClickProducto(prod);
        });
    });
}

function _promoLasEspClickProducto(producto) {
    const opciones = Object.keys(producto.opciones || {});

    // Una sola variante → confirmar directo
    if (opciones.length === 1) {
        _promoLasEspConfirmarProducto(producto, opciones[0], producto.opciones[opciones[0]]);
        return;
    }

    // Varias variantes → mostrar picker de variante
    const titulo = document.getElementById('modal-titulo');
    const gridOpciones = document.getElementById('opciones-tamano');
    const _cfgClick = _promoLasEspState?.cfg || _PROMO_LAS_ESP_CFGS.bga;
    titulo.innerHTML = `
        <div style="font-size:1.15rem;margin-bottom:6px;color:#aaa;">Promo ${_cfgClick.label} — Producto ${_promoLasEspState.step}</div>
        ${producto.nombre}<br>
        <small style="font-size:1.3rem;color:#666;font-weight:normal;">Elige la proteína que desees</small>`;
    gridOpciones.className = 'opciones-grid opciones-pizza';
    gridOpciones.innerHTML = opciones.map(v =>
        `<button class="btn-tamano las-esp-var-btn" data-var="${v}" data-pre="${producto.opciones[v]}">
            ${v}<br><strong>$${producto.opciones[v].toLocaleString()}</strong>
        </button>`
    ).join('');
    gridOpciones.querySelectorAll('.las-esp-var-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            _promoLasEspConfirmarProducto(producto, btn.dataset.var, Number(btn.dataset.pre));
        });
    });
}

function _promoLasEspConfirmarProducto(producto, variante, precio) {
    const state = _promoLasEspState;
    const nombreCompleto = variante === 'Unidad' ? producto.nombre : `${producto.nombre} (${variante})`;

    if (state.step === 1) {
        state.prod1 = { nombre: nombreCompleto, precio };
        state.step  = 2;
        _promoLasEspAbrirModal();
    } else {
        state.prod2 = { nombre: nombreCompleto, precio };
        state.step  = 3;
        _promoLasEspAbrirModal();
    }
}

window._promoLasEspSelGaseosa = function (sabor) {
    const state = _promoLasEspState;
    const cfg   = state.cfg || _PROMO_LAS_ESP_CFGS.bga;

    if (state.step === 3 && cfg.gaseosas > 1) {
        // BGA: primera gaseosa → ir al paso 4
        state.gaseosa1 = sabor;
        state.step = 4;
        _promoLasEspAbrirModal();
        return;
    }

    // Paso final — agregar todo al carrito
    cerrarModal();
    const now = Date.now();
    const promoVariante = cfg.variante;
    const _metaCtg = promoVariante === 'ctg' ? { soloNuestro: true } : {};
    carrito.push({ id: now,     nombre: state.prod1.nombre, precio: cfg.precio, qty: 1, esPromoLasEsp: true, promoIdLasEsp: now, promoCategoria: state.categoria, ...(promoVariante && { promoVariante }), ..._metaCtg });
    carrito.push({ id: now + 1, nombre: state.prod2.nombre, precio: 0,          qty: 1, esPromoLasEsp: true, esExtra28k: true, promoIdLasEsp: now, ...(promoVariante && { promoVariante }), ..._metaCtg });
    if (cfg.gaseosas > 1) {
        carrito.push({ id: now + 2, nombre: `Gaseosa ${state.gaseosa1}`, precio: 0, qty: 1, esPromoLasEsp: true, esGaseosaLasEsp: true, promoIdLasEsp: now, ...(promoVariante && { promoVariante }), ..._metaCtg });
        carrito.push({ id: now + 3, nombre: `Gaseosa ${sabor}`,          precio: 0, qty: 1, esPromoLasEsp: true, esGaseosaLasEsp: true, promoIdLasEsp: now, ...(promoVariante && { promoVariante }), ..._metaCtg });
    } else {
        carrito.push({ id: now + 2, nombre: `Gaseosa ${sabor}`, precio: 0, qty: 1, esPromoLasEsp: true, esGaseosaLasEsp: true, promoIdLasEsp: now, ...(promoVariante && { promoVariante }), ..._metaCtg });
    }
    localStorage.setItem(cfg.obsKey, `${cfg.obsLabel}${state.categoria}`);
    actualizarComanda();
    if (promoVariante === 'ctg') _aplicarFiltro2x1Ctg();
    else _aplicarFiltroSedes();
};

// ── PROMO PEPPERONI 28K ────────────────────────────────────────────────────

const SABORES_KIT = ['Hawaiana', 'Tres Carnes', 'Jamón', 'Pepperoni', 'Pollo'];

window.abrirPromoKit = function () {
    const modal        = document.getElementById('modal-seleccion');
    const titulo       = document.getElementById('modal-titulo');
    const gridOpciones = document.getElementById('opciones-tamano');

    modal.querySelector('.modal-content').classList.remove('modal-sabor2');
    titulo.innerHTML = `Kit Pizzeritos · 25K<br><small style="font-size:1.3rem;color:#666;font-weight:normal;">Elige el sabor</small>`;
    gridOpciones.className = 'opciones-grid';
    gridOpciones.innerHTML = SABORES_KIT.map(s =>
        `<button class="btn-tamano" onclick="_promoKitSelSabor('${s}')">${s}</button>`
    ).join('');
    modal.style.display = 'flex';
};

window._promoKitSelSabor = function (sabor) {
    carrito.push({
        id: Date.now(),
        nombre: `Kit Pizzeritos - ${sabor}`,
        precio: 25000,
        qty: 1,
        esPromoKit: true,
    });
    localStorage.setItem('dp_promoKit_obs', 'KIT PIZZERITOS 25K');
    cerrarModal();
    actualizarComanda();
};

window.abrirPromoCombola10 = function () {
    carrito.push({
        id: Date.now(),
        nombre: 'Combo La 10 - Pizza Grande Criolla + 6 Cervezas Heineken',
        precio: 99000,
        qty: 1,
        esPromoCombola10: true,
    });
    actualizarComanda();
};

window.abrirPromoPepperoni = function () {
    carrito.push({
        id: Date.now(),
        nombre: 'Pizza Pepperoni 6 Porciones',
        precio: 28000,
        qty: 1,
        esPromoPepperoni: true,
    });
    localStorage.setItem('dp_promoPepperoni_obs', 'PROMO PEPPERONI 28K');
    actualizarComanda();
    _aplicarFiltroSedes();
};

// ── PROMO BERRIONDA 35K (22-23 Jul 2026 · Solo Piedecuesta) ───────────────

window.abrirPromoBerrionda = function () {
    carrito.push({
        id: Date.now(),
        nombre: 'Pizza Berrionda (Pequeña)',
        precio: 35000,
        qty: 1,
        esPromoBerrionda: true,
        esAdicionable: true,
        tamanoRaw: 'Pequeña',
    });
    actualizarComanda();
};

// ── PROMO DUELO DE SABORES 19.9K (Solo sede Único) ────────────────────────

window.abrirPromoPizzetaCarb = function () {
    carrito.push({
        id: Date.now(),
        nombre: 'Duelo de Sabores - Pizzeta Carbonara + Gaseosa 400ml',
        precio: 19900,
        qty: 1,
        esPromoPizzetaCarb: true,
    });
    localStorage.setItem('dp_promoPizzetaCarb_obs', 'PROMO DUELO DE SABORES 19.9K - SOLO ÚNICO');
    _aplicarFiltroPizzetaCarbUnico();
    actualizarComanda();
};

// ── PROMO 2×1 CARTAGO (Mar·Jue · 12pm–6pm · Solo Recoger) ─────────────────

let _promo2x1CtgState = null;

window.abrirPromo2x1Ctg = function () {
    _promo2x1CtgState = { step: 0, tamano: null, prod1: null, mezcla1: false, sabor1Pizza: null, sabor1PizzaPrecio: 0, mezcla2: false, sabor1Clasica: null };
    _promo2x1CtgAbrirModal();
};

function _promo2x1CtgAbrirModal() {
    const state        = _promo2x1CtgState;
    const modal        = document.getElementById('modal-seleccion');
    const titulo       = document.getElementById('modal-titulo');
    const gridOpciones = document.getElementById('opciones-tamano');
    modal.querySelector('.modal-content').classList.add('modal-sabor2');

    const stepBar = () => {
        const pasos = ['1. Tamaño', '2. Pizza', '3. Clásica gratis'];
        return pasos.map((lbl, i) => {
            const n = i + 1;
            const activo = n === state.step + 1;
            const pasado = n <= state.step;
            const color  = activo ? 'var(--color-primario)' : pasado ? '#555' : '#ccc';
            const weight = activo ? '900' : 'normal';
            return `<span style="color:${color};font-weight:${weight};">${lbl}</span>`;
        }).join(`<span style="color:#ddd;margin:0 5px;">›</span>`);
    };

    // ── PASO 0: elegir tamaño ────────────────────────────────────────────
    if (state.step === 0) {
        titulo.innerHTML = `Promo 2×1<br><small style="font-size:1.3rem;color:#666;font-weight:normal;">Elige el tamaño · Solo para recoger</small>`;
        gridOpciones.className = 'opciones-grid';
        gridOpciones.innerHTML = ['Pequeña', 'Mediana', 'Grande', 'Jumbo'].map(t =>
            `<button class="btn-tamano" data-tamano="${t}">${t}</button>`
        ).join('');
        gridOpciones.querySelectorAll('[data-tamano]').forEach(btn => {
            btn.addEventListener('click', () => {
                state.tamano = btn.dataset.tamano;
                state.step = 1;
                _promo2x1CtgAbrirModal();
            });
        });
        modal.style.display = 'flex';
        return;
    }

    // ── PASO 1: elegir pizza pagada ─────────────────────────────────────
    if (state.step === 1) {
        const subtitulo1 = state.mezcla1
            ? (state.sabor1Pizza
                ? `Combinar · Elige el segundo sabor · <strong>${state.tamano}</strong>`
                : `Combinar · Elige el primer sabor · <strong>${state.tamano}</strong>`)
            : `Elige la pizza que pagas · <strong>${state.tamano}</strong>`;
        titulo.innerHTML = `
            <div style="font-size:1.15rem;margin-bottom:6px;">${stepBar()}</div>
            <small style="font-size:1.3rem;color:#666;font-weight:normal;">${subtitulo1}</small>`;

        const todasPizzas = [];
        ["Pizzas Super Estofadas","Pizzas Estofadas","Pizzas Especiales","Pizzas Clásicas","Pizzas Típicas"].forEach(key => {
            (menuData[key] || []).forEach(p => {
                if (p.opciones?.[state.tamano] !== undefined) {
                    todasPizzas.push({ nombre: p.nombre, precio: p.opciones[state.tamano] });
                }
            });
        });

        gridOpciones.className = 'opciones-grid opciones-sabores';
        gridOpciones.innerHTML = `
            <div class="busqueda-sabor2-wrapper p65k-search-row">
                <input type="text" id="buscar-2x1-ctg" placeholder="🔍 Buscar pizza..." oninput="_promo2x1CtgFiltrar(this.value)" autocomplete="off">
                <button id="btn-2x1-mezcla1" class="btn-mitad btn-mitad--p65k${state.mezcla1 ? ' activo' : ''}" onclick="_promo2x1CtgToggleMezcla1()" title="Combinar ½+½">
                    <span class="btn-mitad-disc"></span>
                </button>
            </div>
            <div id="2x1ctg-grid" class="sabores2-grid"></div>`;
        _promo2x1CtgRenderGrid(todasPizzas);
        modal.style.display = 'flex';
        setTimeout(() => document.getElementById('buscar-2x1-ctg')?.focus(), 100);
        return;
    }

    // ── PASO 2: elegir Clásica gratis ───────────────────────────────────
    const subtitulo2 = state.mezcla2
        ? (state.sabor1Clasica
            ? `Combinar · Elige el segundo sabor · <strong>${state.tamano}</strong>`
            : `Combinar · Elige el primer sabor · <strong>${state.tamano}</strong>`)
        : `Elige la Clásica gratis · <strong>${state.tamano}</strong>`;
    titulo.innerHTML = `
        <div style="font-size:1.15rem;margin-bottom:6px;">${stepBar()}</div>
        <small style="font-size:1.3rem;color:#666;font-weight:normal;">${subtitulo2}</small>`;

    const clasicas = (menuData["Pizzas Clásicas"] || [])
        .filter(p => p.opciones?.[state.tamano] !== undefined);

    gridOpciones.className = 'opciones-grid opciones-sabores';
    gridOpciones.innerHTML = `
        <div class="busqueda-sabor2-wrapper p65k-search-row">
            <input type="text" id="buscar-2x1-clasica" placeholder="🔍 Buscar clásica..." oninput="_promo2x1CtgFiltrarClasica(this.value)" autocomplete="off">
            <button id="btn-2x1-mezcla2" class="btn-mitad btn-mitad--p65k${state.mezcla2 ? ' activo' : ''}" onclick="_promo2x1CtgToggleMezcla2()" title="Combinar ½+½">
                <span class="btn-mitad-disc"></span>
            </button>
        </div>
        <div id="2x1ctg-clasica-grid" class="sabores2-grid"></div>`;
    _promo2x1CtgRenderClasicas(clasicas);
    modal.style.display = 'flex';
    setTimeout(() => document.getElementById('buscar-2x1-clasica')?.focus(), 100);
}

window._promo2x1CtgToggleMezcla1 = function () {
    _promo2x1CtgState.mezcla1 = !_promo2x1CtgState.mezcla1;
    _promo2x1CtgState.sabor1Pizza = null;
    _promo2x1CtgState.sabor1PizzaPrecio = 0;
    _promo2x1CtgAbrirModal();
};

window._promo2x1CtgQuitarSabor1Pizza = function () {
    _promo2x1CtgState.sabor1Pizza = null;
    _promo2x1CtgState.sabor1PizzaPrecio = 0;
    _promo2x1CtgAbrirModal();
};

window._promo2x1CtgToggleMezcla2 = function () {
    _promo2x1CtgState.mezcla2 = !_promo2x1CtgState.mezcla2;
    _promo2x1CtgState.sabor1Clasica = null;
    _promo2x1CtgAbrirModal();
};

window._promo2x1CtgQuitarSabor1Clasica = function () {
    _promo2x1CtgState.sabor1Clasica = null;
    _promo2x1CtgAbrirModal();
};

window._promo2x1CtgFiltrar = function (q) {
    if (!_promo2x1CtgState || _promo2x1CtgState.step !== 1) return;
    const todas = [];
    ["Pizzas Super Estofadas","Pizzas Estofadas","Pizzas Especiales","Pizzas Clásicas","Pizzas Típicas"].forEach(key => {
        (menuData[key] || []).forEach(p => {
            if (p.opciones?.[_promo2x1CtgState.tamano] !== undefined) {
                todas.push({ nombre: p.nombre, precio: p.opciones[_promo2x1CtgState.tamano] });
            }
        });
    });
    _promo2x1CtgRenderGrid(q ? todas.filter(p => p.nombre.toLowerCase().includes(q.toLowerCase())) : todas);
};

window._promo2x1CtgFiltrarClasica = function (q) {
    const clasicas = (menuData["Pizzas Clásicas"] || [])
        .filter(p => p.opciones?.[_promo2x1CtgState.tamano] !== undefined);
    _promo2x1CtgRenderClasicas(q ? clasicas.filter(p => p.nombre.toLowerCase().includes(q.toLowerCase())) : clasicas);
};

function _promo2x1CtgRenderGrid(pizzas) {
    const grid = document.getElementById('2x1ctg-grid');
    if (!grid) return;
    const state = _promo2x1CtgState;

    let lista = [...pizzas];
    let bannerHTML = '';
    if (state.mezcla1 && state.sabor1Pizza) {
        bannerHTML = `<div class="p65k-sabor1-banner">
            <span class="p65k-sabor1-texto">½ <strong>${state.sabor1Pizza}</strong> + ½ …</span>
            <button class="p65k-sabor1-quitar" onclick="_promo2x1CtgQuitarSabor1Pizza()">✕ Cambiar</button>
        </div>`;
        lista = lista.filter(p => p.nombre !== state.sabor1Pizza);
    }

    if (lista.length === 0) {
        grid.innerHTML = bannerHTML + '<p style="text-align:center;color:#999;padding:20px;">No se encontraron pizzas.</p>';
        return;
    }
    grid.innerHTML = bannerHTML + lista.map(p =>
        `<button class="btn-sabor2 las-esp-sel-btn" data-nombre="${p.nombre}" data-precio="${p.precio}">
            <span class="sabor2-nombre">${p.nombre}</span>
            <span class="sabor2-precio">$${p.precio.toLocaleString()}</span>
        </button>`
    ).join('');
    grid.querySelectorAll('.las-esp-sel-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (state.mezcla1) {
                if (!state.sabor1Pizza) {
                    state.sabor1Pizza = btn.dataset.nombre;
                    state.sabor1PizzaPrecio = Number(btn.dataset.precio);
                    _promo2x1CtgAbrirModal();
                } else {
                    const precioFinal = Math.max(state.sabor1PizzaPrecio, Number(btn.dataset.precio));
                    state.prod1 = { nombre: `${state.sabor1Pizza} y mitad ${btn.dataset.nombre}`, precio: precioFinal };
                    state.step  = 2;
                    _promo2x1CtgAbrirModal();
                }
            } else {
                state.prod1 = { nombre: btn.dataset.nombre, precio: Number(btn.dataset.precio) };
                state.step  = 2;
                _promo2x1CtgAbrirModal();
            }
        });
    });
}

function _promo2x1CtgRenderClasicas(clasicas) {
    const grid = document.getElementById('2x1ctg-clasica-grid');
    if (!grid) return;
    const state = _promo2x1CtgState;

    let lista = [...clasicas];
    let bannerHTML = '';
    if (state.mezcla2 && state.sabor1Clasica) {
        bannerHTML = `<div class="p65k-sabor1-banner">
            <span class="p65k-sabor1-texto">½ <strong>${state.sabor1Clasica}</strong> + ½ …</span>
            <button class="p65k-sabor1-quitar" onclick="_promo2x1CtgQuitarSabor1Clasica()">✕ Cambiar</button>
        </div>`;
        lista = lista.filter(p => p.nombre !== state.sabor1Clasica);
    }

    grid.innerHTML = bannerHTML + lista.map(p =>
        `<button class="btn-sabor2 las-esp-sel-btn" data-nombre="${p.nombre}">
            <span class="sabor2-nombre">${p.nombre}</span>
            <span class="sabor2-precio" style="color:#16a34a;font-weight:700;">GRATIS</span>
        </button>`
    ).join('');
    grid.querySelectorAll('.las-esp-sel-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (state.mezcla2) {
                if (!state.sabor1Clasica) {
                    state.sabor1Clasica = btn.dataset.nombre;
                    _promo2x1CtgAbrirModal();
                } else {
                    _promo2x1CtgFinalizar(`${state.sabor1Clasica} y mitad ${btn.dataset.nombre}`);
                }
            } else {
                _promo2x1CtgFinalizar(btn.dataset.nombre);
            }
        });
    });
}

function _promo2x1CtgFinalizar(nombreGratis) {
    const state = _promo2x1CtgState;
    const now = Date.now();
    cerrarModal();
    carrito.push({ id: now,     nombre: `${state.prod1.nombre} (${state.tamano})`, precio: state.prod1.precio, qty: 1, esPromo2x1Ctg: true, soloNuestro: true, promoId2x1Ctg: now,     esAdicionable: true, tamanoRaw: state.tamano });
    carrito.push({ id: now + 1, nombre: `${nombreGratis} (${state.tamano})`,        precio: 0,                  qty: 1, esPromo2x1Ctg: true, soloNuestro: true, esObsequio2x1Ctg: true, promoId2x1Ctg: now, tamanoObsequio: state.tamano, esAdicionable: true, tamanoRaw: state.tamano });
    localStorage.setItem('dp_promo2x1Ctg_obs', `PROMO 2X1 - ${state.tamano}`);
    _aplicarFiltro2x1Ctg();
    actualizarComanda();
}

// Iniciar
init();

// ── Cart bar: listeners (mobile) ──────────────────────────────────────────
document.getElementById('cart-bar-btn')?.addEventListener('click', abrirCartPanel);
document.getElementById('cart-overlay')?.addEventListener('click', cerrarCartPanel);

//Limpiado automático del buscador con Escape
document.addEventListener('keydown', (e) => {
    if (e.key === "Escape") {
        const input = document.getElementById('productSearch');
        if (input) {
            input.value = "";
            ejecutarFiltro(); // Resetea la vista de las cards
            input.focus();    // Devuelve el cursor al buscador
        }
        cerrarModal(); // También cerramos cualquier modal abierto
    }
});