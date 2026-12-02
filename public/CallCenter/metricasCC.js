import { supabase }                    from '../Api/supabaseConfig.js';
import { getSedes }                    from '../DrivePizza/Shared/sedesService.js';
import { initVersionBanner, CargarHeader, CargarSidebar } from '../DrivePizza/Shared/components.js';
import { initCardExpand }              from '../Shared/cardExpand.js';

const ROLES_OK        = ['callcenter-admin', 'admin'];
const SEDES_EXCLUIDAS = ['planta producción', 'gastrofusion'];

// Mapeo sede → ciudad. Todo lo que no esté aquí = Bucaramanga.
// Para agregar una ciudad nueva: añadir las sedes correspondientes.
const CIUDAD_MAP = {
    'nuestro': 'Cartago',
    'prado':   'Cartago',
};

const CIUDAD_COLORS = ['#e67e22', '#2980b9', '#27ae60', '#8e44ad', '#16a085', '#c0392b'];

function getCiudadDeSede(sedeName) {
    return CIUDAD_MAP[(sedeName || '').toLowerCase()] || 'Bucaramanga';
}

// ── Auth ──────────────────────────────────────────────────────
const { data: { user } } = await supabase.auth.getUser();
if (!user) { window.top.location.href = '/index.html'; }

const { data: perfil } = await supabase
    .from('usuarios').select('rol').eq('id', user.id).single();

if (!ROLES_OK.includes(perfil?.rol)) {
    window.top.location.href = '/index.html';
}

CargarHeader('CallCenter', './callcenter.html');
initVersionBanner();
CargarSidebar(() => _initNavSwitch());

// ── Estado ────────────────────────────────────────────────────
let _periodo       = 'anio';
let _sede          = '';
let _seccionActiva = 'sec-kpis';
let _granularidad  = 'mes';   // 'auto' | 'dia' | 'mes'
let _vsAnio        = true;    // comparar vs año anterior

// ── Sedes / Ciudad ────────────────────────────────────────────
const sedes = await getSedes();
const $ciudad = document.getElementById('mc-ciudad');
const $sede   = document.getElementById('mc-sede');

let _ciudad = '';

// Derivar ciudades únicas desde la lista de sedes
const _sedesFiltradas = sedes.filter(s => !SEDES_EXCLUIDAS.includes(s.name.toLowerCase()));
const _ciudadesUnicas = [...new Set(_sedesFiltradas.map(s => getCiudadDeSede(s.name)))].sort();

_ciudadesUnicas.forEach(c => {
    const o = document.createElement('option');
    o.value = c;
    o.textContent = c;
    $ciudad.appendChild(o);
});

function _poblarSedes(ciudadFiltro) {
    $sede.innerHTML = '<option value="">Todas las sedes</option>';
    _sedesFiltradas
        .filter(s => !ciudadFiltro || getCiudadDeSede(s.name) === ciudadFiltro)
        .forEach(s => {
            const o = document.createElement('option');
            o.value       = s.name.toLowerCase();
            o.textContent = s.name;
            $sede.appendChild(o);
        });
}

_poblarSedes('');

$ciudad.addEventListener('change', () => {
    _ciudad = $ciudad.value;
    _sede   = '';
    $sede.value = '';
    _poblarSedes(_ciudad);
    cargar();
});

$sede.addEventListener('change', () => { _sede = $sede.value; cargar(); });

const $granularidad = document.getElementById('mc-granularidad');
const $vsAnio       = document.getElementById('mc-vs-anio');

$granularidad.addEventListener('change', () => { _granularidad = $granularidad.value; cargar(); });
$vsAnio.addEventListener('change',       () => { _vsAnio = $vsAnio.value === '1';     cargar(); });

// ── Rango Colombia UTC-5 ──────────────────────────────────────
function colIni(y, m, d) {
    // Colombia 00:00 = UTC 05:00
    return new Date(Date.UTC(y, m, d, 5, 0, 0, 0)).toISOString();
}

function colFin(y, m, d) {
    // Colombia 23:59:59 = siguiente día UTC 04:59:59 ≈ UTC siguiente día 05:00
    return new Date(Date.UTC(y, m, d + 1, 5, 0, 0, 0)).toISOString();
}

function toColDateStr(isoStr) {
    // ISO UTC → fecha YYYY-MM-DD en Colombia (UTC-5)
    const d = new Date(new Date(isoStr).getTime() - 5 * 3600_000);
    return d.toISOString().slice(0, 10);
}

function getRango(p) {
    if (p === 'custom') {
        const ini = new Date($fechaIni.value + 'T05:00:00Z').toISOString();
        const finD = new Date($fechaFin.value + 'T05:00:00Z');
        finD.setUTCDate(finD.getUTCDate() + 1);
        return { ini, fin: finD.toISOString() };
    }

    const fin = new Date().toISOString();
    const col = new Date(Date.now() - 5 * 3600_000);
    const cy  = col.getUTCFullYear();
    const cm  = col.getUTCMonth();
    const cd  = col.getUTCDate();

    const ini = {
        'hoy':  colIni(cy, cm, cd),
        'sem':  colIni(cy, cm, cd - 6),
        'mes':  colIni(cy, cm, 1),
        'anio': colIni(cy, 0, 1),
        'max':  colIni(2024, 0, 1),
    }[p];

    return { ini, fin };
}

// ── Date range inputs ─────────────────────────────────────────
const $fechaIni = document.getElementById('mc-fecha-ini');
const $fechaFin = document.getElementById('mc-fecha-fin');

const todayCol = toColDateStr(new Date().toISOString());
$fechaIni.max = todayCol;
$fechaFin.max = todayCol;

function syncDateInputs(ini, fin) {
    $fechaIni.value = toColDateStr(ini);
    $fechaFin.value = toColDateStr(fin);
}

$fechaIni.addEventListener('change', () => {
    if ($fechaFin.value && $fechaIni.value > $fechaFin.value) $fechaFin.value = $fechaIni.value;
    onCustomRange();
});
$fechaFin.addEventListener('change', () => {
    if ($fechaIni.value && $fechaFin.value < $fechaIni.value) $fechaIni.value = $fechaFin.value;
    onCustomRange();
});

function onCustomRange() {
    if (!$fechaIni.value || !$fechaFin.value) return;
    document.querySelector('.mc-chip.active')?.classList.remove('active');
    _periodo = 'custom';
    cargar();
}

// ── Period chips ──────────────────────────────────────────────
document.querySelectorAll('.mc-chip').forEach(btn =>
    btn.addEventListener('click', () => {
        document.querySelector('.mc-chip.active')?.classList.remove('active');
        btn.classList.add('active');
        _periodo = btn.dataset.p;
        // Año / Máx → granularidad mensual automáticamente
        if ((_periodo === 'anio' || _periodo === 'max') && _granularidad === 'dia') {
            $granularidad.value = 'mes';
            _granularidad = 'mes';
        }
        const { ini, fin } = getRango(_periodo);
        syncDateInputs(ini, fin);
        cargar();
    })
);

// Inicializar inputs con el período por defecto (30d)
syncDateInputs(...Object.values(getRango(_periodo)));

// ── Formatos ──────────────────────────────────────────────────
const fmtNum  = n => new Intl.NumberFormat('es-CO').format(n);
const fmtPeso = n => '$\u00a0' + new Intl.NumberFormat('es-CO').format(Math.round(n));
const fmtPct  = (a, b) => b > 0 ? (a / b * 100).toFixed(1) + '%' : '0%';
// Formato compacto para labels de gráficas: 272k, 1.5M, 850
const fmtLbl  = v => v >= 1_000_000 ? (v/1_000_000).toFixed(1).replace('.0','')+'M'
                   : v >= 1_000     ? Math.round(v/1_000)+'k'
                   : String(Math.round(v));

// ── Indicador de cambio vs período anterior ────────────────────
// invertir=true: subir es malo (cancelados)
function fmtCambio(actual, anterior, invertir = false) {
    if (!anterior || anterior === 0) {
        return `<span class="mc-change neutral">— sin datos previos</span>`;
    }
    const pct  = ((actual - anterior) / anterior * 100);
    const sube = pct > 0;
    const bueno = invertir ? !sube : sube;
    const cls   = pct === 0 ? 'neutral' : bueno ? 'positive' : 'negative';
    const signo = sube ? '+' : '';
    return `<span class="mc-change ${cls}">${signo}${pct.toFixed(1)}% vs. anterior</span>`;
}

// ── Filtro sede efectivo ───────────────────────────────────────
function _sedeParam() {
    if (_sede) return _sede;
    return null;
}

// ── Helpers agregación por ciudad ─────────────────────────────
// Cuando hay ciudad pero no sede específica, llamamos al RPC por
// cada sede de la ciudad y sumamos los resultados en JS.

function _sedesDeciudad(ciudad) {
    return _sedesFiltradas
        .filter(s => getCiudadDeSede(s.name) === ciudad)
        .map(s => s.name.toLowerCase());
}

function _mergeEvol(datasets) {
    const map = new Map();
    for (const rows of datasets) {
        for (const r of (rows || [])) {
            const e = map.get(r.periodo) ?? { periodo: r.periodo, pedidos: 0, ventas: 0 };
            e.pedidos += +(r.pedidos || 0);
            e.ventas  += +(r.ventas  || 0);
            map.set(r.periodo, e);
        }
    }
    return [...map.values()].sort((a, b) => a.periodo.localeCompare(b.periodo));
}

function _mergeKpis(arr) {
    const s = { ventas_total: 0, pedidos_total: 0, domicilios: 0,
                valor_domicilios: 0, cancelados: 0, total_con_cancelados: 0 };
    for (const d of (arr || [])) {
        if (!d) continue;
        s.ventas_total         += +(d.ventas_total         || 0);
        s.pedidos_total        += +(d.pedidos_total        || 0);
        s.domicilios           += +(d.domicilios           || 0);
        s.valor_domicilios     += +(d.valor_domicilios     || 0);
        s.cancelados           += +(d.cancelados           || 0);
        s.total_con_cancelados += +(d.total_con_cancelados || 0);
    }
    s.ticket_promedio = s.pedidos_total > 0 ? s.ventas_total / s.pedidos_total : 0;
    return s;
}

async function _fetchEvolCiudad(ini, fin, agrupacion) {
    const sedes = _sedesDeciudad(_ciudad);
    const res = await Promise.all(sedes.map(s =>
        supabase.rpc('metricas_cc_evolucion', { p_fecha_ini: ini, p_fecha_fin: fin, p_sede: s, p_agrupacion: agrupacion })
    ));
    return _mergeEvol(res.map(r => r.data || []));
}

async function _fetchKpisCiudad(ini, fin) {
    const sedes = _sedesDeciudad(_ciudad);
    const res = await Promise.all(sedes.map(s =>
        supabase.rpc('metricas_cc_resumen', { p_fecha_ini: ini, p_fecha_fin: fin, p_sede: s })
    ));
    return {
        actual:   _mergeKpis(res.map(r => r.data?.actual)),
        anterior: _mergeKpis(res.map(r => r.data?.anterior)),
    };
}

function _mergeHeatmap(datasets) {
    const map = new Map();
    for (const rows of datasets) {
        for (const r of (rows || [])) {
            const key = `${r.dow}-${r.hora}`;
            const e = map.get(key) ?? { dow: r.dow, hora: r.hora, pedidos: 0 };
            e.pedidos += +(r.pedidos || 0);
            map.set(key, e);
        }
    }
    return [...map.values()];
}

async function _fetchHeatmapCiudad(ini, fin) {
    const sedes = _sedesDeciudad(_ciudad);
    const res = await Promise.all(sedes.map(s =>
        supabase.rpc('metricas_cc_heatmap', { p_fecha_ini: ini, p_fecha_fin: fin, p_sede: s })
    ));
    return _mergeHeatmap(res.map(r => r.data || []));
}

// ── Carga (selectiva por sección activa) ──────────────────────
async function cargar() {
    const { ini, fin } = getRango(_periodo);
    const sedeP = _sedeParam();

    if (_seccionActiva === 'sec-kpis') {
        await cargarResumen(ini, fin, sedeP);

    } else if (_seccionActiva === 'sec-graficas') {
        await cargarGraficas(ini, fin, sedeP);

    } else if (_seccionActiva === 'sec-geo') {
        await cargarGeo(ini, fin, sedeP);

    } else if (_seccionActiva === 'sec-productos') {
        await cargarProductos(ini, fin, sedeP);

    } else if (_seccionActiva === 'sec-promos') {
        await cargarPromos(ini, fin, sedeP);

    } else if (_seccionActiva === 'sec-dias-mes') {
        await cargarDiasMes(ini, fin, sedeP);

    } else if (_seccionActiva === 'sec-comparativo') {
        await cargarComparativo(ini, fin);
    }
}

// ── SVGs ──────────────────────────────────────────────────────
const SVG = {
    pedidos: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/>
        <rect x="9" y="3" width="6" height="4" rx="1"/>
        <path d="M9 12l2 2 4-4"/></svg>`,

    domicilios: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round">
        <rect x="1" y="3" width="15" height="13" rx="1"/>
        <path d="M16 8h4l3 3v5h-7V8z"/>
        <circle cx="5.5" cy="18.5" r="2.5"/>
        <circle cx="18.5" cy="18.5" r="2.5"/></svg>`,

    ventas: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round">
        <polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/>
        <polyline points="17 6 23 6 23 12"/></svg>`,

    ticket: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round">
        <line x1="12" y1="1" x2="12" y2="23"/>
        <path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>`,

    vdom: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/>
        <circle cx="12" cy="9" r="2.5"/></svg>`,

    cancelados: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <line x1="15" y1="9" x2="9" y2="15"/>
        <line x1="9" y1="9" x2="15" y2="15"/></svg>`,
};

// ── Render tarjetas ───────────────────────────────────────────
function renderKpis(data) {
    const a  = data.actual;
    const p  = data.anterior;
    const pctCancel = fmtPct(a.cancelados, a.total_con_cancelados);
    const recoger   = a.pedidos_total - a.domicilios;

    const cards = [
        {
            svg: SVG.ventas, color: '#27ae60', bg: '#e8f8ef',
            label:  'Ventas totales',
            value:  fmtPeso(a.ventas_total),
            sub:    'suma de pedidos completados',
            cambio: fmtCambio(a.ventas_total, p.ventas_total),
        },
        {
            svg: SVG.pedidos, color: '#2980b9', bg: '#e3f1fb',
            label:  'Pedidos',
            value:  fmtNum(a.pedidos_total),
            sub:    `${fmtNum(a.total_con_cancelados)} recibidos en total`,
            cambio: fmtCambio(a.pedidos_total, p.pedidos_total),
        },
        {
            svg: SVG.domicilios, color: '#e67e22', bg: '#fdf0e0',
            label:  'Domicilios',
            value:  fmtNum(a.domicilios),
            sub:    `${fmtNum(recoger)} para recoger en sede`,
            cambio: fmtCambio(a.domicilios, p.domicilios),
        },
        {
            svg: SVG.ticket, color: '#8e44ad', bg: '#f3e8fa',
            label:  'Ticket promedio',
            value:  fmtPeso(a.ticket_promedio),
            sub:    'valor promedio por pedido',
            cambio: fmtCambio(a.ticket_promedio, p.ticket_promedio),
        },
        {
            svg: SVG.vdom, color: '#16a085', bg: '#e8f7f4',
            label:  'Valor domicilios',
            value:  fmtPeso(a.valor_domicilios),
            sub:    'cobrado en fletes',
            cambio: fmtCambio(a.valor_domicilios, p.valor_domicilios),
        },
        {
            svg: SVG.cancelados, color: '#e74c3c', bg: '#fce8e8',
            label:  'Cancelados',
            value:  fmtNum(a.cancelados),
            sub:    `${pctCancel} del total recibido`,
            cambio: fmtCambio(a.cancelados, p.cancelados, true),
        },
    ];

    document.getElementById('mc-kpis').innerHTML = cards.map(c => `
        <div class="mc-card">
            <div class="mc-card-head">
                <div class="mc-card-icon" style="background:${c.bg};color:${c.color}">
                    ${c.svg}
                </div>
                <span class="mc-card-label">${c.label}</span>
            </div>
            <div class="mc-card-value">${c.value}</div>
            <div class="mc-card-cambio">${c.cambio}</div>
            <div class="mc-card-sub">${c.sub}</div>
        </div>
    `).join('');
}

function setEsqueleto() {
    document.getElementById('mc-kpis').innerHTML =
        Array(6).fill('<div class="mc-card mc-skel"></div>').join('');
}

// ── Gráficas ──────────────────────────────────────────────────
const MESES_ABREV  = ['', 'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

let _chartDias     = null;
let _chartEvol     = null;
let _chartVentas   = null;
let _chartCiudades = null;
let _chartCrec     = null;
let _chartDiasMode = 'pedidos'; // 'ventas' | 'pedidos'
let _dailyEvol     = [];       // datos del período actual para el toggle

let _resChartDias   = null;
let _resChartEvol   = null;
let _resChartVentas = null;
let _resChartCrec   = null;
let _resDailyEvol   = [];
let _resDiasMode    = 'pedidos';

let _hmModo      = 'promedio'; // 'total' | 'promedio'
let _hmSemOffset = 0;          // 0=sem actual, -1=anterior… null=período global

function getAgrupacion(p) {
    if (_granularidad !== 'auto') return _granularidad;
    return { 'hoy': 'dia', 'sem': 'dia', 'mes': 'dia', 'anio': 'mes', 'max': 'mes' }[p] || 'mes';
}

function fmtLabel(str, agrupacion) {
    if (agrupacion === 'mes') {
        const [, m] = str.split('-');
        return MESES_ABREV[parseInt(m)];
    }
    if (agrupacion === 'semana') {
        const [, w] = str.split('-');
        return `S${parseInt(w)}`;
    }
    const [, m, d] = str.split('-');
    return `${d}/${m}`;
}

function destroyCharts() {
    _chartDias?.destroy();     _chartDias     = null;
    _chartEvol?.destroy();     _chartEvol     = null;
    _chartVentas?.destroy();   _chartVentas   = null;
    _chartCiudades?.destroy(); _chartCiudades = null;
}

function destroyResCharts() {
    _resChartDias?.destroy();   _resChartDias   = null;
    _resChartEvol?.destroy();   _resChartEvol   = null;
    _resChartVentas?.destroy(); _resChartVentas = null;
    _resChartCrec?.destroy();   _resChartCrec   = null;
}

// Desplaza un rango ISO exactamente 1 año hacia atrás
function _rangoPrevAnio(ini, fin) {
    const a = new Date(ini); a.setUTCFullYear(a.getUTCFullYear() - 1);
    const b = new Date(fin); b.setUTCFullYear(b.getUTCFullYear() - 1);
    return { ini: a.toISOString(), fin: b.toISOString() };
}

function _anioDeIso(iso) {
    return new Date(iso).getUTCFullYear();
}

// Datalabels deshabilitado globalmente; se activa por chart en resumen
Chart.defaults.set('plugins.datalabels', { display: false });

const LEGEND_OPTS = {
    display: true,
    position: 'top',
    labels: { font: { size: 11 }, boxWidth: 12, color: '#666', padding: 12 },
};

const CHART_DEFAULTS = {
    plugins: { legend: { display: false } },
    scales: {
        y: { grid: { color: '#f5f5f5' }, ticks: { font: { size: 11 }, color: '#aaa' } },
        x: { grid: { display: false },   ticks: { font: { size: 11 }, color: '#888' } },
    },
    animation: { duration: 400 },
};

async function cargarGraficas(ini, fin, sedeP) {
    const agrupacion  = getAgrupacion(_periodo);
    const anioAct     = _anioDeIso(ini);
    const anioPrev    = anioAct - 1;
    const usaCiudad   = _ciudad && !_sede;

    let dataEvol, dataEvolPv;
    if (usaCiudad) {
        const prev = _rangoPrevAnio(ini, fin);
        [dataEvol, dataEvolPv] = await Promise.all([
            _fetchEvolCiudad(ini, fin, agrupacion),
            _vsAnio ? _fetchEvolCiudad(prev.ini, prev.fin, agrupacion) : Promise.resolve([]),
        ]);
    } else {
        const promesas = [
            supabase.rpc('metricas_cc_evolucion', { p_fecha_ini: ini, p_fecha_fin: fin, p_sede: sedeP, p_agrupacion: agrupacion }),
        ];
        if (_vsAnio) {
            const prev = _rangoPrevAnio(ini, fin);
            promesas.push(supabase.rpc('metricas_cc_evolucion', {
                p_fecha_ini: prev.ini, p_fecha_fin: prev.fin, p_sede: sedeP, p_agrupacion: agrupacion,
            }));
        }
        const results = await Promise.all(promesas);
        dataEvol   = results[0].data;
        dataEvolPv = _vsAnio ? (results[1]?.data ?? []) : [];
    }

    destroyCharts();

    if (!dataEvol?.length) return;

    // ── Chart 1: Comportamiento diario (toggle Ventas/Pedidos) ─
    _dailyEvol = dataEvol;
    const labelsD = dataEvol.map(r => fmtLabel(r.periodo, agrupacion));
    const campoD  = _chartDiasMode === 'ventas' ? 'ventas' : 'pedidos';

    document.getElementById('sub-diario').textContent =
        agrupacion === 'dia' ? `Día a día — ${anioAct}` : `Mensual — ${anioAct}`;

    _chartDias = new Chart(document.getElementById('chart-dias'), {
        type: 'line',
        data: {
            labels: labelsD,
            datasets: [{
                label: _chartDiasMode === 'ventas' ? 'Ventas ($)' : 'Pedidos',
                data: dataEvol.map(r => r[campoD]),
                borderColor: '#3a6b35',
                backgroundColor: 'rgba(58,107,53,0.07)',
                borderWidth: 2.5,
                pointRadius: agrupacion === 'dia' ? 0 : 3,
                pointHoverRadius: 4,
                pointBackgroundColor: '#3a6b35',
                tension: 0.45,
                fill: true,
            }],
        },
        options: {
            ...CHART_DEFAULTS,
            layout: { padding: { top: 24 } },
            plugins: {
                legend: { display: false },
                datalabels: {
                    display: agrupacion === 'mes',
                    anchor: 'end',
                    align: 'top',
                    offset: 2,
                    font: { size: 10, weight: '700' },
                    color: '#3a6b35',
                    formatter: v => _chartDiasMode === 'ventas' ? '$' + fmtLbl(v) : fmtLbl(v),
                },
            },
            scales: {
                ...CHART_DEFAULTS.scales,
                y: {
                    ...CHART_DEFAULTS.scales.y,
                    ticks: {
                        font: { size: 11 }, color: '#aaa',
                        callback: _chartDiasMode === 'ventas'
                            ? v => '$' + Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 0 }).format(v)
                            : v => v,
                    },
                },
                x: { ...CHART_DEFAULTS.scales.x, ticks: { font: { size: 10 }, color: '#888', maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } },
            },
        },
    });

    const labels = dataEvol.map(r => fmtLabel(r.periodo, agrupacion));

    // ── Chart 2: Evolución mensual de pedidos ─────────────
    const datasetsPedidos = [
        {
            label: String(anioAct),
            data: dataEvol.map(r => r.pedidos),
            backgroundColor: '#3a6b35',
            borderRadius: 4,
            borderSkipped: false,
        },
    ];
    if (_vsAnio && dataEvolPv.length) {
        datasetsPedidos.push({
            label: String(anioPrev),
            data: dataEvolPv.map(r => r.pedidos),
            backgroundColor: '#c5dfc5',
            borderRadius: 4,
            borderSkipped: false,
        });
    }

    document.getElementById('sub-evolucion').textContent =
        _vsAnio ? `Comparativo anual ${anioAct} vs. ${anioPrev}` : String(anioAct);

    _chartEvol = new Chart(document.getElementById('chart-evolucion'), {
        type: 'bar',
        data: { labels, datasets: datasetsPedidos },
        options: {
            ...CHART_DEFAULTS,
            layout: { padding: { top: 24 } },
            plugins: {
                legend: { ...LEGEND_OPTS, display: _vsAnio },
                datalabels: {
                    display: true,
                    anchor: 'end',
                    align: 'top',
                    offset: 2,
                    font: { size: 10, weight: '700' },
                    color: ctx => ctx.datasetIndex === 0 ? '#3a6b35' : '#95b895',
                    formatter: (v, ctx) => ctx.datasetIndex === 0 ? fmtNum(v) : null,
                },
            },
            scales: {
                ...CHART_DEFAULTS.scales,
                x: { ...CHART_DEFAULTS.scales.x, ticks: { font: { size: 10 }, color: '#888', maxRotation: 45 } },
            },
        },
    });

    // ── Chart 3: Evolución mensual de ventas ───────────────
    const fmtCompact = v => '$' + Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 }).format(v);

    const datasetsVentas = [
        {
            label: String(anioAct),
            data: dataEvol.map(r => r.ventas),
            borderColor: '#3a6b35',
            backgroundColor: 'rgba(58,107,53,0.08)',
            borderWidth: 2.5,
            pointRadius: 3,
            pointBackgroundColor: '#3a6b35',
            tension: 0.4,
            fill: true,
        },
    ];
    if (_vsAnio && dataEvolPv.length) {
        datasetsVentas.push({
            label: String(anioPrev),
            data: dataEvolPv.map(r => r.ventas),
            borderColor: '#a8c8a0',
            backgroundColor: 'transparent',
            borderWidth: 1.5,
            borderDash: [5, 3],
            pointRadius: 2,
            pointBackgroundColor: '#a8c8a0',
            tension: 0.4,
            fill: false,
        });
    }

    document.getElementById('sub-ventas').textContent =
        _vsAnio ? `${anioAct} vs. ${anioPrev} — Millones COP` : String(anioAct);

    _chartVentas = new Chart(document.getElementById('chart-ventas'), {
        type: 'line',
        data: { labels, datasets: datasetsVentas },
        options: {
            ...CHART_DEFAULTS,
            layout: { padding: { top: 24 } },
            plugins: {
                legend: { ...LEGEND_OPTS, display: _vsAnio },
                datalabels: {
                    display: agrupacion === 'mes',
                    anchor: 'end',
                    align: 'top',
                    offset: 2,
                    font: { size: 10, weight: '700' },
                    color: ctx => ctx.datasetIndex === 0 ? '#3a6b35' : '#a8c8a0',
                    formatter: (v, ctx) => ctx.datasetIndex === 0 ? '$' + fmtLbl(v) : null,
                },
            },
            scales: {
                ...CHART_DEFAULTS.scales,
                y: {
                    ...CHART_DEFAULTS.scales.y,
                    ticks: { font: { size: 11 }, color: '#aaa', callback: fmtCompact },
                },
                x: { ...CHART_DEFAULTS.scales.x, ticks: { font: { size: 10 }, color: '#888', maxRotation: 45 } },
            },
        },
    });
}

// ── Tablas ────────────────────────────────────────────────────
const RANK_COLOR = ['#f39c12', '#95a5a6', '#cd7f32'];

async function cargarProductos(ini, fin, sedeP) {
    const { data, error } = await supabase.rpc('metricas_cc_top_productos',
        { p_fecha_ini: ini, p_fecha_fin: fin, p_sede: sedeP });
    if (error) { console.error(error); return; }
    if (data) renderTablaProductos(data);
}

async function cargarGeo(ini, fin, sedeP) {
    const prevRng = _rangoPrevAnio(ini, fin);

    const [{ data, error }, { data: dataPrev }] = await Promise.all([
        supabase.rpc('metricas_cc_por_sede', { p_fecha_ini: ini,          p_fecha_fin: fin }),
        supabase.rpc('metricas_cc_por_sede', { p_fecha_ini: prevRng.ini,  p_fecha_fin: prevRng.fin }),
    ]);
    if (error) { console.error(error); return; }

    const _excluir = r => !SEDES_EXCLUIDAS.includes(r.sede.toLowerCase());
    const filtrada     = (data     ?? []).filter(_excluir).filter(r => !_ciudad || getCiudadDeSede(r.sede) === _ciudad);
    const filtradaPrev = (dataPrev ?? []).filter(_excluir).filter(r => !_ciudad || getCiudadDeSede(r.sede) === _ciudad);

    renderTablaSede(filtrada);
    renderCiudades(filtrada);
    renderCrecimiento(filtrada, filtradaPrev ?? [], ini);
    await cargarHeatmap(ini, fin, sedeP);
}

// ── Heat map hora × día ───────────────────────────────────────
const DIAS_HM  = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

// Cuenta cuántas veces aparece cada día de semana en el rango
function _contarDiasSemana(ini, fin) {
    const counts = new Array(7).fill(0);
    const end = new Date(fin);
    for (let d = new Date(ini); d < end; d.setUTCDate(d.getUTCDate() + 1)) {
        counts[d.getUTCDay()]++;
    }
    return counts;
}

// Rango de una semana específica (offset 0 = semana actual, -1 = anterior…)
function _getSemanaRango(offset) {
    const MESES_C = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
    const col = new Date(Date.now() - 5 * 3600_000);
    const sun = new Date(Date.UTC(col.getUTCFullYear(), col.getUTCMonth(), col.getUTCDate() - col.getUTCDay()));
    sun.setUTCDate(sun.getUTCDate() + offset * 7);
    const sat = new Date(sun);
    sat.setUTCDate(sun.getUTCDate() + 6);
    const ini   = colIni(sun.getUTCFullYear(), sun.getUTCMonth(), sun.getUTCDate());
    const fin   = colFin(sat.getUTCFullYear(), sat.getUTCMonth(), sat.getUTCDate());
    const d1 = sun.getUTCDate(), m1 = sun.getUTCMonth();
    const d2 = sat.getUTCDate(), m2 = sat.getUTCMonth();
    const label = m1 === m2
        ? `${d1}–${d2} ${MESES_C[m2]}`
        : `${d1} ${MESES_C[m1]} – ${d2} ${MESES_C[m2]}`;
    return { ini, fin, label };
}

// Devuelve el rango efectivo del heatmap (semana específica o período global)
function _hmRango(ini, fin) {
    return _hmSemOffset === null ? { ini, fin } : _getSemanaRango(_hmSemOffset);
}

// Convierte hora 0-23 a formato 12h AM/PM
const hora12 = h => {
    if (h === 0)  return '12:00 AM';
    if (h < 12)   return `${h}:00 AM`;
    if (h === 12) return '12:00 PM';
    return `${h - 12}:00 PM`;
};

// Formato para valores del heatmap: enteros sin decimales, promedios con 1
const fmtHm = v => {
    if (v === 0) return '';
    if (v >= 1000) return fmtLbl(v);
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
};

// Sincroniza las etiquetas y estado visual de todos los controles del heatmap
function _updateHmNavLabels() {
    const activa = _hmSemOffset !== null;
    const label  = activa ? _getSemanaRango(_hmSemOffset).label : 'Período';
    document.querySelectorAll('.mc-hm-nav-lbl').forEach(el => {
        el.textContent = label;
        el.classList.toggle('mc-hm-semana-activa', activa);
    });
    document.querySelectorAll('.mc-hm-clear').forEach(el => {
        el.style.display = activa ? '' : 'none';
    });
    document.querySelectorAll('.mc-hm-modo').forEach(el => {
        el.style.display = activa ? 'none' : 'flex';
    });
    document.querySelectorAll('.mc-hm-next').forEach(el => {
        el.disabled = !activa || _hmSemOffset >= 0;
    });
}

// Recarga solo el heatmap sin tocar los demás charts
async function _recargarHeatmap() {
    const { ini, fin } = getRango(_periodo);
    const sedeP = _sedeParam();
    const rng   = _hmRango(ini, fin);
    const usaCiudad = _ciudad && !_sede;
    const data = usaCiudad
        ? await _fetchHeatmapCiudad(rng.ini, rng.fin)
        : await supabase.rpc('metricas_cc_heatmap', { p_fecha_ini: rng.ini, p_fecha_fin: rng.fin, p_sede: sedeP }).then(r => r.data || []);
    if (_seccionActiva === 'sec-geo') {
        renderHeatmap(data, rng.ini, rng.fin);
    } else if (_seccionActiva === 'sec-kpis') {
        _renderResHeatmap(data, rng.ini, rng.fin);
    }
}
const HORAS_HM = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0];

async function cargarHeatmap(ini, fin, sedeP) {
    document.getElementById('sub-heatmap').textContent = 'Cargando…';
    const rng = _hmRango(ini, fin);
    const usaCiudad = _ciudad && !_sede;
    const data = usaCiudad
        ? await _fetchHeatmapCiudad(rng.ini, rng.fin)
        : await supabase.rpc('metricas_cc_heatmap', { p_fecha_ini: rng.ini, p_fecha_fin: rng.fin, p_sede: sedeP }).then(r => r.data || []);
    renderHeatmap(data, rng.ini, rng.fin);
}

function renderHeatmap(data, ini, fin) {
    const matrix = Array.from({ length: 7 }, () => new Array(24).fill(0));
    data.forEach(r => { matrix[r.dow][r.hora] = Number(r.pedidos); });

    const diaCount = _hmSemOffset !== null ? null : _contarDiasSemana(ini, fin);
    const usarProm = _hmModo === 'promedio' && diaCount !== null;
    const getVal   = (dow, h) => {
        const t = matrix[dow][h];
        return usarProm && diaCount[dow] > 0 ? +(t / diaCount[dow]).toFixed(2) : t;
    };

    const allVals = DIAS_HM.flatMap((_, dow) => HORAS_HM.map(h => getVal(dow, h)));
    const maxVal  = Math.max(1, ...allVals);

    const modoLbl = _hmSemOffset !== null
        ? _getSemanaRango(_hmSemOffset).label
        : _hmModo === 'promedio' ? 'Promedio por semana' : 'Total acumulado';
    document.getElementById('sub-heatmap').textContent = `Hora Colombia · ${modoLbl}`;

    let html = '';
    html += '<div class="mc-hm-dia-hdr">DÍA</div>';
    html += '<div class="mc-hm-hora-hdr">HORA</div>';
    html += '<div class="mc-hm-corner"></div>';
    HORAS_HM.forEach(h => {
        html += `<div class="mc-hm-hour-lbl">${String(h).padStart(2, '0')}</div>`;
    });

    matrix.forEach((row, dow) => {
        html += `<div class="mc-hm-day-lbl">${DIAS_HM[dow]}</div>`;
        HORAS_HM.forEach(h => {
            const val      = getVal(dow, h);
            const alpha    = val === 0 ? 0.04 : 0.1 + (val / maxVal) * 0.82;
            const bg       = `rgba(58,107,53,${alpha.toFixed(2)})`;
            const title    = `${DIAS_HM[dow]} ${hora12(h)}\n${usarProm ? val.toFixed(1)+' prom.' : fmtNum(val)+' pedidos'}`;
            const lbl      = fmtHm(val);
            const txtColor = alpha > 0.45 ? '#fff' : '#2d5a28';
            html += `<div class="mc-hm-cell" style="background:${bg}" title="${title}">${lbl ? `<span class="mc-hm-val" style="color:${txtColor}">${lbl}</span>` : ''}</div>`;
        });
    });

    document.getElementById('mc-heatmap').innerHTML = html;
}

function renderTablaProductos(data) {
    const filaUni = (r, i) => `
        <tr>
            <td class="mc-rank" style="${i < 3 ? `color:${RANK_COLOR[i]}` : ''}">${i + 1}</td>
            <td class="mc-nombre">${r.nombre}</td>
            <td class="num">${fmtNum(r.unidades)}</td>
            <td class="num mc-dim">${fmtPeso(r.valor)}</td>
        </tr>`;

    const filaVal = (r, i) => `
        <tr>
            <td class="mc-rank" style="${i < 3 ? `color:${RANK_COLOR[i]}` : ''}">${i + 1}</td>
            <td class="mc-nombre">${r.nombre}</td>
            <td class="num">${fmtPeso(r.valor)}</td>
            <td class="num mc-dim">${fmtNum(r.unidades)} uds.</td>
        </tr>`;

    document.querySelector('#tbl-unidades tbody').innerHTML =
        (data.por_unidades || []).map(filaUni).join('') || '<tr><td colspan="4" class="mc-dim" style="text-align:center;padding:16px">Sin datos</td></tr>';
    document.querySelector('#tbl-valor tbody').innerHTML =
        (data.por_valor || []).map(filaVal).join('') || '<tr><td colspan="4" class="mc-dim" style="text-align:center;padding:16px">Sin datos</td></tr>';
}

function renderTablaSede(data) {
    document.querySelector('#tbl-sede tbody').innerHTML = data.length
        ? data.map(r => `
            <tr>
                <td class="mc-nombre">${r.sede}</td>
                <td class="num">${fmtNum(r.pedidos)}</td>
                <td class="num mc-pct-bar" data-pct="${r.pct_pedidos}">${r.pct_pedidos}%</td>
                <td class="num">${fmtNum(r.domicilios)}</td>
                <td class="num">${fmtPeso(r.ventas)}</td>
                <td class="num mc-pct-bar" data-pct="${r.pct_ventas}">${r.pct_ventas}%</td>
            </tr>`).join('')
        : '<tr><td colspan="6" class="mc-dim" style="text-align:center;padding:16px">Sin datos</td></tr>';
}

// ── Promos ────────────────────────────────────────────────────
async function cargarPromos(ini, fin, sedeP) {
    const { data, error } = await supabase.rpc('metricas_cc_promos', {
        p_fecha_ini: ini, p_fecha_fin: fin, p_sede: sedeP,
    });
    if (error) { console.error(error); return; }
    renderPromos(data || []);
}

function renderPromos(data) {
    const tbody = document.querySelector('#tbl-promos tbody');
    if (!data.length) {
        tbody.innerHTML = '<tr><td colspan="3" class="mc-dim" style="text-align:center;padding:16px">Sin datos de promos en este período</td></tr>';
        return;
    }

    // Agrupar por promo preservando el orden (ya viene ordenado por total DESC)
    const grupos = new Map();
    data.forEach(r => {
        if (!grupos.has(r.promo)) grupos.set(r.promo, []);
        grupos.get(r.promo).push(r);
    });

    const filas = [];
    grupos.forEach((sedes, promo) => {
        const total = sedes.reduce((s, r) => s + r.pedidos, 0);

        if (sedes.length === 1) {
            // Una sola sede: fila simple
            filas.push(`
                <tr>
                    <td class="mc-nombre">${promo}</td>
                    <td class="mc-dim">${sedes[0].sede}</td>
                    <td class="num">${fmtNum(sedes[0].pedidos)}</td>
                </tr>`);
        } else {
            // Varias sedes: fila de grupo + detalle por sede
            filas.push(`
                <tr class="mc-promo-group">
                    <td class="mc-nombre" colspan="2">${promo}</td>
                    <td class="num"><strong>${fmtNum(total)}</strong></td>
                </tr>`);
            sedes.forEach(r => filas.push(`
                <tr class="mc-promo-sede">
                    <td></td>
                    <td class="mc-dim">${r.sede}</td>
                    <td class="num">${fmtNum(r.pedidos)}</td>
                </tr>`));
        }
    });

    tbody.innerHTML = filas.join('');
}

// ── Donut por ciudad ──────────────────────────────────────────
function renderCiudades(dataSede) {
    // Acumular dinámicamente por ciudad
    const acum = {};
    dataSede.forEach(r => {
        const c = getCiudadDeSede(r.sede);
        if (!acum[c]) acum[c] = { domicilios: 0, pedidos: 0, ventas: 0 };
        acum[c].domicilios += r.domicilios    || 0;
        acum[c].pedidos    += r.pedidos       || 0;
        acum[c].ventas     += Number(r.ventas) || 0;
    });

    const ciudades = Object.keys(acum);
    const colores  = ciudades.map((_, i) => CIUDAD_COLORS[i % CIUDAD_COLORS.length]);
    const total    = ciudades.reduce((s, c) => s + acum[c].domicilios, 0);

    _chartCiudades?.destroy();
    _chartCiudades = new Chart(document.getElementById('chart-ciudades'), {
        type: 'doughnut',
        data: {
            labels: ciudades,
            datasets: [{
                data: ciudades.map(c => acum[c].domicilios),
                backgroundColor: colores,
                borderWidth: 0,
                hoverOffset: 6,
            }],
        },
        plugins: [{
            id: 'centerText',
            beforeDraw(chart) {
                const { ctx, chartArea: { width, height, left, top } } = chart;
                ctx.save();
                const cx = left + width / 2;
                const cy = top + height / 2;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.font = '800 18px Inter, sans-serif';
                ctx.fillStyle = '#1a1a1a';
                ctx.fillText(fmtNum(total), cx, cy - 9);
                ctx.font = '11px Inter, sans-serif';
                ctx.fillStyle = '#aaa';
                ctx.fillText('domicilios', cx, cy + 10);
                ctx.restore();
            },
        }],
        options: {
            cutout: '65%',
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: ctx => ` ${fmtNum(ctx.parsed)} domicilios`,
                    },
                },
            },
            animation: { duration: 400 },
        },
    });

    document.getElementById('mc-ciudad-leyenda').innerHTML = ciudades.map((nombre, i) => {
        const d   = acum[nombre];
        const pct = total > 0 ? (d.domicilios / total * 100).toFixed(1) : '0.0';
        return `
            <div class="mc-ciudad-item">
                <span class="mc-ciudad-dot" style="background:${colores[i]}"></span>
                <span class="mc-ciudad-label">${nombre}</span>
                <span class="mc-ciudad-val">${fmtNum(d.domicilios)}</span>
                <span class="mc-dim">${pct}%</span>
            </div>`;
    }).join('');
}

// ── Crecimiento por sede ──────────────────────────────────────
function renderCrecimiento(dataAct, dataPrev, ini) {
    const prevMap = Object.fromEntries((dataPrev || []).map(r => [r.sede.toLowerCase(), Number(r.ventas)]));

    const rows = dataAct
        .map(r => {
            const prevVentas = prevMap[r.sede.toLowerCase()];
            if (!prevVentas) return null;
            const pct = (Number(r.ventas) - prevVentas) / prevVentas * 100;
            return { sede: r.sede, pct: parseFloat(pct.toFixed(1)) };
        })
        .filter(Boolean)
        .sort((a, b) => b.pct - a.pct);

    const anioAct = _anioDeIso(ini);
    document.getElementById('sub-crec').textContent = `Ventas ${anioAct} vs. ${anioAct - 1}`;

    _chartCrec?.destroy();
    _chartCrec = null;
    if (!rows.length) return;

    _chartCrec = new Chart(document.getElementById('chart-crec'), {
        type: 'bar',
        data: {
            labels: rows.map(r => r.sede),
            datasets: [{
                data: rows.map(r => r.pct),
                backgroundColor: rows.map(r => r.pct >= 0 ? '#3a6b35' : '#e74c3c'),
                borderRadius: 4,
                borderSkipped: false,
                barThickness: 18,
            }],
        },
        options: {
            indexAxis: 'y',
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: ctx => ` ${ctx.parsed.x > 0 ? '+' : ''}${ctx.parsed.x.toFixed(1)}%`,
                    },
                },
            },
            scales: {
                x: {
                    grid: { color: '#f5f5f5' },
                    ticks: {
                        font: { size: 11 }, color: '#aaa',
                        callback: v => `${v > 0 ? '+' : ''}${v}%`,
                    },
                },
                y: {
                    grid: { display: false },
                    ticks: { font: { size: 11 }, color: '#444' },
                },
            },
            animation: { duration: 400 },
        },
        plugins: [{
            id: 'pctLabel',
            afterDatasetsDraw(chart) {
                const { ctx, data } = chart;
                ctx.save();
                chart.getDatasetMeta(0).data.forEach((bar, i) => {
                    const val = data.datasets[0].data[i];
                    const lbl = `${val > 0 ? '+' : ''}${val.toFixed(1)}%`;
                    const x   = val >= 0 ? bar.x + 4 : bar.x - 4;
                    const align = val >= 0 ? 'left' : 'right';
                    ctx.font = '600 11px Inter, sans-serif';
                    ctx.fillStyle = val >= 0 ? '#3a6b35' : '#e74c3c';
                    ctx.textAlign = align;
                    ctx.textBaseline = 'middle';
                    ctx.fillText(lbl, x, bar.y);
                });
                ctx.restore();
            },
        }],
    });
}

// ── Resumen general (dashboard completo) ──────────────────────
async function cargarResumen(ini, fin, sedeP) {
    setEsqueleto();

    const agrupacion = getAgrupacion(_periodo);
    const anioAct    = _anioDeIso(ini);
    const anioPrev   = anioAct - 1;
    const prevRng    = _rangoPrevAnio(ini, fin);
    const usaCiudad  = _ciudad && !_sede;

    const hmRng = _hmRango(ini, fin);

    // Heatmap: ciudad-aware, siempre resuelve a array
    const hmPromise = usaCiudad
        ? _fetchHeatmapCiudad(hmRng.ini, hmRng.fin)
        : supabase.rpc('metricas_cc_heatmap', { p_fecha_ini: hmRng.ini, p_fecha_fin: hmRng.fin, p_sede: sedeP })
            .then(r => r.data || []);

    // Promesas geo (independientes de ciudad)
    const promesasGeo = [
        supabase.rpc('metricas_cc_por_sede', { p_fecha_ini: ini,         p_fecha_fin: fin }),
        supabase.rpc('metricas_cc_por_sede', { p_fecha_ini: prevRng.ini, p_fecha_fin: prevRng.fin }),
    ];

    let kpiData, dataEvol, dataEvolPv, geoResData, geoPrevResData, hmData;

    if (usaCiudad) {
        [[kpiData, dataEvol, dataEvolPv], [geoResData, geoPrevResData], hmData] = await Promise.all([
            Promise.all([
                _fetchKpisCiudad(ini, fin),
                _fetchEvolCiudad(ini, fin, agrupacion),
                _vsAnio ? _fetchEvolCiudad(prevRng.ini, prevRng.fin, agrupacion) : Promise.resolve([]),
            ]),
            Promise.all(promesasGeo),
            hmPromise,
        ]);
    } else {
        const promesas = [
            supabase.rpc('metricas_cc_resumen',   { p_fecha_ini: ini,         p_fecha_fin: fin,           p_sede: sedeP }),
            supabase.rpc('metricas_cc_evolucion', { p_fecha_ini: ini,         p_fecha_fin: fin,           p_sede: sedeP, p_agrupacion: agrupacion }),
            ...promesasGeo,
            hmPromise,
        ];
        if (_vsAnio) {
            promesas.push(supabase.rpc('metricas_cc_evolucion', {
                p_fecha_ini: prevRng.ini, p_fecha_fin: prevRng.fin, p_sede: sedeP, p_agrupacion: agrupacion,
            }));
        }
        const results  = await Promise.all(promesas);
        const [kpiRes, evolRes, geoR, geoPrevR, hmR, evolPvR] = results;
        kpiData        = kpiRes.error ? null : kpiRes.data;
        dataEvol       = evolRes.data;
        dataEvolPv     = _vsAnio ? (evolPvR?.data ?? []) : [];
        geoResData     = geoR;
        geoPrevResData = geoPrevR;
        hmData         = hmR; // ya es array por el .then()
    }

    if (!kpiData) { console.error('Error cargando KPIs'); }
    else          { renderKpis(kpiData); }

    destroyResCharts();

    if (!dataEvol?.length) return;

    const labels = dataEvol.map(r => fmtLabel(r.periodo, agrupacion));

    // ── Evolución de ventas ────────────────────────────────
    const fmtCompact = v => '$' + Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
    const datasetsVentas = [
        { label: String(anioAct), data: dataEvol.map(r => r.ventas), borderColor: '#3a6b35', backgroundColor: 'rgba(58,107,53,0.08)', borderWidth: 2.5, pointRadius: 3, pointBackgroundColor: '#3a6b35', tension: 0.4, fill: true },
    ];
    if (_vsAnio && dataEvolPv.length) {
        datasetsVentas.push({ label: String(anioPrev), data: dataEvolPv.map(r => r.ventas), borderColor: '#a8c8a0', backgroundColor: 'transparent', borderWidth: 1.5, borderDash: [5, 3], pointRadius: 2, pointBackgroundColor: '#a8c8a0', tension: 0.4, fill: false });
    }
    document.getElementById('res-sub-ventas').textContent =
        _vsAnio ? `${anioAct} vs. ${anioPrev} — Millones COP` : String(anioAct);
    _resChartVentas = new Chart(document.getElementById('chart-res-ventas'), {
        type: 'line',
        data: { labels, datasets: datasetsVentas },
        options: {
            ...CHART_DEFAULTS,
            layout: { padding: { top: 24 } },
            plugins: {
                legend: { ...LEGEND_OPTS, display: _vsAnio },
                datalabels: {
                    display: agrupacion === 'mes',
                    anchor: 'end',
                    align: 'top',
                    offset: 2,
                    font: { size: 10, weight: '700' },
                    color: ctx => ctx.datasetIndex === 0 ? '#3a6b35' : '#a8c8a0',
                    formatter: (v, ctx) => ctx.datasetIndex === 0 ? '$' + fmtLbl(v) : null,
                },
            },
            scales: {
                ...CHART_DEFAULTS.scales,
                y: { ...CHART_DEFAULTS.scales.y, ticks: { font: { size: 11 }, color: '#aaa', callback: fmtCompact } },
                x: { ...CHART_DEFAULTS.scales.x, ticks: { font: { size: 10 }, color: '#888', maxRotation: 45 } },
            },
        },
    });

    // ── Evolución de pedidos ───────────────────────────────
    const datasetsPedidos = [
        { label: String(anioAct), data: dataEvol.map(r => r.pedidos), backgroundColor: '#3a6b35', borderRadius: 4, borderSkipped: false },
    ];
    if (_vsAnio && dataEvolPv.length) {
        datasetsPedidos.push({ label: String(anioPrev), data: dataEvolPv.map(r => r.pedidos), backgroundColor: '#c5dfc5', borderRadius: 4, borderSkipped: false });
    }
    document.getElementById('res-sub-evolucion').textContent =
        _vsAnio ? `Comparativo anual ${anioAct} vs. ${anioPrev}` : String(anioAct);
    _resChartEvol = new Chart(document.getElementById('chart-res-evolucion'), {
        type: 'bar',
        data: { labels, datasets: datasetsPedidos },
        options: {
            ...CHART_DEFAULTS,
            layout: { padding: { top: 24 } },
            plugins: {
                legend: { ...LEGEND_OPTS, display: _vsAnio },
                datalabels: {
                    display: true,
                    anchor: 'end',
                    align: 'top',
                    offset: 2,
                    font: { size: 10, weight: '700' },
                    color: ctx => ctx.datasetIndex === 0 ? '#3a6b35' : '#95b895',
                    formatter: (v, ctx) => ctx.datasetIndex === 0 ? fmtNum(v) : null,
                },
            },
            scales: {
                ...CHART_DEFAULTS.scales,
                x: { ...CHART_DEFAULTS.scales.x, ticks: { font: { size: 10 }, color: '#888', maxRotation: 45 } },
            },
        },
    });

    // ── Comportamiento diario ──────────────────────────────
    _resDailyEvol = dataEvol;
    const labelsD = dataEvol.map(r => fmtLabel(r.periodo, agrupacion));
    const campoD  = _resDiasMode === 'ventas' ? 'ventas' : 'pedidos';
    document.getElementById('res-sub-diario').textContent =
        agrupacion === 'dia' ? `Día a día — ${anioAct}` : `Mensual — ${anioAct}`;
    _resChartDias = new Chart(document.getElementById('chart-res-dias'), {
        type: 'line',
        data: {
            labels: labelsD,
            datasets: [{
                label: _resDiasMode === 'ventas' ? 'Ventas ($)' : 'Pedidos',
                data: dataEvol.map(r => r[campoD]),
                borderColor: '#3a6b35',
                backgroundColor: 'rgba(58,107,53,0.07)',
                borderWidth: 2.5,
                pointRadius: agrupacion === 'dia' ? 0 : 3,
                pointHoverRadius: 4,
                pointBackgroundColor: '#3a6b35',
                tension: 0.45,
                fill: true,
            }],
        },
        options: {
            ...CHART_DEFAULTS,
            layout: { padding: { top: 24 } },
            plugins: {
                legend: { display: false },
                datalabels: {
                    display: agrupacion === 'mes',
                    anchor: 'end',
                    align: 'top',
                    offset: 2,
                    font: { size: 10, weight: '700' },
                    color: '#3a6b35',
                    formatter: v => _resDiasMode === 'ventas' ? '$' + fmtLbl(v) : fmtLbl(v),
                },
            },
            scales: {
                ...CHART_DEFAULTS.scales,
                y: {
                    ...CHART_DEFAULTS.scales.y,
                    ticks: {
                        font: { size: 11 }, color: '#aaa',
                        callback: _resDiasMode === 'ventas'
                            ? v => '$' + Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 0 }).format(v)
                            : v => v,
                    },
                },
                x: { ...CHART_DEFAULTS.scales.x, ticks: { font: { size: 10 }, color: '#888', maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } },
            },
        },
    });

    // ── Crecimiento y heatmap ──────────────────────────────
    const _excluir2 = r => !SEDES_EXCLUIDAS.includes(r.sede.toLowerCase());
    const filtrada     = (geoResData.data     ?? []).filter(_excluir2).filter(r => !_ciudad || getCiudadDeSede(r.sede) === _ciudad);
    const filtradaPrev = (geoPrevResData.data ?? []).filter(_excluir2).filter(r => !_ciudad || getCiudadDeSede(r.sede) === _ciudad);
    _renderResCrec(filtrada ?? [], filtradaPrev ?? [], ini);
    _renderResHeatmap(hmData || [], hmRng.ini, hmRng.fin);
}

function _renderResCrec(dataAct, dataPrev, ini) {
    const prevMap = Object.fromEntries((dataPrev || []).map(r => [r.sede.toLowerCase(), Number(r.ventas)]));
    const rows = dataAct
        .map(r => {
            const prevVentas = prevMap[r.sede.toLowerCase()];
            if (!prevVentas) return null;
            const pct = (Number(r.ventas) - prevVentas) / prevVentas * 100;
            return { sede: r.sede, pct: parseFloat(pct.toFixed(1)) };
        })
        .filter(Boolean)
        .sort((a, b) => b.pct - a.pct);

    document.getElementById('res-sub-crec').textContent =
        `Ventas ${_anioDeIso(ini)} vs. ${_anioDeIso(ini) - 1}`;

    _resChartCrec?.destroy();
    _resChartCrec = null;
    if (!rows.length) return;

    _resChartCrec = new Chart(document.getElementById('chart-res-crec'), {
        type: 'bar',
        data: {
            labels: rows.map(r => r.sede),
            datasets: [{
                data: rows.map(r => r.pct),
                backgroundColor: rows.map(r => r.pct >= 0 ? '#3a6b35' : '#e74c3c'),
                borderRadius: 4,
                borderSkipped: false,
                barThickness: 18,
            }],
        },
        options: {
            indexAxis: 'y',
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: ctx => ` ${ctx.parsed.x > 0 ? '+' : ''}${ctx.parsed.x.toFixed(1)}%` } },
            },
            scales: {
                x: { grid: { color: '#f5f5f5' }, ticks: { font: { size: 11 }, color: '#aaa', callback: v => `${v > 0 ? '+' : ''}${v}%` } },
                y: { grid: { display: false }, ticks: { font: { size: 11 }, color: '#444' } },
            },
            animation: { duration: 400 },
        },
        plugins: [{
            id: 'pctLabelRes',
            afterDatasetsDraw(chart) {
                const { ctx, data } = chart;
                ctx.save();
                chart.getDatasetMeta(0).data.forEach((bar, i) => {
                    const val = data.datasets[0].data[i];
                    const lbl = `${val > 0 ? '+' : ''}${val.toFixed(1)}%`;
                    const x   = val >= 0 ? bar.x + 4 : bar.x - 4;
                    ctx.font = '600 11px Inter, sans-serif';
                    ctx.fillStyle = val >= 0 ? '#3a6b35' : '#e74c3c';
                    ctx.textAlign = val >= 0 ? 'left' : 'right';
                    ctx.textBaseline = 'middle';
                    ctx.fillText(lbl, x, bar.y);
                });
                ctx.restore();
            },
        }],
    });
}

function _renderResHeatmap(data, ini, fin) {
    const matrix = Array.from({ length: 7 }, () => new Array(24).fill(0));
    data.forEach(r => { matrix[r.dow][r.hora] = Number(r.pedidos); });

    const diaCount = _hmSemOffset !== null ? null : _contarDiasSemana(ini, fin);
    const usarProm = _hmModo === 'promedio' && diaCount !== null;
    const getVal   = (dow, h) => {
        const t = matrix[dow][h];
        return usarProm && diaCount[dow] > 0 ? +(t / diaCount[dow]).toFixed(2) : t;
    };

    const allVals = DIAS_HM.flatMap((_, dow) => HORAS_HM.map(h => getVal(dow, h)));
    const maxVal  = Math.max(1, ...allVals);

    const modoLbl = _hmSemOffset !== null
        ? _getSemanaRango(_hmSemOffset).label
        : _hmModo === 'promedio' ? 'Promedio por semana' : 'Total acumulado';
    document.getElementById('res-sub-hm').textContent = `Hora Colombia · ${modoLbl}`;

    let html = '';
    html += '<div class="mc-hm-dia-hdr">DÍA</div>';
    html += '<div class="mc-hm-hora-hdr">HORA</div>';
    html += '<div class="mc-hm-corner"></div>';
    HORAS_HM.forEach(h => {
        html += `<div class="mc-hm-hour-lbl">${String(h).padStart(2, '0')}</div>`;
    });
    matrix.forEach((row, dow) => {
        html += `<div class="mc-hm-day-lbl">${DIAS_HM[dow]}</div>`;
        HORAS_HM.forEach(h => {
            const val      = getVal(dow, h);
            const alpha    = val === 0 ? 0.04 : 0.1 + (val / maxVal) * 0.82;
            const bg       = `rgba(58,107,53,${alpha.toFixed(2)})`;
            const title    = `${DIAS_HM[dow]} ${hora12(h)}\n${usarProm ? val.toFixed(1)+' prom.' : fmtNum(val)+' pedidos'}`;
            const lbl      = fmtHm(val);
            const txtColor = alpha > 0.45 ? '#fff' : '#2d5a28';
            html += `<div class="mc-hm-cell" style="background:${bg}" title="${title}">${lbl ? `<span class="mc-hm-val" style="color:${txtColor}">${lbl}</span>` : ''}</div>`;
        });
    });
    document.getElementById('mc-res-heatmap').innerHTML = html;
}

// ── Toggle comportamiento diario ──────────────────────────────
document.getElementById('toggle-diario').addEventListener('click', e => {
    const btn = e.target.closest('.mc-toggle-btn');
    if (!btn || !_chartDias) return;
    document.querySelectorAll('#toggle-diario .mc-toggle-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    _chartDiasMode = btn.dataset.mode;

    const campo   = _chartDiasMode === 'ventas' ? 'ventas' : 'pedidos';
    const fmtTick = _chartDiasMode === 'ventas'
        ? v => '$' + Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 0 }).format(v)
        : v => v;

    _chartDias.data.datasets[0].data  = _dailyEvol.map(r => r[campo]);
    _chartDias.data.datasets[0].label = _chartDiasMode === 'ventas' ? 'Ventas ($)' : 'Pedidos';
    _chartDias.options.scales.y.ticks.callback = fmtTick;
    _chartDias.options.plugins.datalabels.formatter = v => _chartDiasMode === 'ventas' ? '$' + fmtLbl(v) : fmtLbl(v);
    _chartDias.update();
});

// ── Heatmap: semana + modo ────────────────────────────────────
document.querySelectorAll('.mc-hm-prev').forEach(btn => btn.addEventListener('click', () => {
    _hmSemOffset = _hmSemOffset === null ? -1 : _hmSemOffset - 1;
    _updateHmNavLabels();
    _recargarHeatmap();
}));

document.querySelectorAll('.mc-hm-next').forEach(btn => btn.addEventListener('click', () => {
    if (_hmSemOffset === null || _hmSemOffset >= 0) return;
    _hmSemOffset++;
    _updateHmNavLabels();
    _recargarHeatmap();
}));

document.querySelectorAll('.mc-hm-clear').forEach(btn => btn.addEventListener('click', () => {
    _hmSemOffset = null;
    _updateHmNavLabels();
    _recargarHeatmap();
}));

document.querySelectorAll('.mc-hm-modo').forEach(toggle => toggle.addEventListener('click', e => {
    const btn = e.target.closest('[data-modo]');
    if (!btn) return;
    _hmModo = btn.dataset.modo;
    document.querySelectorAll('.mc-hm-modo [data-modo]').forEach(b =>
        b.classList.toggle('active', b.dataset.modo === _hmModo));
    _recargarHeatmap();
}));

_updateHmNavLabels();

// ── Toggle comportamiento diario (Resumen) ────────────────────
document.getElementById('res-toggle-diario').addEventListener('click', e => {
    const btn = e.target.closest('.mc-toggle-btn');
    if (!btn || !_resChartDias) return;
    document.querySelectorAll('#res-toggle-diario .mc-toggle-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    _resDiasMode = btn.dataset.mode;

    const campo   = _resDiasMode === 'ventas' ? 'ventas' : 'pedidos';
    const fmtTick = _resDiasMode === 'ventas'
        ? v => '$' + Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 0 }).format(v)
        : v => v;

    _resChartDias.data.datasets[0].data  = _resDailyEvol.map(r => r[campo]);
    _resChartDias.data.datasets[0].label = _resDiasMode === 'ventas' ? 'Ventas ($)' : 'Pedidos';
    _resChartDias.options.scales.y.ticks.callback = fmtTick;
    _resChartDias.update();
});

// ── Expand cards ──────────────────────────────────────────────
function _initCardExpand() {
    initCardExpand('.mc-chart-card', (modal, original) => {
        // Quitar controles interactivos del heatmap (no funcionales en el modal)
        modal.querySelectorAll('.mc-hm-controls').forEach(el => el.remove());

        // Si la card tiene canvas → re-renderizar chart con Chart.js
        const origCanvas = original.querySelector('canvas');
        if (!origCanvas) return;
        const chart = Chart.getChart(origCanvas);
        if (!chart) return;
        const newCanvas = modal.querySelector('canvas');
        if (!newCanvas) return;

        try {
            new Chart(newCanvas, {
                type: chart.config.type,
                data: JSON.parse(JSON.stringify(chart.data)),
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    animation: false,
                    indexAxis: chart.config.options?.indexAxis,
                    plugins: {
                        legend: { display: ['doughnut','pie'].includes(chart.config.type) },
                        datalabels: { display: false },
                    },
                    scales: ['doughnut','pie'].includes(chart.config.type) ? undefined : {
                        x: { grid: { color: '#f4f4f4' }, ticks: { color: '#aaa', font: { size: 11 } } },
                        y: { grid: { color: '#f4f4f4' }, ticks: { color: '#aaa', font: { size: 11 } } },
                    },
                },
            });
        } catch (_) { /* chart data no serializable — mostrar solo HTML clonado */ }
    });
}

// ── Pedidos por día del mes ────────────────────────────────────
const DOW_ORDER  = [1, 2, 3, 4, 5, 6, 0];                        // Lun…Dom
const DOW_LABELS = ['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
const SEM_COLORS = ['#c5dfc5', '#8cbf8b', '#4a9647', '#3a6b35']; // Sem1→Sem4

let _chartDiasMes     = null;
let _chartDiasMesEvol = null;
let _dmMode           = 'pedidos';
let _dmEvolMode       = 'pedidos';
let _dmDia            = '';
let _dmDataEvol       = [];   // cache de dataEvol para reusar en _renderEvolDia

function _semanaDelMes(isoDate) {
    const d = new Date(isoDate + 'T12:00:00');
    return Math.min(Math.ceil(d.getUTCDate() / 7), 4); // 1-4
}

async function cargarDiasMes(ini, fin, sedeP) {
    const usaCiudad = _ciudad && !_sede;
    const dataEvol  = usaCiudad
        ? await _fetchEvolCiudad(ini, fin, 'dia')
        : await supabase.rpc('metricas_cc_evolucion', { p_fecha_ini: ini, p_fecha_fin: fin, p_sede: sedeP, p_agrupacion: 'dia' }).then(r => r.data || []);

    const canvas   = document.getElementById('chart-dias-mes');
    const emptyMsg = document.getElementById('dm-empty');

    const iniCol = toColDateStr(ini);
    const finCol = toColDateStr(fin);

    // Guardar para reusar en _renderEvolDia sin re-fetch
    _dmDataEvol = dataEvol || [];

    if (!dataEvol?.length) {
        canvas.style.display = 'none';
        emptyMsg.style.display = '';
        document.getElementById('dm-promedios').innerHTML = '';
        document.getElementById('dm-hallazgos').innerHTML = '';
        _renderEvolDia();
        return;
    }

    canvas.style.display = '';
    emptyMsg.style.display = 'none';

    const campo = _dmMode === 'ventas' ? 'ventas' : 'pedidos';

    document.getElementById('dm-sub').textContent =
        `Cantidad de ${_dmMode} agrupados por día de la semana · ${iniCol} – ${finCol}`;

    // Construir matriz [semana 0-3][dow 0-6] = {pedidos, ventas, dias}
    const matrix = Array.from({ length: 4 }, () =>
        Array.from({ length: 7 }, () => ({ pedidos: 0, ventas: 0, dias: 0 }))
    );

    for (const r of dataEvol) {
        const colDate = new Date(new Date(r.periodo + 'T12:00:00Z').getTime() - 5 * 3600_000);
        const dow     = colDate.getDay();              // 0=Dom … 6=Sáb
        const sem     = _semanaDelMes(r.periodo) - 1; // 0-3
        const dowIdx  = DOW_ORDER.indexOf(dow);        // posición en DOW_ORDER
        if (dowIdx === -1) continue;
        matrix[sem][dowIdx].pedidos += +(r.pedidos || 0);
        matrix[sem][dowIdx].ventas  += +(r.ventas  || 0);
        matrix[sem][dowIdx].dias++;
    }

    document.getElementById('dm-sub').textContent =
        `Cantidad de ${_dmMode} agrupados por día de la semana · ${iniCol} – ${finCol}`;

    // Datasets: 4 semanas × 7 días
    const datasets = [0,1,2,3].map(si => ({
        label:           `Semana ${si + 1}`,
        data:            DOW_ORDER.map((_, di) => matrix[si][di][campo]),
        backgroundColor: SEM_COLORS[si],
        borderRadius:    3,
        borderSkipped:   false,
    }));

    const fmtCompact = v => '$' + Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 }).format(v);

    _chartDiasMes?.destroy();
    _chartDiasMes = new Chart(canvas, {
        type: 'bar',
        data: { labels: DOW_LABELS, datasets },
        options: {
            ...CHART_DEFAULTS,
            layout: { padding: { top: 28 } },
            plugins: {
                legend: { ...LEGEND_OPTS, display: true },
                datalabels: {
                    display: true,
                    anchor: 'end', align: 'top', offset: 2,
                    font: { size: 9, weight: '700' },
                    color: ctx => SEM_COLORS[ctx.datasetIndex],
                    formatter: v => v > 0 ? (_dmMode === 'ventas' ? '$' + fmtLbl(v) : fmtLbl(v)) : null,
                },
            },
            scales: {
                ...CHART_DEFAULTS.scales,
                y: {
                    ...CHART_DEFAULTS.scales.y,
                    ticks: { font: { size: 11 }, color: '#aaa', callback: _dmMode === 'ventas' ? fmtCompact : v => v },
                },
                x: { ...CHART_DEFAULTS.scales.x, ticks: { font: { size: 11 }, color: '#555' } },
            },
        },
    });

    // ── Promedios por día ──────────────────────────────────────
    const promedios = DOW_ORDER.map((_, di) => {
        const totalPed  = [0,1,2,3].reduce((s, si) => s + matrix[si][di][campo], 0);
        const totalDias = [0,1,2,3].reduce((s, si) => s + matrix[si][di].dias, 0);
        return totalDias > 0 ? totalPed / totalDias : 0;
    });

    document.getElementById('dm-promedios').innerHTML = DOW_LABELS.map((dia, di) => {
        if (promedios[di] === 0) return '';
        const val = _dmMode === 'ventas' ? fmtPeso(promedios[di]) : fmtNum(Math.round(promedios[di]));
        return `
            <div class="mc-dm-prom-item">
                <div class="mc-dm-prom-dia">${dia.slice(0, 3)}</div>
                <div class="mc-dm-prom-val">${val}</div>
                <div class="mc-dm-prom-lbl">${_dmMode === 'ventas' ? 'promedio' : 'pedidos prom.'}</div>
            </div>`;
    }).join('');

    // ── Hallazgos ──────────────────────────────────────────────
    const hallazgos = [];
    const conDatos = promedios.map((v, i) => ({ v, i })).filter(x => x.v > 0);

    if (conDatos.length) {
        const max = conDatos.reduce((a, b) => a.v > b.v ? a : b);
        const min = conDatos.reduce((a, b) => a.v < b.v ? a : b);
        const valMax = _dmMode === 'ventas' ? fmtPeso(max.v) : `${Math.round(max.v)} pedidos`;
        const valMin = _dmMode === 'ventas' ? fmtPeso(min.v) : `${Math.round(min.v)} pedidos`;
        hallazgos.push(`<strong>${DOW_LABELS[max.i]}</strong> tiene el mayor volumen, con un promedio de ${valMax}.`);
        if (min.i !== max.i) hallazgos.push(`<strong>${DOW_LABELS[min.i]}</strong> muestra el menor flujo, con un promedio de ${valMin}.`);
    }

    const totSem = [0,1,2,3].map(si =>
        DOW_ORDER.reduce((s, _, di) => s + matrix[si][di][campo], 0));
    const [t1, , , t4] = totSem;
    if (t1 > 0 && t4 > 0) {
        const pct = ((t4 - t1) / t1 * 100);
        const dir = pct >= 0 ? 'creció' : 'bajó';
        hallazgos.push(`<strong>Semana 4 ${dir} vs. Semana 1</strong>, con un cambio de ${pct > 0 ? '+' : ''}${pct.toFixed(0)}% en el total.`);
    }

    document.getElementById('dm-hallazgos').innerHTML =
        hallazgos.length
            ? hallazgos.map(h => `<li class="mc-dm-hallazgo">${h}</li>`).join('')
            : '<li class="mc-dm-hallazgo" style="color:#aaa">Sin suficientes datos para generar hallazgos.</li>';

    _renderEvolDia();
}

document.getElementById('dm-toggle-mode').addEventListener('click', e => {
    const btn = e.target.closest('.mc-toggle-btn');
    if (!btn) return;
    document.querySelectorAll('#dm-toggle-mode .mc-toggle-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    _dmMode = btn.dataset.mode;
    if (_seccionActiva === 'sec-dias-mes') cargar();
});

// ── Evolución mensual por día de la semana (card inferior) ──
function _renderEvolDia() {
    const canvas   = document.getElementById('chart-dias-mes-evol');
    const statsEl  = document.getElementById('dm-evol-stats');
    const emptyEl  = document.getElementById('dm-evol-empty');
    const subEl    = document.getElementById('dm-evol-sub');

    if (!_dmDia || !_dmDataEvol.length) {
        canvas.style.display  = 'none';
        statsEl.style.display = 'none';
        emptyEl.style.display = '';
        subEl.textContent = 'Selecciona un día para ver su evolución mensual';
        _chartDiasMesEvol?.destroy();
        _chartDiasMesEvol = null;
        return;
    }

    const dowFiltrado = +_dmDia;
    const diaNombre   = DOW_LABELS[DOW_ORDER.indexOf(dowFiltrado)] || '';
    const campo       = _dmEvolMode === 'ventas' ? 'ventas' : 'pedidos';

    // Agrupar por mes
    const porMes = {};
    for (const r of _dmDataEvol) {
        const colDate = new Date(new Date(r.periodo + 'T12:00:00Z').getTime() - 5 * 3600_000);
        if (colDate.getDay() !== dowFiltrado) continue;
        const mes = r.periodo.slice(0, 7);
        if (!porMes[mes]) porMes[mes] = { total: 0, dias: 0 };
        porMes[mes].total += +(r[campo] || 0);
        porMes[mes].dias++;
    }

    const meses   = Object.keys(porMes).sort();
    const labels  = meses.map(m => {
        const [y, mo] = m.split('-');
        return new Date(+y, +mo - 1, 1).toLocaleDateString('es-CO', { month: 'short', year: '2-digit' });
    });
    const valores = meses.map(m => porMes[m].dias > 0 ? porMes[m].total / porMes[m].dias : 0);

    subEl.textContent = `Promedio de ${_dmEvolMode} · ${diaNombre}`;

    // Stats
    if (meses.length >= 2) {
        const vIni   = valores[0];
        const vFin   = valores[valores.length - 1];
        const pct    = vIni > 0 ? ((vFin - vIni) / vIni * 100) : null;
        const fmtV   = v => _dmEvolMode === 'ventas' ? fmtPeso(v) : fmtNum(Math.round(v));
        const color  = pct !== null ? (pct >= 0 ? '#27ae60' : '#e74c3c') : '#aaa';
        const pctTxt = pct !== null ? `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%` : '—';
        statsEl.style.display = '';
        statsEl.innerHTML = `
            <div class="mc-dm-evol-stat">
                <div class="mc-dm-evol-lbl">${labels[0]}</div>
                <div class="mc-dm-evol-val">${fmtV(vIni)}</div>
            </div>
            <div class="mc-dm-evol-stat">
                <div class="mc-dm-evol-lbl">${labels[labels.length - 1]}</div>
                <div class="mc-dm-evol-val">${fmtV(vFin)}</div>
            </div>
            <div class="mc-dm-evol-stat">
                <div class="mc-dm-evol-lbl">Crecimiento</div>
                <div class="mc-dm-evol-val" style="color:${color}">${pctTxt}</div>
            </div>`;
    } else {
        statsEl.style.display = 'none';
    }

    emptyEl.style.display = 'none';
    canvas.style.display  = '';

    const bgColors   = valores.map((_, i) => i === valores.length - 1 ? '#e67e22' : '#3a6b35');
    const fmtCompact = v => '$' + Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 }).format(v);

    _chartDiasMesEvol?.destroy();
    _chartDiasMesEvol = new Chart(canvas, {
        type: 'bar',
        data: {
            labels,
            datasets: [{
                label: diaNombre,
                data: valores,
                backgroundColor: bgColors,
                borderRadius: 4,
                borderSkipped: false,
            }],
        },
        options: {
            ...CHART_DEFAULTS,
            layout: { padding: { top: 28 } },
            plugins: {
                legend: { display: false },
                datalabels: {
                    display: true,
                    anchor: 'end', align: 'top', offset: 2,
                    font: { size: 10, weight: '700' },
                    color: ctx => ctx.dataIndex === valores.length - 1 ? '#e67e22' : '#3a6b35',
                    formatter: v => v > 0 ? (_dmEvolMode === 'ventas' ? '$' + fmtLbl(v) : fmtLbl(v)) : null,
                },
            },
            scales: {
                ...CHART_DEFAULTS.scales,
                y: {
                    ...CHART_DEFAULTS.scales.y,
                    ticks: { font: { size: 11 }, color: '#aaa', callback: _dmEvolMode === 'ventas' ? fmtCompact : v => Number.isInteger(v) ? v : '' },
                },
                x: { ...CHART_DEFAULTS.scales.x, ticks: { font: { size: 11 }, color: '#555' } },
            },
        },
    });
}

document.getElementById('dm-dia').addEventListener('change', e => {
    _dmDia = e.target.value;
    _renderEvolDia();
});

document.getElementById('dm-evol-toggle').addEventListener('click', e => {
    const btn = e.target.closest('.mc-toggle-btn');
    if (!btn) return;
    document.querySelectorAll('#dm-evol-toggle .mc-toggle-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    _dmEvolMode = btn.dataset.mode;
    _renderEvolDia();
});

// ── Comparativo por sede ───────────────────────────────────────
const COMP_COLORS = ['#3a6b35', '#e67e22', '#2980b9', '#8e44ad', '#c0392b', '#16a085'];
let _sedesComp  = [];
let _compMode   = 'ventas';
let _chartComp  = null;

function _renderCompChips() {
    const container = document.getElementById('comp-chips');
    const addSel    = document.getElementById('comp-add-sede');
    if (!container || !addSel) return;

    container.innerHTML = _sedesComp.length
        ? _sedesComp.map((s, i) => `
            <span class="mc-comp-chip">
                <span class="mc-comp-chip-dot" style="background:${COMP_COLORS[i % COMP_COLORS.length]}"></span>
                ${s}
                <button class="mc-comp-chip-remove" data-sede="${s}" title="Quitar">✕</button>
            </span>`).join('')
        : '<span class="mc-comp-hint">Agrega sedes para comparar</span>';

    const disponibles = _sedesFiltradas
        .filter(s => !_ciudad || getCiudadDeSede(s.name) === _ciudad)
        .filter(s => !_sedesComp.includes(s.name.toLowerCase()))
        .map(s => s.name.toLowerCase());

    addSel.innerHTML = '<option value="">+ Agregar sede</option>' +
        disponibles.map(s => `<option value="${s}">${s}</option>`).join('');
}

async function cargarComparativo(ini, fin) {
    _renderCompChips();
    const cards    = document.getElementById('comp-cards');
    const sub      = document.getElementById('comp-chart-sub');
    const canvas   = document.getElementById('chart-comparativo');
    const emptyMsg = document.getElementById('comp-empty');

    if (!_sedesComp.length) {
        cards.innerHTML = '';
        sub.textContent = 'Selecciona al menos una sede';
        canvas.style.display = 'none';
        emptyMsg.style.display = '';
        _chartComp?.destroy(); _chartComp = null;
        return;
    }

    canvas.style.display = '';
    emptyMsg.style.display = 'none';

    const agrupacion = getAgrupacion(_periodo);
    const anioAct    = _anioDeIso(ini);

    const results = await Promise.all(_sedesComp.map(sede => Promise.all([
        supabase.rpc('metricas_cc_evolucion', { p_fecha_ini: ini, p_fecha_fin: fin, p_sede: sede, p_agrupacion: agrupacion }),
        supabase.rpc('metricas_cc_resumen',   { p_fecha_ini: ini, p_fecha_fin: fin, p_sede: sede }),
    ])));

    const sedeData = results.map(([evolRes, kpiRes], i) => ({
        sede:  _sedesComp[i],
        color: COMP_COLORS[i % COMP_COLORS.length],
        evol:  evolRes.data || [],
        kpi:   kpiRes.data,
    }));

    // Eje X: unión de períodos de todas las sedes, ordenado
    const allPeriodos = [...new Set(sedeData.flatMap(d => d.evol.map(r => r.periodo)))].sort();
    const labels = allPeriodos.map(p => fmtLabel(p, agrupacion));

    const campo      = _compMode === 'ventas' ? 'ventas' : 'pedidos';
    const fmtCompact = v => '$' + Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 }).format(v);

    document.getElementById('comp-chart-title').textContent =
        _compMode === 'ventas' ? 'Ventas mensuales por sede' : 'Pedidos mensuales por sede';
    sub.textContent = `${anioAct} · ${_sedesComp.join(' vs. ')}`;

    _chartComp?.destroy();
    _chartComp = new Chart(canvas, {
        type: 'line',
        data: {
            labels,
            datasets: sedeData.map(d => {
                const map = Object.fromEntries(d.evol.map(r => [r.periodo, r[campo]]));
                return {
                    label:                d.sede,
                    data:                 allPeriodos.map(p => map[p] ?? 0),
                    borderColor:          d.color,
                    backgroundColor:      d.color + '15',
                    borderWidth:          2.5,
                    pointRadius:          agrupacion === 'dia' ? 0 : 4,
                    pointHoverRadius:     5,
                    pointBackgroundColor: d.color,
                    tension:              0.4,
                    fill:                 false,
                };
            }),
        },
        options: {
            ...CHART_DEFAULTS,
            layout: { padding: { top: 24 } },
            plugins: {
                legend: { ...LEGEND_OPTS, display: true },
                datalabels: { display: false },
            },
            scales: {
                ...CHART_DEFAULTS.scales,
                y: {
                    ...CHART_DEFAULTS.scales.y,
                    ticks: {
                        font: { size: 11 }, color: '#aaa',
                        callback: _compMode === 'ventas' ? fmtCompact : v => v,
                    },
                },
                x: { ...CHART_DEFAULTS.scales.x, ticks: { font: { size: 10 }, color: '#888', maxRotation: 45 } },
            },
        },
    });

    // Tarjetas resumen
    cards.innerHTML = sedeData.map(d => {
        const a       = d.kpi?.actual;
        const p       = d.kpi?.anterior;
        const ventas  = a?.ventas_total  ?? 0;
        const pedidos = a?.pedidos_total ?? 0;
        const pvVentas = p?.ventas_total ?? 0;
        const pct     = pvVentas > 0 ? ((ventas - pvVentas) / pvVentas * 100) : null;
        const cls     = pct === null ? 'neutral' : pct >= 0 ? 'positive' : 'negative';
        const lbl     = pct === null ? '— sin datos previos' : `${pct > 0 ? '+' : ''}${pct.toFixed(1)}% vs. anterior`;
        return `
            <div class="mc-comp-card" style="border-left-color:${d.color}">
                <div class="mc-comp-card-head">
                    <span class="mc-comp-chip-dot" style="background:${d.color}"></span>
                    <div>
                        <div class="mc-comp-card-sede">${d.sede}</div>
                        <div class="mc-comp-card-ciudad">${getCiudadDeSede(d.sede)}</div>
                    </div>
                </div>
                <div class="mc-comp-card-stats">
                    <div>
                        <div class="mc-comp-stat-label">Total ventas</div>
                        <div class="mc-comp-stat-val">${fmtPeso(ventas)}</div>
                        <div class="mc-comp-stat-crec ${cls}">${lbl}</div>
                    </div>
                    <div>
                        <div class="mc-comp-stat-label">Total pedidos</div>
                        <div class="mc-comp-stat-val">${fmtNum(pedidos)}</div>
                    </div>
                </div>
            </div>`;
    }).join('');
}

document.getElementById('comp-chips').addEventListener('click', e => {
    const btn = e.target.closest('.mc-comp-chip-remove');
    if (!btn) return;
    _sedesComp = _sedesComp.filter(s => s !== btn.dataset.sede);
    if (_seccionActiva === 'sec-comparativo') cargar();
    else _renderCompChips();
});

document.getElementById('comp-add-sede').addEventListener('change', e => {
    const val = e.target.value;
    if (!val || _sedesComp.includes(val) || _sedesComp.length >= COMP_COLORS.length) return;
    _sedesComp.push(val);
    e.target.value = '';
    if (_seccionActiva === 'sec-comparativo') cargar();
    else _renderCompChips();
});

document.getElementById('comp-toggle-mode').addEventListener('click', e => {
    const btn = e.target.closest('.mc-toggle-btn');
    if (!btn) return;
    document.querySelectorAll('#comp-toggle-mode .mc-toggle-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    _compMode = btn.dataset.mode;
    if (_seccionActiva === 'sec-comparativo') cargar();
});

// ── Nav por tabs (inicializado tras CargarSidebar) ────────────
function _initNavSwitch() {
    const links = document.querySelectorAll('.mc-nav-link');

    function activar(link) {
        links.forEach(a => a.classList.remove('mc-nav-active'));
        link.classList.add('mc-nav-active');
        _seccionActiva = link.dataset.sec;
        document.querySelectorAll('section[id]').forEach(s =>
            s.classList.remove('mc-section-active'));
        document.getElementById(_seccionActiva)?.classList.add('mc-section-active');
        window.scrollTo({ top: 0, behavior: 'instant' });
        cargar();
    }

    links.forEach(a => a.addEventListener('click', e => {
        e.preventDefault();
        activar(a);
    }));

    // Sección inicial
    const inicial = document.querySelector('.mc-nav-link[data-sec="sec-kpis"]');
    if (inicial) activar(inicial);
}

_initCardExpand();
