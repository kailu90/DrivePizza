// cardExpand.js — expansión animada de cards al centro del viewport
// Uso: initCardExpand(selector, renderFn?)
//   selector  → CSS selector de las cards expandibles
//   renderFn  → (modalEl, originalCard) => void  — callback para re-renderizar charts

const EXPAND_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;

export function initCardExpand(selector, renderFn = null) {
    document.querySelectorAll(selector).forEach(card => {
        if (card.querySelector('.ce-expand-btn')) return; // ya inicializado
        const btn = document.createElement('button');
        btn.className = 'ce-expand-btn';
        btn.innerHTML = EXPAND_ICON;
        btn.title = 'Expandir';
        btn.addEventListener('click', e => {
            e.stopPropagation();
            _open(card, renderFn);
        });
        card.appendChild(btn);
    });
}

function _open(card, renderFn) {
    const backdrop = document.createElement('div');
    backdrop.className = 'ce-backdrop';

    const modal = document.createElement('div');
    modal.className = 'ce-modal';

    // Clonar contenido (sin el botón de expandir)
    modal.innerHTML = card.innerHTML;
    modal.querySelectorAll('.ce-expand-btn').forEach(b => b.remove());

    // Botón cerrar
    const closeBtn = document.createElement('button');
    closeBtn.className = 'ce-close-btn';
    closeBtn.innerHTML = '✕';
    closeBtn.title = 'Cerrar';
    modal.prepend(closeBtn);

    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);

    // Callback para charts (canvas no se clona)
    if (renderFn) requestAnimationFrame(() => renderFn(modal, card));

    function close() {
        backdrop.classList.add('ce-closing');
        modal.classList.add('ce-closing');
        backdrop.addEventListener('animationend', () => backdrop.remove(), { once: true });
    }

    closeBtn.addEventListener('click', close);
    backdrop.addEventListener('click', e => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', function onEsc(e) {
        if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onEsc); }
    });
}
