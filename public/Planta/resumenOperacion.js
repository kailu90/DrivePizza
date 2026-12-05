import { colFechaToUTC, fechaISOColombia, sumarDiasISO } from '../Shared/fechasColombia.js';

async function leerPaginas(consulta) {
    const filas = [];
    const pagina = 500;
    for (let offset = 0; ; offset += pagina) {
        const { data, error } = await consulta().order('id').range(offset, offset + pagina - 1);
        if (error) throw error;
        filas.push(...data);
        if (data.length < pagina) return filas;
    }
}

export async function cargarOperacionMensual(supabase, mes, catalogo = []) {
    const inicio = `${mes}-01`;
    const [anio, numeroMes] = mes.split('-').map(Number);
    const fin = new Date(Date.UTC(anio, numeroMes, 1)).toISOString().slice(0, 10);
    const [pedidos, ordenes] = await Promise.all([
        leerPaginas(() => supabase.from('pedidos_planta')
            .select('delivery_date, user_sede, products, eliminado')
            .in('status', ['entregado', 'pagado'])
            .gte('delivery_date', inicio)
            .lt('delivery_date', sumarDiasISO(fin, 1))),
        leerPaginas(() => supabase.from('ordenes_produccion')
            .select('materiales, producto_salida, notas')
            .eq('estado', 'finalizado')
            .gte('fecha_finalizacion', colFechaToUTC(inicio))
            .lt('fecha_finalizacion', colFechaToUTC(fin))),
    ]);
    const entregas = pedidos.filter(pedido => {
        const sede = pedido.user_sede?.trim().toLowerCase();
        if (pedido.eliminado || !sede || ['planta', 'planta producción'].includes(sede)) return false;
        const fecha = fechaISOColombia(pedido.delivery_date);
        return fecha >= inicio && fecha < fin;
    });
    return resumirOperacion(entregas, ordenes, catalogo);
}

function cantidadRegistrada(valor) {
    return typeof valor === 'number' || (typeof valor === 'string' && valor.trim()) ? Number(valor) : NaN;
}

export function resumirOperacion(pedidos, ordenes, catalogo = []) {
    const despachos = new Map();
    const valorPorProducto = new Map();
    for (const pedido of pedidos) {
        for (const producto of pedido.products ?? []) {
            const nombre = producto.name?.trim() || 'Producto sin nombre';
            const cantidad = Number(producto.quantity);
            if (!Number.isFinite(cantidad) || cantidad <= 0) continue;
            const unidad = producto.measurementUnit?.trim().toLowerCase() || 'sin unidad registrada';
            despachos.set(unidad, (despachos.get(unidad) ?? 0) + cantidad);
            const clave = String(producto.idProduct || nombre.toLowerCase());

            const venta = valorPorProducto.get(clave) ?? { nombre, valor: null };
            const valorLinea = cantidadRegistrada(producto.totalPrice);
            if (Number.isFinite(valorLinea) && valorLinea >= 0) {
                venta.valor = (venta.valor ?? 0) + valorLinea;
            }
            valorPorProducto.set(clave, venta);
        }
    }

    const productosPorId = new Map(catalogo.map(p => [String(p.id), p]));
    const productosPorIdAnterior = new Map(catalogo.filter(p => p.firestore_id)
        .map(p => [String(p.firestore_id), p]));
    const productosPorNombre = new Map();
    for (const producto of catalogo) {
        const nombre = producto.name?.trim().toLowerCase();
        if (nombre) productosPorNombre.set(nombre, productosPorNombre.has(nombre) ? null : producto);
    }
    const produccionesPorProducto = new Map();
    let entradaKg = 0;
    let salidaKg = 0;
    let lotes = 0;
    for (const orden of ordenes) {
        const salida = orden.producto_salida;
        const salidas = Array.isArray(salida) ? salida : [salida];
        const productosDeLaOrden = new Set();
        for (const producto of salidas) {
            const id = producto?.productoId;
            const nombre = typeof producto?.productoNombre === 'string' ? producto.productoNombre.trim() : '';
            if (!id && !nombre) continue;

            const productoInventario = id
                ? productosPorId.get(String(id)) ?? productosPorIdAnterior.get(String(id))
                : productosPorNombre.get(nombre.toLowerCase());
            const idProducto = productoInventario?.id ?? id;
            const clave = idProducto ? `id:${idProducto}` : `nombre:${nombre.toLowerCase()}`;
            const precio = Number(productoInventario?.price);
            const resumen = produccionesPorProducto.get(clave) ?? {
                nombre: productoInventario?.name || nombre || `Producto #${id}`,
                producciones: 0,
                unidades: null,
                precioInventario: Number.isFinite(precio) && precio > 0 ? precio : null,
            };
            if (!productosDeLaOrden.has(clave)) {
                resumen.producciones++;
                productosDeLaOrden.add(clave);
            }
            const cantidad = cantidadRegistrada(producto.cantidad);
            if (Number.isFinite(cantidad) && cantidad > 0) {
                resumen.unidades = (resumen.unidades ?? 0) + cantidad;
            }
            produccionesPorProducto.set(clave, resumen);
        }

        const salidasPollo = salidas.filter(producto => String(producto?.productoId) === '46');
        if (salidasPollo.length !== 1) continue;

        const entradas = Array.isArray(orden.materiales)
            ? orden.materiales.filter(ingrediente => String(ingrediente?.productoId) === '1571')
            : [];
        const cantidades = entradas.map(ingrediente => cantidadRegistrada(ingrediente.cantidad));
        if (!cantidades.length || cantidades.some(cantidad => !Number.isFinite(cantidad) || cantidad <= 0)) continue;
        const entrada = cantidades.reduce((total, cantidad) => total + cantidad, 0);

        const bolsas = cantidadRegistrada(salidasPollo[0].cantidad);
        const notas = typeof orden.notas === 'string' ? orden.notas : '';
        const sobrantes = notas.match(/gramos sobrantes[^\r\n]*/gi) ?? [];
        const registroGramos = sobrantes[0]?.match(/^gramos sobrantes\s*:\s*(\d+(?:[.,]\d+)?)\s*g\s*$/i);
        if (sobrantes.length && (sobrantes.length !== 1 || !registroGramos)) continue;

        const gramos = registroGramos ? Number(registroGramos[1].replace(',', '.')) : 0;
        const peso = bolsas * 2.5 + gramos / 1000;
        if (!Number.isFinite(entrada) || !Number.isSafeInteger(bolsas) || bolsas <= 0 ||
            gramos >= 2500 || peso - entrada > 1e-9) continue;

        entradaKg += entrada;
        salidaKg += Math.min(peso, entrada);
        lotes++;
    }
    const mermaKg = entradaKg - salidaKg;
    const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
    const valores = [...valorPorProducto.values()];
    const valorTotal = valores.reduce((total, producto) => total + (producto.valor ?? 0), 0);
    const rankingValor = valores.sort((a, b) => (b.valor ?? -1) - (a.valor ?? -1) || porNombre(a, b));
    const producciones = [...produccionesPorProducto.values()]
        .map(p => ({
            ...p,
            valorInventario: p.precioInventario === null || p.unidades === null ? null : p.unidades * p.precioInventario,
        }))
        .sort((a, b) => b.producciones - a.producciones ||
            (b.unidades ?? 0) - (a.unidades ?? 0) || porNombre(a, b));
    const totalValorInventario = producciones.reduce((total, p) =>
        p.valorInventario === null ? total : (total ?? 0) + p.valorInventario, null);
    return {
        rankingValor, valorTotal, producciones, totalValorInventario,
        pedidos: pedidos.length, despachos, ordenes: ordenes.length, lotes,
        entradaKg, salidaKg, mermaKg, mermaPct: entradaKg > 0 ? mermaKg / entradaKg : null,
    };
}
