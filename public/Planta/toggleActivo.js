export function crearToggleActivo({ id, activo, etiqueta }) {
    const contenedor = document.createElement('label');
    contenedor.className = 'ap-toggle';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'ap-toggle__input';
    checkbox.dataset.id = String(id);
    checkbox.checked = Boolean(activo);
    checkbox.setAttribute('role', 'switch');
    checkbox.setAttribute('aria-label', etiqueta);
    const indicador = document.createElement('span');
    indicador.className = 'ap-toggle__slider';
    contenedor.append(checkbox, indicador);
    return contenedor;
}
