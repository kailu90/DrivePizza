export function conectarEdicionTabla(cuerpo, buscarRegistro, abrirModal) {
    cuerpo.addEventListener('click', evento => {
        const boton = evento.target.closest('.ap-btn--edit[data-id]');
        if (!boton || !cuerpo.contains(boton)) return;
        const registro = buscarRegistro(boton.dataset.id);
        if (registro) abrirModal(registro);
    });
}

export function abrirDialogoEdicion(modal, titulo, texto, mensaje) {
    titulo.textContent = texto;
    mensaje.textContent = '';
    modal.showModal();
}
