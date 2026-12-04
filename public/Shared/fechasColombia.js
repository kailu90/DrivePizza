export const ZONA_HORARIA_COLOMBIA = 'America/Bogota';
const HORA_MEDIANOCHE_UTC = 5;
const calendario = new Intl.DateTimeFormat('sv-SE', {
    timeZone: ZONA_HORARIA_COLOMBIA, year: 'numeric', month: '2-digit', day: '2-digit',
});

export function fechaISOColombia(instante = new Date()) {
    if (typeof instante === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(instante)) return instante;
    return calendario.format(new Date(instante));
}

export function sumarDiasISO(fecha, dias) {
    const [anio, mes, dia] = fecha.split('-').map(Number);
    return new Date(Date.UTC(anio, mes - 1, dia + dias)).toISOString().slice(0, 10);
}

export function inicioSemanaColombia(fecha = fechaISOColombia()) {
    const dia = new Date(fecha).getUTCDay();
    return sumarDiasISO(fecha, -((dia + 6) % 7));
}

export function colFechaToUTC(fecha, tipo = 'inicio') {
    const [anio, mes, dia] = fecha.split('-').map(Number);
    const fin = tipo === 'fin';
    return new Date(Date.UTC(anio, mes - 1, dia + Number(fin), HORA_MEDIANOCHE_UTC) - Number(fin)).toISOString();
}

export function formatearFechaColombia(fecha, opciones) {
    if (!fecha) return '—';
    const fechaISO = typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha);
    const instante = fechaISO ? colFechaToUTC(fecha) : fecha;
    const valor = instante.toDate ? instante.toDate() : new Date(instante);
    return valor.toLocaleString('es-CO', { ...opciones, timeZone: ZONA_HORARIA_COLOMBIA });
}
