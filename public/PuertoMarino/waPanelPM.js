/**
 * waPanelPM.js — Puerto Marino
 * Stub placeholder. Reemplazar con integración WA real cuando
 * estén configuradas las líneas de Puerto Marino en el backend.
 */

export function initWaPanel(containerId, opts = {}) {
    const container = document.getElementById(containerId)
    if (!container) return

    container.innerHTML = `
        <div style="
            display:flex; flex-direction:column; align-items:center;
            justify-content:center; height:100%; padding:32px 24px;
            text-align:center; color:#94a3b8; font-family:sans-serif;
            gap:16px;
        ">
            <svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 24 24"
                 fill="#cbd5e1" style="flex-shrink:0;">
                <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z"/>
                <path d="M12 0C5.373 0 0 5.373 0 12c0 2.124.558 4.118 1.531 5.845L.057 23.448a.75.75 0 0 0 .92.921l5.684-1.481A11.945 11.945 0 0 0 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0zm0 22c-1.907 0-3.686-.524-5.208-1.433l-.374-.222-3.876 1.009 1.028-3.758-.244-.389A9.956 9.956 0 0 1 2 12C2 6.477 6.477 2 12 2s10 4.477 10 10-4.477 10-10 10z"/>
            </svg>
            <div>
                <p style="margin:0 0 6px;font-size:15px;font-weight:600;color:#64748b;">WhatsApp</p>
                <p style="margin:0;font-size:13px;line-height:1.5;">
                    Integración pendiente.<br>
                    Configura las líneas de Puerto Marino<br>en el backend para activar.
                </p>
            </div>
        </div>
    `
}

export function resetWaView() {}

export function destroyWaPanel() {}
