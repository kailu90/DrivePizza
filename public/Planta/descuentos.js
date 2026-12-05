import { supabase } from '../Api/supabaseConfig.js';
import { verificarAccesoPlanta } from '../Auth/plantaAuth.js';
import { CargarHeader, CargarSidebar, CargarFooter, capitalizarSede } from '../DrivePizza/Shared/components.js';
import { cargarCatalogoDescuentos, formatoDescuento, ROLES_DESCUENTOS } from './descuentosService.js?v=estado';
import { abrirDialogoEdicion, conectarEdicionTabla } from './modalEdicion.js';
import { crearToggleActivo } from './toggleActivo.js';

const estado = document.getElementById('descuentos-estado');
const contenido = document.getElementById('dashboard__main');
const listado = document.getElementById('descuentos-listado');
const filas = document.getElementById('descuentos-filas');
const columnaActivo = document.getElementById('descuentos-col-activo');
const acciones = document.getElementById('descuentos-acciones');
const crear = document.getElementById('descuentos-crear');
const modal = document.getElementById('descuentos-modal');
const tituloModal = document.getElementById('descuentos-modal-titulo');
const form = document.getElementById('descuentos-form');
const cancelar = document.getElementById('descuentos-cancelar');
const guardar = document.getElementById('descuentos-guardar');
const mensaje = document.getElementById('descuentos-modal-error');
let puedeEditar = false;
let descuentoEnEdicion = null;
let descuentos = [];

function requiereMigracion(error) {
    return ['42703', '42P01', 'PGRST204', 'PGRST205'].includes(error.code) ||
        (error.code === '23502' && error.message?.includes('"producto_id"'));
}

verificarAccesoPlanta(({ sede, rol }) => {
    CargarHeader(capitalizarSede(sede));
    CargarSidebar();
    CargarFooter();
    puedeEditar = ROLES_DESCUENTOS.includes(rol);
    if (puedeEditar) {
        document.getElementById('descuentos-titulo').textContent = 'Descuentos';
        crear.addEventListener('click', () => abrirModal());
        form.addEventListener('submit', guardarDescuento);
        conectarEdicionTabla(filas, buscarDescuento, abrirModal);
        filas.addEventListener('change', cambiarEstadoDescuento);
        columnaActivo.hidden = false;
        acciones.hidden = false;
        crear.hidden = false;
    }
    contenido.hidden = false;
    return cargarDescuentos();
});

async function cargarDescuentos() {
    estado.hidden = false;
    estado.textContent = 'Cargando descuentos…';

    try {
        descuentos = await cargarCatalogoDescuentos({ incluirInactivos: puedeEditar });
        filas.replaceChildren();
        for (const { id, nombre, porcentaje, descripcion, activo } of descuentos) {
            const fila = filas.insertRow();
            fila.classList.toggle('ap-row--inactive', !activo);
            const nombreCelda = fila.insertCell();
            nombreCelda.className = 'ap-cell ap-cell--name';
            nombreCelda.textContent = nombre;
            const detalle = fila.insertCell();
            detalle.className = 'ap-cell';
            detalle.textContent = descripcion || '—';
            if (descripcion) detalle.title = descripcion;
            const valor = fila.insertCell();
            valor.className = 'ap-cell ap-col-center';
            valor.textContent = formatoDescuento.format(Number(porcentaje) / 100);
            if (puedeEditar) {
                const celdaActivo = fila.insertCell();
                celdaActivo.className = 'ap-cell ap-col-center';
                celdaActivo.append(crearToggleActivo({ id, activo, etiqueta: `Descuento activo: ${nombre}` }));
                const celdaAccion = fila.insertCell();
                celdaAccion.className = 'ap-cell ap-col-center';
                const editar = document.createElement('button');
                editar.type = 'button';
                editar.className = 'ap-btn ap-btn--edit';
                editar.dataset.id = String(id);
                editar.textContent = 'Editar';
                editar.setAttribute('aria-label', `Editar descuento ${nombre}`);
                editar.setAttribute('aria-haspopup', 'dialog');
                celdaAccion.append(editar);
            }
        }
        listado.hidden = descuentos.length === 0;
        estado.textContent = descuentos.length
            ? `${descuentos.length} descuento${descuentos.length === 1 ? '' : 's'}`
            : (puedeEditar ? 'No hay descuentos registrados.' : 'No hay descuentos activos.');
    } catch (error) {
        console.error('Error cargando descuentos de Planta:', error);
        estado.textContent = requiereMigracion(error)
            ? 'El listado requiere la migración del catálogo de descuentos.'
            : 'No se pudieron cargar los descuentos.';
    }
}

function buscarDescuento(id) {
    return descuentos.find(descuento => String(descuento.id) === id);
}

async function cambiarEstadoDescuento(evento) {
    const checkbox = evento.target;
    if (!puedeEditar || !checkbox.classList.contains('ap-toggle__input') || checkbox.disabled) return;
    const descuento = buscarDescuento(checkbox.dataset.id);
    if (!descuento) return;

    const activo = checkbox.checked;
    checkbox.disabled = true;
    try {
        const { data, error } = await supabase.from('descuentos_planta')
            .update({ activo }).eq('id', descuento.id).select('id').maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('No se pudo actualizar el estado del descuento.');

        const registro = buscarDescuento(checkbox.dataset.id);
        if (registro) registro.activo = activo;
        const control = filas.querySelector(`.ap-toggle__input[data-id="${descuento.id}"]`);
        if (control) {
            control.checked = activo;
            control.closest('tr').classList.toggle('ap-row--inactive', !activo);
        }
        estado.textContent = activo ? 'Descuento activado.' : 'Descuento desactivado.';
    } catch (error) {
        checkbox.checked = descuento.activo;
        console.error('Error actualizando el estado del descuento:', error);
        estado.textContent = error.code === '42501'
            ? 'Supabase rechazó el cambio. Verifica tu rol y la migración de activación de descuentos.'
            : 'No se pudo cambiar el estado del descuento.';
    } finally {
        checkbox.disabled = false;
    }
}

function abrirModal(descuento = null) {
    form.reset();
    descuentoEnEdicion = descuento?.id ?? null;
    if (descuento) {
        form.elements.namedItem('nombre').value = descuento.nombre;
        form.elements.namedItem('porcentaje').value = descuento.porcentaje;
        form.elements.namedItem('descripcion').value = descuento.descripcion ?? '';
    }
    abrirDialogoEdicion(modal, tituloModal, descuento ? 'Editar descuento' : 'Crear descuento', mensaje);
}

function cerrarModal() {
    if (!cancelar.disabled) modal.close();
}

cancelar.addEventListener('click', cerrarModal);
modal.addEventListener('click', event => {
    if (event.target === modal) cerrarModal();
});
modal.addEventListener('cancel', event => {
    if (cancelar.disabled) event.preventDefault();
});

async function guardarDescuento(event) {
    event.preventDefault();
    if (!puedeEditar || guardar.disabled) return;

    const datos = new FormData(form);
    const nombre = datos.get('nombre').trim();
    if (!nombre) {
        mensaje.textContent = 'Escribe el nombre del descuento.';
        return;
    }

    guardar.disabled = true;
    cancelar.disabled = true;
    mensaje.textContent = '';
    try {
        const valores = {
            nombre,
            porcentaje: Number(datos.get('porcentaje')),
            descripcion: datos.get('descripcion').trim() || null,
        };
        const tabla = supabase.from('descuentos_planta');
        if (descuentoEnEdicion === null) {
            const { error } = await tabla.insert(valores);
            if (error) throw error;
        } else {
            const { data, error } = await tabla.update(valores).eq('id', descuentoEnEdicion)
                .select('id').maybeSingle();
            if (error) throw error;
            if (!data) {
                mensaje.textContent = 'El descuento ya no está disponible para editar.';
                return;
            }
        }
        await cargarDescuentos();
        modal.close();
    } catch (error) {
        console.error('Error guardando descuento de Planta:', error);
        if (requiereMigracion(error)) {
            mensaje.textContent = 'El catálogo de descuentos necesita la migración de Supabase.';
        } else if (error.code === '42501') {
            mensaje.textContent = descuentoEnEdicion === null
                ? 'Supabase rechazó el permiso de creación. Verifica que tu perfil esté activo y tenga rol admin o planta-admin.'
                : 'Supabase rechazó la edición. Verifica tu rol y que se haya aplicado la migración de edición de descuentos.';
        } else if (error.code === '23514' || error.code === '22003') {
            mensaje.textContent = 'Revisa el nombre, la longitud de la observación y que el porcentaje esté entre 0,01 y 100.';
        } else {
            mensaje.textContent = error.code
                ? `No se pudo guardar el descuento. Código: ${error.code}.`
                : 'No se pudo guardar el descuento. Revisa tu conexión e inténtalo de nuevo.';
        }
    } finally {
        guardar.disabled = false;
        cancelar.disabled = false;
    }
}
