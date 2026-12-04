import { formatearFechaColombia, fechaISOColombia, sumarDiasISO } from '../Shared/fechasColombia.js';
import { supabase } from '../Api/supabaseConfig.js';
import { CargarHeader, CargarSidebar, capitalizarSede } from '../DrivePizza/Shared/components.js';
import { verificarAccesoPlanta } from '../Auth/plantaAuth.js';
CargarSidebar();
import { getPeriodo, getNumeroPeriodo, toISO, pedidosLiquidables, devolucionesLiquidables, colFechaToUTC } from '../Shared/semanas.js';

let offsetSemanas = 0;

const MESES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];

function formatLabel(desde, hasta) {
    const semana = getNumeroPeriodo(desde);
    const dL = desde.getDate(), mL = MESES[desde.getMonth()];
    const dD = hasta.getDate(), mD = MESES[hasta.getMonth()];
    return `Semana #${semana} del ${dL} de ${mL} - ${dD} de ${mD} ${hasta.getFullYear()}`;
}

function formatFecha(isoStr) {
    if (!isoStr) return '—';
    return formatearFechaColombia(fechaISOColombia(isoStr), { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatPeso(n) {
    return '$' + Math.round(n || 0).toLocaleString('es-CO');
}

function badgeEstado(status) {
    const map = {
        pendiente: 'liq-estado--pendiente',
        entregado: 'liq-estado--entregado',
        pagado:    'liq-estado--pagado',
        cancelado: 'liq-estado--cancelado',
    };
    return `<span class="liq-estado ${map[status] || ''}">${status || '—'}</span>`;
}

// ── Cargar y renderizar ────────────────────────────────────────────────────
async function cargarInforme() {
    const content = document.getElementById('liq-content');
    content.innerHTML = '<p class="inf-empty">Cargando...</p>';

    const { desde: desdeDate, hasta: hastaDate } = getPeriodo(offsetSemanas);
    const desde = toISO(desdeDate);
    const hasta = toISO(hastaDate);

    document.getElementById('liq-semana-label').textContent = formatLabel(desdeDate, hastaDate);

    try {
        // Consultar pedidos y devoluciones en paralelo
        const [{ data: rawPedidos, error: errP }, { data: rawDevs, error: errD }] = await Promise.all([
            supabase
                .from('pedidos_planta')
                .select('id_pedido, delivery_date, user_sede, total, status, eliminado')
                .gte('delivery_date', desde)
                .lt('delivery_date', sumarDiasISO(hasta, 1))
                .order('delivery_date', { ascending: true }),
            supabase
                .from('movimientos')
                .select('sede, producto_nombre, cantidad, unidad_medida, precio, valor_total, subtipo')
                .eq('tipo', 'Devolución')
                .gte('fecha', colFechaToUTC(desde))
                .lt('fecha', colFechaToUTC(sumarDiasISO(hasta, 1)))
                .order('fecha', { ascending: true }),
        ]);

        if (errP) throw errP;
        if (errD) throw errD;

        if (!rawPedidos?.length) {
            content.innerHTML = '<p class="inf-empty">Sin pedidos para esta semana.</p>';
            return;
        }

        // Agrupar pedidos por sede (normalizado a minúscula)
        const gruposPedidos = {};
        pedidosLiquidables((rawPedidos || []).map(r => ({
            idPedido:    r.id_pedido,
            deliveryDate: r.delivery_date,
            user:        r.user_sede,
            total:       r.total,
            status:      r.status,
            eliminado:   r.eliminado,
        }))).forEach(p => {
            const sede = (p.user || 'Sin sede').toLowerCase();
            if (sede === 'planta producción' || sede === 'planta') return;
            if (!gruposPedidos[sede]) gruposPedidos[sede] = [];
            gruposPedidos[sede].push(p);
        });

        // Agrupar devoluciones por sede (normalizado a minúscula)
        const gruposDev = {};
        (rawDevs || []).forEach(r => {
            const sede = r.sede ? r.sede.toLowerCase() : null;
            if (!sede) return;
            if (!gruposDev[sede]) gruposDev[sede] = [];
            gruposDev[sede].push({
                productoNombre: r.producto_nombre,
                cantidad:       r.cantidad,
                unidadMedida:   r.unidad_medida,
                precio:         r.precio,
                valorTotal:     r.valor_total,
                subtipo:        r.subtipo,
            });
        });

        const sedes = Object.keys(gruposPedidos).sort();
        let totalGeneral = 0;

        const grid = document.createElement('div');
        grid.className = 'liq-grid';

        sedes.forEach(sede => {
            const pedidos     = gruposPedidos[sede];
            const devoluciones = devolucionesLiquidables(gruposDev[sede] || []);
            const subtotalPedidos = pedidos.reduce((s, p) => s + (p.total || 0), 0);
            const subtotalDev     = devoluciones.reduce((s, d) => s + (d.valorTotal || 0), 0);
            const totalSede       = subtotalPedidos - subtotalDev;
            totalGeneral += totalSede;

            // Filas de pedidos
            const rowsPedidos = pedidos.map(p => `
                <tr>
                    <td>#${p.idPedido ?? '—'}</td>
                    <td>${formatFecha(p.deliveryDate)}</td>
                    <td>${badgeEstado(p.status)}</td>
                    <td class="col-total">${formatPeso(p.total)}</td>
                </tr>
            `).join('');

            // Sección devoluciones (colapsable)
            const seccionDev = devoluciones.length > 0 ? `
                <tbody class="liq-dev-toggle-btn">
                    <tr class="liq-dev-header">
                        <td colspan="4">↩ Devoluciones · -${formatPeso(subtotalDev)} <span class="liq-dev-chevron">▲</span></td>
                    </tr>
                </tbody>
                <tbody class="liq-dev-body">
                    ${devoluciones.map(d => `
                        <tr class="liq-dev-row">
                            <td colspan="2">${d.productoNombre} × ${d.cantidad} ${d.unidadMedida || 'uds.'}</td>
                            <td class="col-precio">${d.precio ? formatPeso(d.precio) + '/u' : '—'}</td>
                            <td class="col-total liq-dev-valor">-${formatPeso(d.valorTotal)}</td>
                        </tr>
                    `).join('')}
                    <tr class="liq-dev-subtotal">
                        <td colspan="3">Subtotal devoluciones</td>
                        <td class="col-total">-${formatPeso(subtotalDev)}</td>
                    </tr>
                </tbody>
            ` : '';

            const card = document.createElement('div');
            card.className = 'liq-card';
            card.innerHTML = `
                <div class="liq-card__header">${capitalizarSede(sede)}</div>
                <table class="liq-card__table">
                    <thead>
                        <tr>
                            <th>N°</th>
                            <th>Fecha</th>
                            <th>Estado</th>
                            <th>Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsPedidos}
                    </tbody>
                    ${seccionDev}
                </table>
                <div class="liq-card__footer">
                    <span class="liq-card__subtotal-label">${pedidos.length} pedido${pedidos.length !== 1 ? 's' : ''}${devoluciones.length ? ` · ${devoluciones.length} devolución${devoluciones.length !== 1 ? 'es' : ''}` : ''}</span>
                    <span class="liq-card__subtotal-value">${formatPeso(totalSede)}</span>
                </div>
            `;
            grid.appendChild(card);
        });

        const totalBar = document.createElement('div');
        totalBar.className = 'liq-total-bar';
        totalBar.innerHTML = `
            <span>Total General — ${sedes.length} sede${sedes.length !== 1 ? 's' : ''}</span>
            <span>${formatPeso(totalGeneral)}</span>
        `;

        content.innerHTML = '';
        content.appendChild(grid);
        content.appendChild(totalBar);

        grid.addEventListener('click', e => {
            const btn = e.target.closest('.liq-dev-toggle-btn');
            if (!btn) return;
            const body = btn.nextElementSibling;
            if (!body?.classList.contains('liq-dev-body')) return;
            const collapsed = body.classList.toggle('collapsed');
            btn.querySelector('.liq-dev-chevron').textContent = collapsed ? '▼' : '▲';
        });

    } catch (err) {
        console.error('Error cargando liquidación:', err);
        content.innerHTML = '<p class="inf-empty" style="color:red">Error al cargar el informe.</p>';
    }
}

// ── Auth + init ────────────────────────────────────────────────────────────
verificarAccesoPlanta(({ sede }) => {
    CargarHeader(capitalizarSede(sede));
    cargarInforme();
});

document.getElementById('liq-prev').addEventListener('click', () => { offsetSemanas--; cargarInforme(); });
document.getElementById('liq-next').addEventListener('click', () => { offsetSemanas++; cargarInforme(); });
document.getElementById('liq-print').addEventListener('click', () => window.print());
