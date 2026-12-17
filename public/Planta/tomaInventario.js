import { supabase } from '../Api/supabaseConfig.js';
import { getProductos, invalidarProductos } from '../DrivePizza/Shared/productosService.js';
import { ejecutarAjusteStock } from './inventoryService.js';
import { cargarOperacionMensual } from './resumenOperacion.js?v=valor-inventario';
import { verificarAccesoPlanta } from '../Auth/plantaAuth.js';
import { colFechaToUTC, fechaISOColombia, formatearFechaColombia, sumarDiasISO } from '../Shared/fechasColombia.js';
import { CargarHeader, CargarSidebar, CargarFooter, capitalizarSede } from '../DrivePizza/Shared/components.js';

CargarSidebar();

const ROLES_TOMA = ['admin', 'planta-admin'];

// ── Estado global ─────────────────────────────────────────────────────────────
let usuarioActual = '';
let tomaActual    = null;   // registro completo de inventarios donde estado='en_progreso'
let categoriasMap = {};     // String(idCategory) → nombre categoria
let _pendienteSave = false;
let guardadoEnCurso;
const varianteVista = new URLSearchParams(location.search).get('v');
const vistaProduccion = varianteVista === 'resumen';
const abrirEnCierre = varianteVista === 'cierre';
const tituloVista = vistaProduccion ? 'Resumen producción' : 'Toma de Inventario';
document.title = `${tituloVista} - DrivePizza`;
const encabezadoVista = document.getElementById('ti-page-title');
if (vistaProduccion) {
    encabezadoVista.parentElement.remove();
} else {
    encabezadoVista.textContent = tituloVista;
}

// ── DOM refs ──────────────────────────────────────────────────────────────────
const vistaSinToma  = document.getElementById('ti-vista-sin-toma');
const vistaActiva   = document.getElementById('ti-vista-activa');
const tbody         = document.getElementById('ti-tbody');
const tiSearch      = document.getElementById('ti-search');
const tiFilterCat   = document.getElementById('ti-filter-cat');
const tiOnlyDiff    = document.getElementById('ti-only-diff');
const tiOnlyUncount = document.getElementById('ti-only-uncounted');
const autosaveText  = document.getElementById('ti-autosave-text');

// ── Auth ──────────────────────────────────────────────────────────────────────
verificarAccesoPlanta(async ({ username, sede, rol }) => {
    usuarioActual = username;
    CargarHeader(capitalizarSede(sede));
    CargarFooter();

    if (!ROLES_TOMA.includes(rol)) {
        vistaSinToma.innerHTML = `
            <p style="font-size:1.4rem;color:#721c24">
                No tienes permiso para acceder a esta sección.
            </p>
            ${abrirEnCierre ? '<a href="./informeInventario.html">Consultar informe por fechas</a>' : ''}`;
        vistaSinToma.hidden = false;
        return;
    }

    if (vistaProduccion) {
        document.getElementById('ti-resumen-mensual').hidden = false;
        await iniciarResumenMensual();
        return;
    }

    await iniciarNavegacionInventario();
});

function iniciarNavegacionInventario() {
    const navegacion = document.getElementById('ti-navegacion');
    const botonConteo = document.getElementById('ti-ver-conteo');
    const botonCierre = document.getElementById('ti-ver-cierre');
    const conteo = document.getElementById('ti-conteo');
    const cierre = document.getElementById('ti-resumen-mensual');
    let cargaConteo;
    let cargarTomasCerradas;

    function mostrarVista(mostrarCierre) {
        conteo.hidden = mostrarCierre;
        cierre.hidden = !mostrarCierre;
        botonConteo.setAttribute('aria-pressed', String(!mostrarCierre));
        botonCierre.setAttribute('aria-pressed', String(mostrarCierre));

        if (mostrarCierre) {
            cargarTomasCerradas ??= iniciarResumenMensual();
            return cargarTomasCerradas();
        }
        return cargaConteo ??= init();
    }

    botonConteo.addEventListener('click', () => {
        if (conteo.hidden) mostrarVista(false);
    });
    botonCierre.addEventListener('click', () => {
        if (cierre.hidden) mostrarVista(true);
    });
    navegacion.hidden = false;
    return mostrarVista(abrirEnCierre);
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function formatFecha(iso) {
    if (!iso) return '—';
    return formatearFechaColombia(iso, {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
}

function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function redondear(n) {
    return Math.round(n * 1000) / 1000;
}

const formatCOP = new Intl.NumberFormat('es-CO', {
    style: 'currency', currency: 'COP', minimumFractionDigits: 0,
});
const FORMATO_EXCEL_PESOS = '"$"#,##0';

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
    const { data: activa, error } = await supabase
        .from('inventarios')
        .select('*')
        .eq('estado', 'en_progreso')
        .maybeSingle();

    if (error) {
        console.error('Error buscando toma activa:', error);
        return;
    }

    if (activa) {
        tomaActual = activa;
        await mostrarVistaActiva();
    } else {
        mostrarVistaSinToma();
        cargarHistorial();
    }
}

// ══════════════════════════════════════════════════════════════════════════════
//  VISTA: SIN TOMA ACTIVA
// ══════════════════════════════════════════════════════════════════════════════

function mostrarVistaSinToma() {
    vistaSinToma.hidden = false;
    vistaActiva.style.display  = 'none';
}

document.getElementById('btn-iniciar-toma').addEventListener('click', iniciarToma);

async function iniciarToma() {
    const btn = document.getElementById('btn-iniciar-toma');
    const etiqueta = btn.textContent;
    btn.disabled    = true;
    btn.textContent = 'Preparando...';

    try {
        // 1. Cargar categorias y productos frescos en paralelo
        const [{ data: rawCats, error: errCat }, productos] = await Promise.all([
            supabase.from('categorias').select('id_category, name'),
            getProductos(true),
        ]);
        if (errCat) throw errCat;

        rawCats.forEach(c => { categoriasMap[String(c.id_category)] = c.name; });

        // 2. Construir snapshot ordenado por categoria → nombre
        const snap = productos
            .filter(p => p.active !== false && !p.excluirInventario)
            .sort((a, b) => {
                const catA = (categoriasMap[String(a.idCategory)] || '').localeCompare(
                              categoriasMap[String(b.idCategory)] || '', 'es');
                return catA !== 0 ? catA : (a.name || '').localeCompare(b.name || '', 'es');
            })
            .map(p => ({
                productoId:     p.id,
                productoNombre: p.name,
                categoria:      categoriasMap[String(p.idCategory)] || '—',
                unidad:         p.measurementUnit || '',
                stockSistema:   p.stock ?? 0,
                precio:         p.price ?? 0,
                stockFisico:    null,
                diferencia:     null,
                observacion:    '',
            }));

        tomaActual = {
            usuario: usuarioActual,
            fecha_inicio: new Date().toISOString(),
            productos: snap,
        };
        autosaveText.textContent = 'Sin cambios';
        autosaveText.className = '';
        await mostrarVistaActiva();

    } catch (e) {
        console.error('Error iniciando toma:', e);
        alert('Error al iniciar la toma: ' + e.message);
    } finally {
        btn.disabled    = false;
        btn.textContent = etiqueta;
    }
}

// ── Historial ─────────────────────────────────────────────────────────────────
async function cargarHistorial() {
    const contenido = document.getElementById('ti-historial-contenido');

    const { data, error } = await supabase
        .from('inventarios')
        .select('id, fecha_inicio, fecha_cierre, usuario, estado, resumen')
        .neq('estado', 'en_progreso')
        .order('fecha_inicio', { ascending: false })
        .limit(30);

    if (error || !data?.length) {
        contenido.innerHTML = '<p class="inf-empty" style="padding:2rem 0;font-size:1.3rem">No hay tomas registradas aun.</p>';
        return;
    }

    contenido.innerHTML = `
        <div style="overflow-x:auto">
            <table class="ti-hist-table">
                <thead>
                    <tr>
                        <th>#</th>
                        <th>Fecha Inicio</th>
                        <th>Fecha Cierre</th>
                        <th>Usuario</th>
                        <th>Estado</th>
                        <th class="col-num">Productos</th>
                        <th class="col-num">Contados</th>
                        <th class="col-num">Sin contar</th>
                        <th class="col-num">Con diferencia</th>
                        <th class="col-num">IRA</th>
                        <th class="col-num">Valor diferencias</th>
                        <th>Ajustes</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>
                    ${data.map(t => {
                        const r = t.resumen || {};
                        const estadoBadge = t.estado === 'cerrado'
                            ? '<span class="ti-badge ti-badge--cerrado">Cerrado</span>'
                            : '<span class="ti-badge ti-badge--cancelado">Cancelado</span>';
                        const ajBadge = r.ajustesAplicados
                            ? '<span class="ti-badge ti-badge--cerrado">Aplicados</span>'
                            : (t.estado === 'cerrado' ? '<span class="ti-badge" style="background:#f8f9fa;color:#666">No aplicados</span>' : '—');
                        const ira = r.ira != null ? r.ira : null;
                        const iraHtml = ira === null ? '—'
                            : `<span style="font-weight:700;color:${ira >= 98 ? '#2e7d32' : ira >= 95 ? '#795548' : '#c0392b'}">${ira}%</span>`;
                        const valorHtml = r.valorDiferencias != null
                            ? formatCOP.format(r.valorDiferencias)
                            : '—';
                        return `<tr>
                            <td>${t.id}</td>
                            <td>${formatFecha(t.fecha_inicio)}</td>
                            <td>${formatFecha(t.fecha_cierre)}</td>
                            <td>${t.usuario}</td>
                            <td>${estadoBadge}</td>
                            <td class="col-num">${r.totalProductos ?? '—'}</td>
                            <td class="col-num">${r.contados ?? '—'}</td>
                            <td class="col-num">${r.sinContar ?? '—'}</td>
                            <td class="col-num">${r.conDiferencia ?? '—'}</td>
                            <td class="col-num">${iraHtml}</td>
                            <td class="col-num" style="white-space:nowrap">${valorHtml}</td>
                            <td>${ajBadge}</td>
                            <td>
                                <button class="ap-btn ap-btn--ghost ti-btn-detalle"
                                        data-id="${t.id}"
                                        style="font-size:12px;padding:4px 10px">
                                    Ver detalle
                                </button>
                            </td>
                        </tr>`;
                    }).join('')}
                </tbody>
            </table>
        </div>`;

    contenido.addEventListener('click', async (e) => {
        const btn = e.target.closest('.ti-btn-detalle');
        if (!btn) return;
        await abrirDetalle(Number(btn.dataset.id));
    });
}

async function abrirDetalle(id) {
    const { data, error } = await supabase
        .from('inventarios')
        .select('id, fecha_inicio, fecha_cierre, usuario, estado, productos, resumen')
        .eq('id', id)
        .single();
    if (error || !data) return;

    const r = data.resumen || {};
    document.getElementById('modal-detalle-title').textContent =
        `Toma #${data.id} — ${formatFecha(data.fecha_inicio)}`;
    document.getElementById('ti-detalle-stats').innerHTML =
        renderResumenStats(r, data.productos);
    document.getElementById('ti-detalle-tabla-wrap').innerHTML =
        renderTablaResumen(data.productos, true);
    const mesCierre = document.getElementById('ti-mes-cierre');
    mesCierre.value = sugerirMesCierre(data.fecha_cierre || data.fecha_inicio);
    document.getElementById('btn-exportar-toma').onclick = (event) => {
        if (mesCierre.reportValidity()) return exportarToma(data, event.currentTarget, mesCierre.value);
    };

    document.getElementById('modal-ti-detalle').showModal();
}

function sugerirMesCierre(fechaToma, hoy = new Date()) {
    const mesActual = fechaISOColombia(hoy).slice(0, 7);
    const mesToma = fechaToma ? fechaISOColombia(fechaToma).slice(0, 7) : mesActual;
    if (mesToma < mesActual) return mesToma;
    const [anio, mes] = mesActual.split('-').map(Number);
    return new Date(Date.UTC(anio, mes - 2, 1)).toISOString().slice(0, 7);
}

function iniciarResumenMensual() {
    const obtener = id => document.getElementById(`ti-mensual-${id}`);
    const vista = document.getElementById('ti-resumen-mensual');
    const mes = obtener('mes');
    const estado = obtener('estado');
    const resultados = obtener('resultados');
    const exportar = obtener('exportar');
    const categoria = obtener('categoria');
    const orden = obtener('orden');
    let solicitud = 0;
    let solicitudOperacion = 0;
    const limiteRanking = 10;
    const botonExpandirRanking = obtener('operacion-expandir');
    let rankingExpandido = false;
    let mostrarRanking;
    let toma;
    const sumar = valores => valores.reduce((total, valor) => total + valor, 0);
    const precio = p => Number(p.precio) || 0;
    const valor = p => Number(p.stockFisico) * precio(p);
    const diferencia = p => p.diferencia ?? redondear(p.stockFisico - p.stockSistema);
    const porNombre = (a, b) => (a.productoNombre || '').localeCompare(b.productoNombre || '', 'es');
    const columnas = ['Producto', 'Categoría', 'Stock contado', 'Unidad', 'Precio unitario', 'Valor'];

    function mostrarProductos(destino, productos) {
        mostrarTablaMensual(destino, columnas, productos.map(p => [
            p.productoNombre, p.categoria, p.stockFisico, p.unidad,
            precio(p) > 0 ? formatCOP.format(precio(p)) : 'Sin precio',
            precio(p) > 0 ? formatCOP.format(valor(p)) : '—',
        ]));
    }

    function cargarProductos() {
        if (!toma) return;
        const productos = toma.productos.filter(p =>
            p.stockFisico != null && (!categoria.value || p.categoria === categoria.value));
        const comparar = {
            nombre: porNombre,
            valor: (a, b) => valor(b) - valor(a) || porNombre(a, b),
            diferencia: (a, b) => Math.abs(diferencia(b) * precio(b)) - Math.abs(diferencia(a) * precio(a)) || porNombre(a, b),
        };
        mostrarProductos(obtener('productos'), productos.sort(comparar[orden.value]));
    }

    async function cargarCierreMensual() {
        const actual = ++solicitud;
        const periodo = mes.value;
        toma = null;
        resultados.hidden = true;
        exportar.disabled = true;
        estado.textContent = 'Selecciona el mes de cierre.';
        if (!periodo || !mes.validity.valid) return;

        estado.textContent = 'Cargando el cierre…';
        const inicio = `${periodo}-01`;
        const [anio, numeroMes] = periodo.split('-').map(Number);
        const limite = new Date(Date.UTC(anio, numeroMes, 1)).toISOString().slice(0, 10);
        const nombreMes = formatearFechaColombia(inicio, { month: 'long' });
        try {
            const { data, error } = await supabase.from('inventarios')
                .select('id, fecha_cierre, productos, resumen')
                .eq('estado', 'cerrado')
                .gte('fecha_cierre', colFechaToUTC(inicio))
                .lt('fecha_cierre', colFechaToUTC(limite))
                .order('fecha_cierre', { ascending: false })
                .order('id', { ascending: false })
                .limit(1)
                .maybeSingle();
            if (actual !== solicitud) return;
            if (error) throw error;
            if (!data) {
                estado.textContent = `No hay una toma cerrada en ${nombreMes}.`;
                return;
            }
            toma = data;
            const contados = toma.productos.filter(p => p.stockFisico != null).sort(porNombre);
            const embalajes = contados.filter(p => esEmbalaje(p.productoNombre, p.categoria));
            const diferencias = contados.filter(p => diferencia(p) !== 0);
            const indicadores = document.createElement('dl');
            indicadores.className = 'ti-mensual__indicadores';
            for (const [titulo, dato] of [
                ['Valor al cierre', formatCOP.format(sumar(contados.map(valor)))],
                ['Valor de embalajes incluido en el cierre', formatCOP.format(sumar(embalajes.map(valor)))],
                ['Unidades de embalaje contadas', sumar(embalajes.map(p => Number(p.stockFisico)))],
                ['Referencias contadas', contados.length],
                ['Referencias sin contar', toma.productos.length - contados.length],
                ['Referencias contadas sin precio', contados.filter(p => precio(p) <= 0).length],
            ]) {
                const tarjeta = document.createElement('div');
                const etiqueta = document.createElement('dt');
                const valorIndicador = document.createElement('dd');
                etiqueta.textContent = titulo;
                valorIndicador.textContent = dato;
                tarjeta.append(etiqueta, valorIndicador);
                indicadores.append(tarjeta);
            }
            obtener('general').replaceChildren(indicadores);
            const categorias = [...new Set(contados.map(p => p.categoria).filter(Boolean))]
                .sort((a, b) => a.localeCompare(b, 'es'));
            categoria.replaceChildren(new Option('Todas las categorías', ''),
                ...categorias.map(nombre => new Option(nombre, nombre)));
            cargarProductos();
            mostrarProductos(obtener('embalajes'), embalajes);
            const ajustes = document.createElement('p');
            ajustes.textContent = toma.resumen?.ajustesAplicados
                ? 'Ajustes de stock aplicados.' : 'Cierre sin ajustes de stock aplicados.';
            const tablaDiferencias = document.createElement('div');
            mostrarTablaMensual(tablaDiferencias,
                ['Producto', 'Stock sistema', 'Stock contado', 'Diferencia', 'Impacto'],
                diferencias.map(p => [
                    p.productoNombre, p.stockSistema, p.stockFisico, diferencia(p),
                    precio(p) > 0 ? formatCOP.format(diferencia(p) * precio(p)) : 'Sin precio',
                ]));
            obtener('diferencias').replaceChildren(ajustes, tablaDiferencias);
            estado.textContent = nombreMes.charAt(0).toUpperCase() + nombreMes.slice(1);
            resultados.hidden = false;
            exportar.disabled = false;
            const salidas = obtener('salidas');
            salidas.textContent = 'Cargando salidas del mes…';
            try {
                const [{ data: categoriasCatalogo, error: errorCatalogo }, productos] = await Promise.all([
                    supabase.from('categorias').select('id_category, name'), getProductos(),
                ]);
                if (actual !== solicitud) return;
                if (errorCatalogo) throw errorCatalogo;
                const referencias = listarEmbalajes(productos, new Map(categoriasCatalogo
                    .map(c => [String(c.id_category), c.name])));
                const { porSede, totales } = await cargarSalidasEmbalajes(referencias, periodo);
                if (actual !== solicitud) return;
                if (!porSede.length) {
                    salidas.textContent = 'Sin entregas de embalajes en el período.';
                    return;
                }
                mostrarTablaMensual(salidas, ['Sede', ...referencias.map(p => p.name), 'Total general'],
                    [...porSede.map(([sede, cantidades]) => [capitalizarSede(sede), ...cantidades, sumar(cantidades)]),
                        ['Total general', ...totales, sumar(totales)]]);
            } catch (errorSalidas) {
                if (actual === solicitud) salidas.textContent = 'No se pudieron consultar las salidas de embalajes.';
                console.error('Error cargando salidas del resumen mensual:', errorSalidas);
            }
        } catch (error) {
            if (actual === solicitud) estado.textContent = 'No se pudo cargar el cierre mensual.';
            console.error('Error cargando la toma de cierre:', error);
        }
    }

    async function mostrarOperacion() {
        const actual = ++solicitudOperacion;
        const destino = obtener('operacion');
        const estadoOperacion = obtener('operacion-estado');
        const valido = Boolean(mes.value && mes.validity.valid);
        const detalle = obtener('operacion-detalle');
        const lista = detalle.querySelector('ul');
        const rendimiento = obtener('operacion-rendimiento');
        for (const indicador of ['ordenes', 'despachos', 'pedidos', 'merma']) {
            obtener(`operacion-${indicador}`).textContent = '—';
        }
        mostrarRanking = null;
        rankingExpandido = false;
        botonExpandirRanking.hidden = true;
        botonExpandirRanking.setAttribute('aria-expanded', 'false');
        for (const panel of ['pollo', 'ranking', 'producciones']) {
            obtener(`operacion-${panel}`).replaceChildren();
        }
        detalle.open = false;
        detalle.hidden = true;
        lista.replaceChildren();
        rendimiento.hidden = true;
        destino.setAttribute('aria-busy', String(valido));
        estadoOperacion.textContent = valido ? 'Consultando la operación del mes…' : 'Selecciona un mes.';
        if (!valido) return;
        try {
            const periodo = mes.value;
            let errorCatalogo = false;
            const catalogo = await getProductos(true).catch(error => {
                errorCatalogo = true;
                console.error('Error consultando precios de inventario:', error);
                return [];
            });
            if (actual !== solicitudOperacion) return;
            const datos = await cargarOperacionMensual(supabase, periodo, catalogo);
            if (actual !== solicitudOperacion) return;
            const cantidad = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 3 });
            const porcentaje = new Intl.NumberFormat('es-CO', { style: 'percent', maximumFractionDigits: 1 });
            const peso = valor => `${cantidad.format(valor)} kg`;
            const merma = datos.mermaPct === null ? 'Sin lotes válidos' : porcentaje.format(datos.mermaPct);
            const listarDespachos = despachos => [...despachos]
                .sort(([a], [b]) => a.localeCompare(b, 'es'))
                .map(([unidad, total]) => `${cantidad.format(total)} ${unidad}`);
            const desgloseDespachos = listarDespachos(datos.despachos);
            const resumenDespachos = desgloseDespachos.length > 1
                ? `${cantidad.format(desgloseDespachos.length)} grupos de medida`
                : desgloseDespachos[0] ?? 'Sin despachos';
            for (const [indicador, valor] of [
                ['ordenes', cantidad.format(datos.ordenes)],
                ['despachos', resumenDespachos],
                ['pedidos', cantidad.format(datos.pedidos)],
                ['merma', merma],
            ]) {
                obtener(`operacion-${indicador}`).textContent = valor;
            }
            if (desgloseDespachos.length > 1) {
                for (const linea of desgloseDespachos) {
                    const item = document.createElement('li');
                    item.textContent = linea;
                    lista.append(item);
                }
                detalle.hidden = false;
            }
            mostrarRanking = () => {
                const destinoRanking = obtener('operacion-ranking');
                const ranking = datos.rankingValor;
                const filas = rankingExpandido ? ranking : ranking.slice(0, limiteRanking);
                mostrarTablaMensual(destinoRanking, ['Producto', 'Valor', '% del valor registrado'],
                    filas.map(p => [
                        p.nombre,
                        p.valor === null ? '—' : formatCOP.format(p.valor),
                        p.valor === null || !datos.valorTotal ? '—' : porcentaje.format(p.valor / datos.valorTotal),
                    ]), true);
                botonExpandirRanking.hidden = ranking.length <= limiteRanking;
                botonExpandirRanking.setAttribute('aria-expanded', String(rankingExpandido));
                botonExpandirRanking.textContent = rankingExpandido ? 'Mostrar solo 10' : 'Ampliar + productos';
            };
            mostrarRanking();
            const valorCOP = valor => valor === null ? '—' : formatCOP.format(valor);
            const totalesProduccion = datos.ordenes
                ? [['Total del mes', cantidad.format(datos.ordenes), '—', '—', valorCOP(datos.totalValorInventario)]]
                : [];
            const tablaProducciones = obtener('operacion-producciones');
            mostrarTablaMensual(tablaProducciones, ['Producto', 'Producciones', 'Unidades producidas', 'Precio unitario', 'Valor en inventario'],
                datos.producciones.map(p => [
                    p.nombre,
                    cantidad.format(p.producciones),
                    p.unidades === null ? '—' : cantidad.format(p.unidades),
                    valorCOP(p.precioInventario),
                    valorCOP(p.valorInventario),
                ]), true, totalesProduccion);
            if (errorCatalogo && datos.ordenes) {
                const aviso = document.createElement('p');
                aviso.textContent = 'No se pudieron consultar los precios de inventario.';
                tablaProducciones.prepend(aviso);
            }
            rendimiento.hidden = datos.mermaPct === null;
            rendimiento.value = 1 - (datos.mermaPct ?? 1);
            mostrarTablaMensual(obtener('operacion-pollo'), ['Indicador', 'Valor'], [
                ['Rendimiento', datos.mermaPct === null ? '—' : porcentaje.format(1 - datos.mermaPct)],
                ['Peso de entrada', datos.lotes ? peso(datos.entradaKg) : '—'],
                ['Peso de salida', datos.lotes ? peso(datos.salidaKg) : '—'],
                ['Merma en peso', datos.lotes ? peso(datos.mermaKg) : '—'],
                ['Merma total del mes', datos.mermaPct === null ? '—' : merma],
                ['Producciones realizadas', cantidad.format(datos.lotes)],
            ], true);
            estadoOperacion.textContent = '';
        } catch (error) {
            if (actual === solicitudOperacion) estadoOperacion.textContent = 'No se pudo consultar la operación del mes.';
            console.error('Error cargando la operación mensual:', error);
        } finally {
            if (actual === solicitudOperacion) destino.setAttribute('aria-busy', 'false');
        }
    }

    mes.value = sugerirMesCierre();
    if (vistaProduccion) {
        obtener('panel-operacion').hidden = false;
        botonExpandirRanking.addEventListener('click', () => {
            rankingExpandido = !rankingExpandido;
            mostrarRanking?.();
        });
        mes.addEventListener('change', mostrarOperacion);
        return mostrarOperacion();
    }

    obtener('operacion-titulo').textContent = 'Cierre mensual de inventario';
    obtener('panel-cierre').hidden = false;
    vista.querySelectorAll('[data-ti-vista]').forEach(boton => {
        boton.addEventListener('click', () => {
            vista.querySelectorAll('[data-ti-vista]').forEach(item =>
                item.setAttribute('aria-pressed', String(item === boton)));
            vista.querySelectorAll('[data-ti-panel]').forEach(panel =>
                panel.hidden = panel.dataset.tiPanel !== boton.dataset.tiVista);
        });
    });
    mes.addEventListener('change', cargarCierreMensual);
    categoria.addEventListener('change', cargarProductos);
    orden.addEventListener('change', cargarProductos);
    exportar.addEventListener('click', async () => {
        if (!toma) return;
        mes.disabled = true;
        try {
            await exportarToma(toma, exportar, mes.value, `inventario_${mes.value}.xlsx`);
        } finally {
            mes.disabled = false;
        }
    });
    return cargarCierreMensual;
}

function mostrarTablaMensual(destino, encabezados, filas, usarEstiloResumen = false, totales = []) {
    if (!filas.length && !totales.length) {
        destino.textContent = 'Sin filas para mostrar.';
        return;
    }
    const contenedor = document.createElement('div');
    contenedor.className = usarEstiloResumen ? 'ti-resumen-wrap' : 'ti-mensual__tabla';
    const tabla = document.createElement('table');
    tabla.className = usarEstiloResumen ? 'ti-resumen-table' : 'ti-hist-table';
    const cabecera = tabla.createTHead().insertRow();
    encabezados.forEach(texto => {
        const celda = document.createElement('th');
        celda.scope = 'col';
        celda.textContent = texto;
        cabecera.append(celda);
    });
    const cuerpo = tabla.createTBody();
    filas.forEach(valores => {
        const fila = cuerpo.insertRow();
        valores.forEach(valor => fila.insertCell().textContent = valor ?? '—');
    });
    if (totales.length) {
        const pie = tabla.createTFoot();
        totales.forEach(valores => {
            const fila = pie.insertRow();
            fila.className = 'ti-resumen-foot';
            valores.forEach(valor => fila.insertCell().textContent = valor);
        });
    }
    contenedor.append(tabla);
    destino.replaceChildren(contenedor);
}

function esEmbalaje(nombre, categoria) {
    const nombreNormalizado = (nombre || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return (categoria || '').toLowerCase().includes('embalaje') &&
        !/\b(?:papel\s+parafinado|rollos?\s+termicos?)\b/.test(nombreNormalizado);
}

function listarEmbalajes(productos, nombresCategorias) {
    return productos.filter(p => esEmbalaje(p.name, nombresCategorias.get(String(p.idCategory))))
        .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'));
}

async function exportarToma(toma, boton, mes, archivo = `toma_inventario_${toma.id}_${mes}.xlsx`) {
    const XLSX = window.XLSX;
    if (!XLSX) {
        alert('No se pudo cargar el exportador de Excel. Recarga la página e intenta de nuevo.');
        return;
    }

    boton.disabled = true;
    try {
        const [{ data: categorias, error }, productos] = await Promise.all([
            supabase.from('categorias').select('id_category, name'),
            getProductos(true),
        ]);
        if (error) throw error;

        const nombresCategorias = new Map(categorias.map(c => [String(c.id_category), c.name]));
        const idsEnToma = new Set(toma.productos.map(p => String(p.productoId)));
        const contados = toma.productos
            .filter(p => p.stockFisico != null)
            .sort((a, b) => (a.productoNombre || '').localeCompare(b.productoNombre || '', 'es'));
        const excluidos = productos
            .filter(p => p.excluirInventario && !idsEnToma.has(String(p.id)))
            .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es'));
        const embalajes = listarEmbalajes(productos, nombresCategorias);
        const filaContada = p => [
            p.productoNombre, p.categoria, p.stockFisico, p.unidad, p.precio,
        ];
        const hojaConteo = crearHojaToma(XLSX, contados.map(filaContada), 'Stock contado');

        const hojaExcluidos = crearHojaToma(XLSX, excluidos.map(p => [
            p.name, nombresCategorias.get(String(p.idCategory)) || '', null, p.measurementUnit, p.price,
        ]), 'Cantidad');
        const embalajesContados = contados.filter(p => esEmbalaje(p.productoNombre, p.categoria));
        const hojaEmbalajes = crearHojaToma(XLSX, embalajesContados.map(filaContada),
            'Stock contado', true);
        const preciosToma = new Map(toma.productos.map(p => [String(p.productoId), Number(p.precio)]));
        const hojaSalidas = await crearHojaSalidasEmbalajes(XLSX, embalajes, mes, preciosToma);
        const hojaDetallePedidos = await crearHojaDetallePedidos(XLSX, mes, productos, nombresCategorias);

        const libro = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(libro, hojaConteo, 'Productos contados');
        XLSX.utils.book_append_sheet(libro, hojaExcluidos, 'Excluidos (catálogo actual)');
        XLSX.utils.book_append_sheet(libro, hojaEmbalajes, 'Embalajes');
        XLSX.utils.book_append_sheet(libro, hojaSalidas, 'Salidas de embalajes');
        XLSX.utils.book_append_sheet(libro, hojaDetallePedidos, 'Detalle Pedidos');
        XLSX.writeFile(libro, archivo);
    } catch (error) {
        console.error('Error exportando toma de inventario:', error);
        alert('No se pudo descargar el Excel de la toma. Intenta de nuevo.');
    } finally {
        boton.disabled = false;
    }
}

async function crearHojaSalidasEmbalajes(XLSX, embalajes, mes, preciosToma) {
    const { porSede, totales, primerDia, ultimoDia } = await cargarSalidasEmbalajes(embalajes, mes);
    const sumar = valores => valores.reduce((total, valor) => total + valor, 0);
    const codColumna = XLSX.utils.encode_col;
    const columnaTotal = codColumna(embalajes.length + 1);
    const encabezadoSalidas = 4;
    const primeraSalida = encabezadoSalidas + 1;
    const filas = [...porSede].map(([sede, cantidades], indice) => {
        const fila = indice + primeraSalida;
        const ultimaReferencia = codColumna(embalajes.length);
        return [capitalizarSede(sede), ...cantidades, {
            t: 'n', v: sumar(cantidades), f: `SUM(B${fila}:${ultimaReferencia}${fila})`,
        }];
    });
    const filaTotal = filas.length + primeraSalida;
    const pie = [...totales, sumar(totales)].map((total, indice) => {
        if (!filas.length) return total;
        const columna = codColumna(indice + 1);
        return { t: 'n', v: total, f: `SUM(${columna}${primeraSalida}:${columna}${filaTotal - 1})` };
    });
    const encabezadoCostos = filaTotal + 3;
    const costos = embalajes.map((p, indice) => {
        const precio = preciosToma.get(String(p.id)) || Number(p.price) || 0;
        const colReferencia = codColumna(indice + 1);
        const fila = encabezadoCostos + indice + 1;
        return [
            p.name,
            { t: 'n', v: totales[indice], f: `${colReferencia}${filaTotal}` },
            precio ? { t: 'n', v: precio, z: FORMATO_EXCEL_PESOS } : null,
            precio ? (preciosToma.get(String(p.id)) ? 'Toma de inventario' : 'Catálogo vigente') : 'Sin precio',
            { t: 'n', v: totales[indice] * precio, f: `B${fila}*C${fila}`, z: FORMATO_EXCEL_PESOS },
        ];
    });
    const filaTotalCostos = encabezadoCostos + costos.length + 1;
    const totalCostos = { t: 'n', v: sumar(costos.map(fila => fila[4].v)), z: FORMATO_EXCEL_PESOS };
    if (costos.length) totalCostos.f = `SUM(E${encabezadoCostos + 1}:E${filaTotalCostos - 1})`;

    const hoja = XLSX.utils.aoa_to_sheet([
        [`Salidas por fecha de entrega del ${primerDia} al ${ultimoDia} · hora de Colombia · unidades`],
        [],
        [],
        ['Sede', ...embalajes.map(p => p.name), 'Total general'],
        ...filas,
        ['Total general', ...pie],
        [],
        ['Valor estimado de las salidas a precios de referencia'],
        ['Embalaje', 'Unidades', 'Precio unitario', 'Origen del precio', 'Valor de las salidas'],
        ...costos,
        ['Total valor de las salidas', null, null, null, totalCostos],
    ]);
    const anchos = [34, ...embalajes.map(p => Math.max(17, p.name.length + 2)), 19];
    [34, 14, 18, 24, 23].forEach((ancho, indice) => {
        anchos[indice] = Math.max(anchos[indice] || 0, ancho);
    });
    hoja['!cols'] = anchos.map(wch => ({ wch }));
    if (filas.length) hoja['!autofilter'] = { ref: `A${encabezadoSalidas}:${columnaTotal}${filaTotal - 1}` };
    estilizarTablaExcel(XLSX, hoja, encabezadoSalidas, filaTotal, embalajes.length + 2, [encabezadoSalidas, filaTotal]);
    estilizarTablaExcel(XLSX, hoja, encabezadoCostos, filaTotalCostos, 5, [encabezadoCostos, filaTotalCostos]);
    return hoja;
}

async function cargarSalidasEmbalajes(embalajes, mes) {
    const referencias = new Map(embalajes.map((p, indice) => [String(p.id), indice]));
    const normalizarNombre = nombre => (nombre || '').trim().toLowerCase();
    const porNombre = new Map(embalajes.map((p, indice) => [normalizarNombre(p.name), indice]));
    const [anio, numeroMes] = mes.split('-').map(Number);
    const primerDia = `${mes}-01`;
    const ultimoDia = new Date(Date.UTC(anio, numeroMes, 0)).toISOString().slice(0, 10);
    // Los pedidos antiguos pueden tener un timestamp en vez de una fecha de calendario.
    const limiteConsulta = sumarDiasISO(ultimoDia, 2);
    const porSede = new Map();
    const totales = embalajes.map(() => 0);
    const pagina = 500;

    for (let offset = 0; embalajes.length; offset += pagina) {
        const { data, error } = await supabase.from('pedidos_planta')
            .select('delivery_date, user_sede, products, eliminado')
            .in('status', ['entregado', 'pagado'])
            .gte('delivery_date', primerDia)
            .lt('delivery_date', limiteConsulta)
            .order('delivery_date').order('id')
            .range(offset, offset + pagina - 1);
        if (error) throw error;
        for (const pedido of data) {
            if (pedido.eliminado) continue;
            const fechaEntrega = fechaISOColombia(pedido.delivery_date);
            if (fechaEntrega < primerDia || fechaEntrega > ultimoDia) continue;
            const sede = pedido.user_sede?.trim().toLowerCase() || 'Sin sede';
            for (const producto of pedido.products || []) {
                const columna = porNombre.get(normalizarNombre(producto.name))
                    ?? referencias.get(String(producto.idProduct));
                const cantidad = Number(producto.quantity);
                if (columna === undefined || !Number.isFinite(cantidad) || cantidad <= 0) continue;
                if (!porSede.has(sede)) porSede.set(sede, embalajes.map(() => 0));
                porSede.get(sede)[columna] += cantidad;
                totales[columna] += cantidad;
            }
        }
        if (data.length < pagina) break;
    }

    return {
        porSede: [...porSede].sort(([a], [b]) => a.localeCompare(b, 'es')),
        totales, primerDia, ultimoDia,
    };
}

async function crearHojaDetallePedidos(XLSX, mes, productos, nombresCategorias) {
    const [anio, numeroMes] = mes.split('-').map(Number);
    const primerDia  = `${mes}-01`;
    const ultimoDia  = new Date(Date.UTC(anio, numeroMes, 0)).toISOString().slice(0, 10);
    const limiteConsulta = sumarDiasISO(ultimoDia, 2);

    const nombreCatMap = new Map(
        productos.map(p => [(p.name || '').trim().toLowerCase(), nombresCategorias.get(String(p.idCategory)) || '—'])
    );

    const pedidosFila = [];
    const pagina = 1000;
    for (let offset = 0; ; offset += pagina) {
        const { data, error } = await supabase.from('pedidos_planta')
            .select('id_pedido, delivery_date, user_sede, status, products, eliminado')
            .in('status', ['entregado', 'pagado'])
            .gte('delivery_date', primerDia)
            .lt('delivery_date', limiteConsulta)
            .order('id_pedido', { ascending: true })
            .range(offset, offset + pagina - 1);
        if (error) throw error;
        for (const pedido of data || []) {
            if (pedido.eliminado) continue;
            const fechaEntrega = fechaISOColombia(pedido.delivery_date);
            if (fechaEntrega < primerDia || fechaEntrega > ultimoDia) continue;
            const sede = (pedido.user_sede || '').toLowerCase();
            const prods = pedido.products || [];
            if (prods.length === 0) {
                pedidosFila.push([pedido.id_pedido, fechaEntrega, sede, '(sin productos)', '—', '']);
            } else {
                for (const prod of prods) {
                    const nombre = (prod.name || '').trim();
                    const cantidad = Number(prod.quantity) || 0;
                    pedidosFila.push([
                        pedido.id_pedido,
                        fechaEntrega,
                        sede,
                        nombre,
                        nombreCatMap.get(nombre.toLowerCase()) || '—',
                        cantidad,
                    ]);
                }
            }
        }
        if (!data || data.length < pagina) break;
    }

    const filaEncabezados = 1;
    const ultimaFila = filaEncabezados + pedidosFila.length;

    const hoja = XLSX.utils.aoa_to_sheet([
        ['ID Pedido', 'Fecha Entrega', 'Sede', 'Producto', 'Categoría', 'Cantidad'],
        ...pedidosFila,
    ]);
    hoja['!cols'] = [{ wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 36 }, { wch: 24 }, { wch: 10 }];
    if (pedidosFila.length) hoja['!autofilter'] = { ref: `A${filaEncabezados}:F${ultimaFila}` };
    estilizarTablaExcel(XLSX, hoja, filaEncabezados, ultimaFila, 6, [filaEncabezados]);
    return hoja;
}

function crearHojaToma(XLSX, productos, encabezadoStock, mostrarTotalUnidades = false) {
    const filaEncabezados = 4;
    const primeraFila = filaEncabezados + 1;
    const ultimaFila = Math.max(primeraFila, filaEncabezados + productos.length);
    let total = 0;
    let totalUnidades = 0;
    const filas = productos.map(([nombre, categoria, stock, unidad, precio], indice) => {
        const cantidad = stock == null ? null : Number(stock) || 0;
        const precioUnitario = Number(precio) || 0;
        const valor = cantidad * precioUnitario;
        const fila = primeraFila + indice;
        total += valor;
        totalUnidades += cantidad;
        return [
            nombre, categoria, cantidad, unidad,
            precioUnitario === 0 ? null : { t: 'n', v: precioUnitario, z: FORMATO_EXCEL_PESOS },
            cantidad === null
                ? { t: 's', v: '', f: `IF(ISNUMBER(C${fila}),C${fila}*E${fila},"")`, z: FORMATO_EXCEL_PESOS }
                : { t: 'n', v: valor, f: `C${fila}*E${fila}`, z: FORMATO_EXCEL_PESOS },
        ];
    });

    const datosHoja = [
        [
            'Total de productos', { t: 'n', v: productos.length, f: `COUNTA(A${primeraFila}:A${ultimaFila})` },
            null, 'Total de inventario', { t: 'n', v: total, f: `SUM(F${primeraFila}:F${ultimaFila})`, z: FORMATO_EXCEL_PESOS },
        ],
        [],
        [],
        ['Producto', 'Categoría', encabezadoStock, 'Unidad', 'Precio unitario', 'Total por producto'],
        ...filas,
    ];
    const filasResaltadas = [filaEncabezados];
    if (mostrarTotalUnidades) {
        const celdaTotal = { t: 'n', v: totalUnidades };
        if (filas.length) celdaTotal.f = `SUM(C${primeraFila}:C${ultimaFila})`;
        datosHoja.push(['Total de unidades en stock', null, celdaTotal]);
        filasResaltadas.push(datosHoja.length);
    }
    const hoja = XLSX.utils.aoa_to_sheet(datosHoja);
    hoja['!cols'] = [45, 24, 16, 26, 23, 26].map(wch => ({ wch }));
    if (filas.length) hoja['!autofilter'] = { ref: `A${filaEncabezados}:F${ultimaFila}` };
    estilizarTablaExcel(XLSX, hoja, filaEncabezados, datosHoja.length, 6, filasResaltadas);
    for (const columna of ['A', 'B', 'D', 'E']) {
        aplicarEstiloExcel(hoja[`${columna}1`], true);
    }
    return hoja;
}

function estilizarTablaExcel(XLSX, hoja, inicio, fin, columnas, filasResaltadas) {
    for (let fila = inicio; fila <= fin; fila++) {
        const resaltada = filasResaltadas.includes(fila);
        for (let columna = 0; columna < columnas; columna++) {
            const direccion = XLSX.utils.encode_cell({ r: fila - 1, c: columna });
            const celda = hoja[direccion] ??= { t: 's', v: '' };
            aplicarEstiloExcel(celda, resaltada);
        }
    }
}

function aplicarEstiloExcel(celda, resaltada) {
    const linea = { style: 'thin', color: { rgb: 'C0C0C0' } };
    celda.s = {
        alignment: { horizontal: 'center', vertical: 'center' },
        border: { top: linea, right: linea, bottom: linea, left: linea },
    };
    if (resaltada) {
        celda.s.font = { bold: true };
        celda.s.fill = { patternType: 'solid', fgColor: { rgb: 'E7E7E7' } };
    }
    if (celda.t === 'n' || celda.z) celda.s.numFmt = celda.z || '#,##0';
}

document.getElementById('btn-cerrar-detalle').addEventListener('click', () => {
    document.getElementById('modal-ti-detalle').close();
});
document.getElementById('modal-ti-detalle').addEventListener('click', (e) => {
    if (e.target === document.getElementById('modal-ti-detalle'))
        document.getElementById('modal-ti-detalle').close();
});

// ══════════════════════════════════════════════════════════════════════════════
//  VISTA: TOMA ACTIVA
// ══════════════════════════════════════════════════════════════════════════════

async function mostrarVistaActiva() {
    // Categorias pueden no estar cargadas si venimos de un reload con toma existente
    if (!Object.keys(categoriasMap).length) {
        const { data: rawCats } = await supabase.from('categorias').select('id_category, name');
        (rawCats || []).forEach(c => { categoriasMap[String(c.id_category)] = c.name; });
    }

    vistaSinToma.hidden = true;
    vistaActiva.style.display  = '';

    document.getElementById('ti-status-fecha').textContent =
        `Iniciada: ${formatFecha(tomaActual.fecha_inicio)}`;
    document.getElementById('ti-status-usuario').textContent =
        `Usuario: ${tomaActual.usuario}`;

    // Poblar filtro de categorias
    const cats = [...new Set(tomaActual.productos.map(p => p.categoria))].sort();
    tiFilterCat.innerHTML =
        '<option value="">Todas las categorias</option>' +
        cats.map(c => `<option value="${c}">${c}</option>`).join('');

    renderTabla();
    actualizarProgreso();
}

// ── Render tabla ──────────────────────────────────────────────────────────────
function renderTabla() {
    const term      = tiSearch.value.trim().toLowerCase();
    const catFilt   = tiFilterCat.value;
    const onlyDiff  = tiOnlyDiff.checked;
    const onlyUnc   = tiOnlyUncount.checked;

    let items = tomaActual.productos;
    if (term)     items = items.filter(p => p.productoNombre.toLowerCase().includes(term));
    if (catFilt)  items = items.filter(p => p.categoria === catFilt);
    if (onlyDiff) items = items.filter(p => p.stockFisico !== null && p.diferencia !== 0);
    if (onlyUnc)  items = items.filter(p => p.stockFisico === null);

    if (!items.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="inf-empty" style="padding:3rem">Sin productos que coincidan.</td></tr>`;
        return;
    }

    tbody.innerHTML = items.map(p => {
        // Buscar indice real en el array maestro (por referencia)
        const idx = tomaActual.productos.indexOf(p);
        const contado  = p.stockFisico !== null;
        const tieneDif = contado && p.diferencia !== 0;
        const rowCls   = !contado ? '' : (tieneDif ? 'ti-row--diff' : 'ti-row--ok');

        let difHtml = '<td class="col-num ti-dif-cell">—</td>';
        if (contado) {
            const d   = p.diferencia;
            const cls = d > 0 ? 'ti-dif--pos' : (d < 0 ? 'ti-dif--neg' : 'ti-dif--zero');
            const sig = d > 0 ? '+' : '';
            difHtml = `<td class="col-num ti-dif-cell"><span class="ti-dif ${cls}">${sig}${d}</span></td>`;
        }

        return `<tr class="ti-row ${rowCls}" data-idx="${idx}">
            <td class="ti-cell-prod" title="${p.productoNombre}">${p.productoNombre}</td>
            <td class="ti-cell-cat">${p.categoria}</td>
            <td class="col-num">${p.unidad}</td>
            <td class="col-num">${p.stockSistema}</td>
            <td class="col-num">
                <input type="number" class="ti-input-fisico"
                       min="0" step="any" data-idx="${idx}"
                       value="${p.stockFisico !== null ? p.stockFisico : ''}"
                       placeholder="—">
            </td>
            ${difHtml}
            <td>
                <input type="text" class="ti-input-obs" data-idx="${idx}"
                       value="${p.observacion || ''}" placeholder="Observacion...">
            </td>
        </tr>`;
    }).join('');
}

// ── Listeners de inputs en tabla ──────────────────────────────────────────────
tbody.addEventListener('input', (e) => {
    const target = e.target;
    const idx    = parseInt(target.dataset.idx);
    if (isNaN(idx)) return;

    const prod = tomaActual.productos[idx];

    if (target.classList.contains('ti-input-fisico')) {
        const val = target.value.trim();
        if (val === '') {
            prod.stockFisico = null;
            prod.diferencia  = null;
        } else {
            const num = parseFloat(val);
            prod.stockFisico = isNaN(num) ? null : num;
            prod.diferencia  = prod.stockFisico !== null
                ? redondear(prod.stockFisico - prod.stockSistema)
                : null;
        }
        actualizarFilaDif(target.closest('tr'), prod);
        actualizarProgreso();
        scheduleSave();
    }

    if (target.classList.contains('ti-input-obs')) {
        prod.observacion = target.value;
        scheduleSave();
    }
});

function actualizarFilaDif(row, prod) {
    const contado  = prod.stockFisico !== null;
    const tieneDif = contado && prod.diferencia !== 0;
    row.className = `ti-row ${!contado ? '' : (tieneDif ? 'ti-row--diff' : 'ti-row--ok')}`;

    const cell = row.querySelector('.ti-dif-cell');
    if (!cell) return;
    if (!contado) {
        cell.textContent = '—';
        return;
    }
    const d   = prod.diferencia;
    const cls = d > 0 ? 'ti-dif--pos' : (d < 0 ? 'ti-dif--neg' : 'ti-dif--zero');
    const sig = d > 0 ? '+' : '';
    cell.innerHTML = `<span class="ti-dif ${cls}">${sig}${d}</span>`;
}

// ── Progreso ──────────────────────────────────────────────────────────────────
function actualizarProgreso() {
    const total    = tomaActual.productos.length;
    const contados = tomaActual.productos.filter(p => p.stockFisico !== null).length;
    const pct      = total ? Math.round((contados / total) * 100) : 0;
    document.getElementById('ti-status-progreso').textContent =
        `${contados} / ${total} productos contados`;
    document.getElementById('ti-progress-bar').style.width = pct + '%';
}

// ── Filtros ───────────────────────────────────────────────────────────────────
tiSearch.addEventListener('input', renderTabla);
tiFilterCat.addEventListener('change', renderTabla);
tiOnlyDiff.addEventListener('change', renderTabla);
tiOnlyUncount.addEventListener('change', renderTabla);

// ── Auto-save ─────────────────────────────────────────────────────────────────
const debouncedSave = debounce(guardarProgreso, 2000);

function scheduleSave() {
    _pendienteSave = true;
    autosaveText.textContent = 'Sin guardar...';
    autosaveText.className   = '';
    debouncedSave();
}

function tieneDatosDeConteo(toma) {
    return toma.productos.some(p => p.stockFisico != null || p.observacion?.trim());
}

function guardarProgreso() {
    if (guardadoEnCurso) return guardadoEnCurso;
    if (!tomaActual || !_pendienteSave) return Promise.resolve(true);
    return guardadoEnCurso = persistirProgreso(tomaActual).finally(() => {
        guardadoEnCurso = null;
    });
}

async function persistirProgreso(toma) {
    try {
        while (_pendienteSave) {
            _pendienteSave = false;
            if (!toma.id && !tieneDatosDeConteo(toma)) {
                autosaveText.textContent = 'Sin cambios';
                autosaveText.className = '';
                continue;
            }

            autosaveText.textContent = 'Guardando...';
            if (toma.id) {
                const { error } = await supabase.from('inventarios')
                    .update({ productos: toma.productos })
                    .eq('id', toma.id).eq('estado', 'en_progreso');
                if (error) throw error;
            } else {
                const { data: activa, error: errorActiva } = await supabase.from('inventarios')
                    .select('id').eq('estado', 'en_progreso').maybeSingle();
                if (errorActiva) throw errorActiva;
                if (activa) throw new Error('Ya hay una toma activa.');
                if (!tieneDatosDeConteo(toma)) {
                    autosaveText.textContent = 'Sin cambios';
                    continue;
                }

                const { data, error } = await supabase.from('inventarios')
                    .insert({
                        usuario: toma.usuario,
                        fecha_inicio: toma.fecha_inicio,
                        estado: 'en_progreso',
                        productos: toma.productos,
                    })
                    .select('id').single();
                if (error) throw error;
                toma.id = data.id;
            }

            const hora = formatearFechaColombia(new Date(), { hour: '2-digit', minute: '2-digit' });
            autosaveText.textContent = `Guardado ${hora}`;
            autosaveText.className = 'ti-autosave--ok';
        }
        return true;
    } catch (e) {
        _pendienteSave = true;
        console.error('Error guardando progreso:', e);
        autosaveText.textContent = e.message === 'Ya hay una toma activa.' ? e.message : 'Error al guardar';
        autosaveText.className = 'ti-autosave--err';
        return false;
    }
}

// Forzar guardado antes de cerrar pestaña si hay cambios pendientes
window.addEventListener('beforeunload', (e) => {
    if (guardadoEnCurso || (_pendienteSave && (tomaActual?.id || (tomaActual && tieneDatosDeConteo(tomaActual))))) {
        guardarProgreso();
        e.preventDefault();
        e.returnValue = '';
    }
});

// ── Actualizar Stock Sistema ──────────────────────────────────────────────────
document.getElementById('btn-actualizar-stock').addEventListener('click', async () => {
    const btn = document.getElementById('btn-actualizar-stock');
    btn.disabled    = true;
    btn.textContent = 'Actualizando...';

    try {
        const ids = tomaActual.productos.map(p => p.productoId);
        const { data, error } = await supabase
            .from('productos')
            .select('id, stock')
            .in('id', ids);
        if (error) throw error;

        const mapaStock = {};
        data.forEach(p => { mapaStock[p.id] = p.stock ?? 0; });

        tomaActual.productos.forEach(p => {
            const nuevo = mapaStock[p.productoId];
            if (nuevo === undefined) return;
            p.stockSistema = nuevo;
            if (p.stockFisico !== null) {
                p.diferencia = redondear(p.stockFisico - nuevo);
            }
        });

        renderTabla();
        scheduleSave();
        btn.textContent = 'Stock actualizado';
    } catch (e) {
        console.error('Error actualizando stock:', e);
        alert('Error al actualizar: ' + e.message);
        btn.textContent = 'Actualizar Stock Sistema';
    } finally {
        btn.disabled = false;
        setTimeout(() => { btn.textContent = 'Actualizar Stock Sistema'; }, 3000);
    }
});

// ── Sincronizar exclusiones ───────────────────────────────────────────────────
document.getElementById('btn-sync-exclusiones').addEventListener('click', async () => {
    const btn = document.getElementById('btn-sync-exclusiones');
    btn.disabled    = true;
    btn.textContent = 'Sincronizando...';

    try {
        const productos = await getProductos(true);
        const excluidos = new Set(
            productos.filter(p => p.excluirInventario).map(p => String(p.id))
        );

        const antes = tomaActual.productos.length;
        tomaActual.productos = tomaActual.productos.filter(
            p => !excluidos.has(String(p.productoId))
        );
        const eliminados = antes - tomaActual.productos.length;

        if (eliminados === 0) {
            btn.textContent = 'Sin cambios';
            setTimeout(() => { btn.textContent = 'Sincronizar exclusiones'; btn.disabled = false; }, 2000);
            return;
        }

        scheduleSave();
        if (!await guardarProgreso()) throw new Error('No se pudieron guardar las exclusiones.');

        renderTabla();
        actualizarProgreso();
        btn.textContent = `${eliminados} producto${eliminados !== 1 ? 's' : ''} eliminado${eliminados !== 1 ? 's' : ''}`;
    } catch (e) {
        console.error('Error sincronizando exclusiones:', e);
        alert('Error: ' + e.message);
        btn.textContent = 'Sincronizar exclusiones';
    } finally {
        btn.disabled = false;
        setTimeout(() => { btn.textContent = 'Sincronizar exclusiones'; }, 3000);
    }
});

// ── Cancelar toma ─────────────────────────────────────────────────────────────
document.getElementById('btn-cancelar-toma').addEventListener('click', async () => {
    if (!confirm('Seguro que deseas cancelar esta toma? Se perdera el progreso actual.')) return;

    vistaActiva.inert = true;
    const pendiente = _pendienteSave;
    _pendienteSave = false;
    try {
        await guardadoEnCurso;
        if (tomaActual.id) {
            const { error } = await supabase
                .from('inventarios')
                .update({ estado: 'cancelado', fecha_cierre: new Date().toISOString() })
                .eq('id', tomaActual.id).eq('estado', 'en_progreso');
            if (error) throw error;
        }
        tomaActual = null;
        _pendienteSave = false;
        mostrarVistaSinToma();
        cargarHistorial();
    } catch (error) {
        if (pendiente || _pendienteSave) scheduleSave();
        alert('Error al cancelar: ' + error.message);
    } finally {
        vistaActiva.inert = false;
    }
});

// ── Abrir modal de resumen ────────────────────────────────────────────────────
document.getElementById('btn-ver-resumen').addEventListener('click', () => {
    if (!tomaActual) return;
    if (!tieneDatosDeConteo(tomaActual)) {
        alert('Registra un conteo o una observación antes de cerrar la toma.');
        return;
    }
    const r = calcularResumen();
    document.getElementById('ti-resumen-stats').innerHTML =
        renderResumenStats(r, null);
    document.getElementById('ti-resumen-tabla-wrap').innerHTML =
        renderTablaResumen(tomaActual.productos, false);
    document.getElementById('modal-ti-resumen').showModal();
});

document.getElementById('btn-resumen-actualizar').addEventListener('click', () => {
    if (!tomaActual) return;
    const r = calcularResumen();
    document.getElementById('ti-resumen-stats').innerHTML = renderResumenStats(r, null);
    document.getElementById('ti-resumen-tabla-wrap').innerHTML = renderTablaResumen(tomaActual.productos, false);
});

document.getElementById('btn-resumen-seguir').addEventListener('click', () => {
    document.getElementById('modal-ti-resumen').close();
});
document.getElementById('modal-ti-resumen').addEventListener('click', (e) => {
    if (e.target === document.getElementById('modal-ti-resumen'))
        document.getElementById('modal-ti-resumen').close();
});

// ── Cerrar sin aplicar ────────────────────────────────────────────────────────
document.getElementById('btn-cerrar-sin-aplicar').addEventListener('click', async () => {
    if (!confirm('Cerrar la toma sin aplicar los ajustes de stock?')) return;
    await cerrarToma(false);
});

// ── Aplicar y cerrar ──────────────────────────────────────────────────────────
document.getElementById('btn-aplicar-cerrar').addEventListener('click', async () => {
    const conDif = tomaActual.productos.filter(
        p => p.stockFisico !== null && p.diferencia !== 0
    );
    if (!conDif.length) {
        if (!confirm('No hay diferencias que aplicar. Cerrar la toma igualmente?')) return;
        await cerrarToma(false);
        return;
    }
    if (!confirm(`Se aplicaran ${conDif.length} ajuste(s) de stock. Confirmar?`)) return;
    await cerrarToma(true);
});

// ── Helpers de resumen ────────────────────────────────────────────────────────
function calcularResumen() {
    const prods    = tomaActual.productos;
    const contados = prods.filter(p => p.stockFisico !== null).length;
    const sinDif   = prods.filter(p => p.stockFisico !== null && p.diferencia === 0).length;
    const conDif   = prods.filter(p => p.stockFisico !== null && p.diferencia !== 0);

    // IRA — Precisión de Inventario (inventory record accuracy)
    const ira = contados > 0 ? Math.round((sinDif / contados) * 1000) / 10 : null;

    // Valor monetario de las diferencias: suma de |diferencia| × precio
    const valorDiferencias = conDif.reduce((sum, p) => {
        return sum + Math.abs(p.diferencia ?? 0) * (p.precio ?? 0);
    }, 0);

    // Valor total del inventario contado (stock sistema × precio)
    const valorTotalInventario = prods
        .filter(p => p.stockFisico !== null && (p.precio ?? 0) > 0)
        .reduce((sum, p) => sum + p.stockSistema * (p.precio ?? 0), 0);

    return {
        totalProductos:      prods.length,
        contados,
        sinContar:           prods.length - contados,
        conDiferencia:       conDif.length,
        sinDiferencia:       sinDif,
        ira,
        valorDiferencias,
        valorTotalInventario,
    };
}

function renderResumenStats(r, productos) {
    // Acepta resumen pre-calculado o calcula desde el array de productos
    const total    = r?.totalProductos ?? productos?.length ?? 0;
    const contados = r?.contados       ?? productos?.filter(p => p.stockFisico !== null).length ?? 0;
    const sinC     = r?.sinContar      ?? (total - contados);
    const conDif   = r?.conDiferencia  ?? productos?.filter(p => p.stockFisico !== null && p.diferencia !== 0).length ?? 0;
    const ira      = r?.ira            ?? null;
    const valorDif = r?.valorDiferencias ?? null;

    // Color IRA segun meta estandar de inventarios
    const iraColor = ira === null ? '' :
        ira >= 98 ? 'ti-stat__val--ok' :
        ira >= 95 ? 'ti-stat__val--warn' : 'ti-stat__val--err';
    const iraLabel = ira === null ? '—' : `${ira}%`;

    const valorLabel = valorDif === null || valorDif === 0
        ? (valorDif === 0 ? formatCOP.format(0) : '—')
        : formatCOP.format(valorDif);

    return `<div class="ti-stats-row">
        <div class="ti-stat">
            <span class="ti-stat__val">${total}</span>
            <span class="ti-stat__label">Total</span>
        </div>
        <div class="ti-stat">
            <span class="ti-stat__val ti-stat__val--ok">${contados}</span>
            <span class="ti-stat__label">Contados</span>
        </div>
        <div class="ti-stat">
            <span class="ti-stat__val ti-stat__val--warn">${sinC}</span>
            <span class="ti-stat__label">Sin contar</span>
        </div>
        <div class="ti-stat">
            <span class="ti-stat__val ti-stat__val--err">${conDif}</span>
            <span class="ti-stat__label">Con diferencia</span>
        </div>
        <div class="ti-stat ti-stat--ira">
            <span class="ti-stat__val ${iraColor}">${iraLabel}</span>
            <span class="ti-stat__label">IRA</span>
        </div>
        <div class="ti-stat ti-stat--valor">
            <span class="ti-stat__val ti-stat__val--dinero">${valorLabel}</span>
            <span class="ti-stat__label">Valor en diferencias</span>
        </div>
    </div>
    <p class="ti-ira-nota">
        <strong>IRA</strong> (Inventory Record Accuracy): porcentaje de productos contados que cuadran exactamente con el sistema.
        Meta recomendada: <strong>&ge;98%</strong>.
        ${ira !== null && ira < 98 ? `<span style="color:#c0392b">Esta toma: ${ira}% — revisar causas de diferencias.</span>` : ''}
    </p>`;
}

function renderTablaResumen(productos, mostrarTodos) {
    // mostrarTodos=true: todos los contados (historial)
    // mostrarTodos=false: solo los que tienen diferencia (resumen antes de cerrar)
    const items = mostrarTodos
        ? productos.filter(p => p.stockFisico !== null).sort((a, b) =>
            (a.productoNombre || '').localeCompare(b.productoNombre || '', 'es'))
        : productos.filter(p => p.stockFisico !== null && p.diferencia !== 0);

    if (!items.length) {
        return `<p class="inf-empty" style="padding:2rem 0">
            ${mostrarTodos ? 'No se contaron productos.' : 'No hay diferencias. Todo cuadra!'}
        </p>`;
    }

    const hayPrecios = items.some(p => (p.precio ?? 0) > 0);
    const totalValorDif = items.reduce((sum, p) =>
        sum + Math.abs(p.diferencia ?? 0) * (p.precio ?? 0), 0);

    const filas = items.map(p => {
        const d   = p.diferencia ?? 0;
        const cls = d > 0 ? 'ti-dif--pos' : (d < 0 ? 'ti-dif--neg' : 'ti-dif--zero');
        const sig = d > 0 ? '+' : '';
        const precio = p.precio ?? 0;
        const valDif = precio > 0
            ? `<td class="col-val">${formatCOP.format(Math.abs(d) * precio)}</td>`
            : `<td class="col-val--vacio">—</td>`;
        return `<tr>
            <td class="col-prod" title="${p.productoNombre}">${p.productoNombre}</td>
            <td class="col-num">${p.stockSistema}</td>
            <td class="col-num" style="font-weight:600">${p.stockFisico}</td>
            <td class="col-num"><span class="ti-dif ${cls}">${sig}${d}</span></td>
            ${valDif}
        </tr>`;
    }).join('');

    const filaPie = hayPrecios ? `
        <tr class="ti-resumen-foot">
            <td>Total valor en diferencias</td>
            <td colspan="3"></td>
            <td class="col-right">${formatCOP.format(totalValorDif)}</td>
        </tr>` : '';

    return `<div class="ti-resumen-wrap">
        <table class="ti-resumen-table">
            <thead>
                <tr>
                    <th>Producto</th>
                    <th class="col-num">Stock Sistema</th>
                    <th class="col-num">Conteo Fisico</th>
                    <th class="col-num">Diferencia</th>
                    <th class="col-right">Valor</th>
                </tr>
            </thead>
            <tbody>${filas}${filaPie}</tbody>
        </table>
    </div>`;
}

// ── Cerrar toma ───────────────────────────────────────────────────────────────
async function cerrarToma(aplicarAjustes) {
    const btnAplicar = document.getElementById('btn-aplicar-cerrar');
    const btnSin     = document.getElementById('btn-cerrar-sin-aplicar');
    const btn        = aplicarAjustes ? btnAplicar : btnSin;
    if (vistaActiva.inert) return;
    if (!tomaActual || !tieneDatosDeConteo(tomaActual)) return;
    const etiqueta = btn.textContent;
    vistaActiva.inert = true;
    btnAplicar.disabled = true;
    btnSin.disabled = true;
    btn.textContent = 'Procesando...';

    try {
        if (!await guardarProgreso() || !tomaActual.id) {
            throw new Error('No se pudo guardar el conteo.');
        }
        // 1. Aplicar ajustes de stock producto por producto
        if (aplicarAjustes) {
            const conDif = tomaActual.productos.filter(
                p => p.stockFisico !== null && p.diferencia !== 0
            );

            // Leer stocks actuales desde BD — pueden diferir del snapshot
            // por movimientos legítimos ocurridos después de iniciar la toma
            const ids = conDif.map(p => p.productoId);
            const { data: stocksActuales, error: errStocks } = await supabase
                .from('productos').select('id, stock').in('id', ids);
            if (errStocks) throw errStocks;
            const mapaStock = Object.fromEntries(
                stocksActuales.map(p => [p.id, p.stock ?? 0])
            );

            for (const p of conDif) {
                // stockNuevo = stock actual en BD + diferencia detectada en el conteo
                // Así los movimientos posteriores al inventario no se pierden
                const stockActualBD = mapaStock[p.productoId] ?? p.stockSistema;
                const stockNuevo    = redondear(stockActualBD + p.diferencia);
                await ejecutarAjusteStock({
                    productId:  p.productoId,
                    name:       p.productoNombre,
                    stockNuevo,
                    motivo:     `Toma de Inventario #${tomaActual.id}`,
                    notas:      p.observacion || '',
                    usuario:    usuarioActual,
                });
            }
            invalidarProductos();
        }

        // 2. Calcular y guardar resumen final
        const resumenCalc = calcularResumen();
        const resumen = {
            ...resumenCalc,
            ajustesAplicados: aplicarAjustes,
        };

        // 3. Marcar como cerrado
        const { error } = await supabase
            .from('inventarios')
            .update({
                estado:       'cerrado',
                fecha_cierre: new Date().toISOString(),
                productos:    tomaActual.productos,
                resumen,
            })
            .eq('id', tomaActual.id);
        if (error) throw error;

        document.getElementById('modal-ti-resumen').close();
        tomaActual     = null;
        _pendienteSave = false;

        mostrarVistaSinToma();
        cargarHistorial();

        const msg = aplicarAjustes
            ? `Toma cerrada. ${resumen.conDiferencia} ajuste(s) aplicados al stock.`
            : 'Toma cerrada sin aplicar ajustes.';
        alert(msg);

    } catch (e) {
        console.error('Error cerrando toma:', e);
        alert('Error al cerrar la toma: ' + e.message);
    } finally {
        vistaActiva.inert = false;
        btnAplicar.disabled = false;
        btnSin.disabled = false;
        btn.textContent = etiqueta;
    }
}
