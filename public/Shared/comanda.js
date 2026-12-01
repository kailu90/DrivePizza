/**
 * Shared/comanda.js
 * Utilidades de impresión de comandas reutilizables.
 *
 * Exports:
 *   printViaIframe(html)                              — mecanismo de impresión
 *   buildComandaCC(p)                                 — comanda para pedidos_callcenter
 *   buildComandaPlanta(pedido, logoBase64, recargo)   — comanda para pedidos_planta
 */

// ── Helpers privados ───────────────────────────────────────────────────────

function _fmtFecha(ts) {
    if (!ts) return '—';
    return new Intl.DateTimeFormat('es-CO', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: true,
    }).format(new Date(ts));
}

function _fmtHora12(hora24) {
    if (!hora24) return '—';
    const [h, m] = hora24.split(':').map(Number);
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12  = h > 12 ? h - 12 : h === 0 ? 12 : h;
    return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

function _fmtPrecio(n) {
    return new Intl.NumberFormat('es-CO', { minimumFractionDigits: 0 }).format(n || 0);
}

// ── Mecanismo de impresión compartido ─────────────────────────────────────

export function printViaIframe(html) {
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:absolute;width:1px;height:1px;top:-9999px;left:-9999px;border:0;';
    document.body.appendChild(iframe);
    iframe.contentDocument.open();
    iframe.contentDocument.write(html);
    iframe.contentDocument.close();
    setTimeout(() => {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        iframe.contentWindow.onafterprint = () => document.body.removeChild(iframe);
    }, 400);
}

// ── Comanda para pedidos_callcenter ───────────────────────────────────────

export function buildComandaCC(p) {
    const esReserva           = p.tipo === 'reserva';
    const esReservaPizzeritos = p.tipo === 'reserva_pizzeritos';
    const logoUrl = `${window.location.origin}/Imagenes/logo.png`;

    const BASE_CSS = `
        html,body{margin:0;padding:0;}
        .wrap{width:280px;font-family:'Courier New',monospace;color:#000;background:#fff;padding:5px;margin:0 auto;font-weight:700;}
        p{margin:5px 0;font-size:11pt;font-weight:700;}
        .center{text-align:center;}
        .num-box{border:4px solid #000;display:flex;align-items:center;justify-content:center;gap:10px;padding:6px 10px;margin:10px 0;}
        .sep-d{border-top:2px dashed #000;margin:10px 0;}
        .sep-s{border-top:3px solid #000;margin:10px 0;}
        .footer{text-align:center;margin-top:20px;font-size:9pt;}
    `;

    if (esReserva) {
        return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${BASE_CSS}</style></head>
<body>
<div class="wrap">
  <div class="center"><img src="${logoUrl}" style="max-width:180px;height:auto;filter:invert(1);"></div>
  <p class="center">${(p.sede || '').toUpperCase()}</p>
  <div class="num-box" style="background:#f0e6ff;">
    <span style="font-size:13pt;font-weight:bold;">RESERVA N°</span>
    <span style="font-size:24pt;font-weight:900;">#${p.nPedido || '---'}</span>
  </div>
  <div class="sep-d"></div>
  <div style="text-align:center;padding:8px 0;">
    ${p.fechaReserva ? `<div style="font-size:13pt;font-weight:900;margin-bottom:6px;">FECHA: ${p.fechaReserva.split('-').reverse().join('/')}</div>` : ''}
    <div style="font-size:16pt;font-weight:900;margin-bottom:4px;">${_fmtHora12(p.horaReserva)}</div>
    <div style="font-size:20pt;font-weight:900;">${p.cantidadPersonas ?? '—'} PERSONAS</div>
  </div>
  ${p.obs ? `<div class="sep-d" style="padding-top:6px;"><p><strong>OBS:</strong> ${p.obs}</p></div>` : ''}
  <div class="sep-d"></div>
  <p><strong>CLIENTE:</strong> ${p.nombre}</p>
  <p><strong>TEL:</strong> ${p.telefono}</p>
  <p><strong>CANAL:</strong> ${p.canal || '---'}</p>
  <p><strong>ASESOR:</strong> ${p.asesor || '---'}</p>
  <p><strong>FECHA:</strong> ${_fmtFecha(p.fecha)}</p>
  <p class="footer">*** RESERVA DE MESA ***</p>
</div>
</body></html>`;
    }

    if (esReservaPizzeritos) {
        const fechaFmt = p.fechaReserva ? p.fechaReserva.split('-').reverse().join('/') : '—';
        return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${BASE_CSS}</style></head>
<body>
<div class="wrap">
  <div class="center"><img src="${logoUrl}" style="max-width:180px;height:auto;filter:invert(1);"></div>
  <p class="center">${(p.sede || '').toUpperCase()}</p>
  <div class="num-box" style="background:#fff3e0;">
    <span style="font-size:13pt;font-weight:bold;">PIZZERITOS N°</span>
    <span style="font-size:24pt;font-weight:900;">#${p.nPedido || '---'}</span>
  </div>
  <div class="sep-d"></div>
  <div style="text-align:center;padding:8px 0;">
    <div style="font-size:13pt;font-weight:900;margin-bottom:6px;">FECHA: ${fechaFmt}</div>
    <div style="font-size:16pt;font-weight:900;margin-bottom:4px;">${_fmtHora12(p.horaReserva)}</div>
    <div style="font-size:18pt;font-weight:900;">${p.cantidadPersonas ?? '—'} KIT(S)</div>
  </div>
  <div class="sep-s" style="text-align:right;padding-top:5px;">
    <span style="font-size:16pt;font-weight:bold;">TOTAL: $${_fmtPrecio(p.total)}</span>
  </div>
  ${p.obs ? `<div class="sep-d" style="padding-top:6px;"><p><strong>OBS:</strong> ${p.obs}</p></div>` : ''}
  <div class="sep-d"></div>
  <p><strong>CLIENTE:</strong> ${p.nombre}</p>
  <p><strong>TEL:</strong> ${p.telefono}</p>
  <p><strong>ASESOR:</strong> ${p.asesor || '---'}</p>
  <p><strong>FECHA:</strong> ${_fmtFecha(p.fecha)}</p>
  <p class="footer">*** TALLER PIZZERITOS ***</p>
</div>
</body></html>`;
    }

    // Pedido normal
    const esDomicilio  = p.domicilio?.tipo !== 'recoger';
    const valDom       = esDomicilio ? (p.domicilio?.valor || 0) : 0;
    const barrioHtml   = (esDomicilio && p.domicilio?.barrio)
        ? `<p><strong>BARRIO:</strong> ${p.domicilio.barrio}</p>`
        : '';

    const productosHtml = (p.productos || []).map(item => {
        const qty      = item.qty || 1;
        const subtotal = (item.precio || 0) * qty;
        const adicionesHtml = Array.isArray(item.adiciones) && item.adiciones.length
            ? item.adiciones.map(a => {
                const aqty        = a.qty || 1;
                const nombreBase  = a.nombre.replace(/\s*\([^)]*\)\s*$/, '').trim();
                const alcanceLabel = (a.alcance && a.alcance !== 'completa')
                    ? ` — Mitad ${a.saborObjetivo || (a.alcance === 'mitad1' ? '1' : '2')}`
                    : '';
                return `<div style="display:flex;justify-content:space-between;margin-bottom:3px;font-size:11pt;padding-left:12px;font-weight:700;">
                    <span>+ ${nombreBase + alcanceLabel}</span>
                    <span>${a.precio > 0 ? `$${_fmtPrecio(a.precio * aqty)}` : 'Incluido'}</span>
                </div>`;
            }).join('')
            : '';
        const obsHtml = item.obs
            ? `<div style="padding-left:10px;font-size:11pt;font-weight:700;">Obs: ${item.obs}</div>`
            : '';
        return `<div style="margin-bottom:6px;">
            <div style="display:flex;justify-content:space-between;font-size:11pt;">
                <span style="font-weight:bold;">${qty}x ${item.nombre}</span>
                ${subtotal > 0 ? `<span style="font-weight:bold;">$${_fmtPrecio(subtotal)}</span>` : ''}
            </div>
            ${obsHtml}${adicionesHtml}
        </div>`;
    }).join('');

    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${BASE_CSS}</style></head>
<body>
<div class="wrap">
  <div class="center"><img src="${logoUrl}" style="max-width:180px;height:auto;filter:invert(1);"></div>
  <p class="center">${(p.sede || '').toUpperCase()}</p>
  <div class="num-box">
    <span style="font-size:14pt;font-weight:bold;">PEDIDO N°</span>
    <span style="font-size:24pt;font-weight:900;">#${p.nPedido || '---'}</span>
  </div>
  <div class="sep-d"></div>
  <p class="center" style="font-size:12pt;margin-bottom:10px;">DETALLE DEL PEDIDO</p>
  <div>${productosHtml}</div>
  ${p.acompanamientos ? `<div class="sep-d" style="padding-top:6px;"><p><strong>ACOMPAÑAMIENTOS:</strong> ${p.acompanamientos}</p></div>` : ''}
  ${p.obs ? `<div class="sep-d" style="padding-top:6px;"><p><strong>OBS:</strong> ${p.obs}</p></div>` : ''}
  <div class="sep-s" style="text-align:right;padding-top:5px;">
    <span style="font-size:16pt;font-weight:bold;">TOTAL: $${_fmtPrecio(p.total)}</span>
    ${esDomicilio
        ? `<div style="font-size:11pt;margin-top:4px;">DOMICILIO: <strong>$${_fmtPrecio(valDom)}</strong></div>`
        : `<div style="font-size:11pt;margin-top:4px;">RECOGER: <strong>Recoge en tienda</strong></div>`}
  </div>
  <div class="sep-d"></div>
  <p><strong>FECHA:</strong> ${_fmtFecha(p.fecha)}</p>
  <p><strong>CLIENTE:</strong> ${p.nombre}</p>
  <p><strong>TEL:</strong> ${p.telefono}</p>
  ${esDomicilio
      ? `<p><strong>DIR:</strong> ${p.direccion || ''}</p>`
      : `<p><strong>ENTREGA:</strong> Recoge en tienda</p>`}
  ${barrioHtml}
  <p><strong>CANAL:</strong> ${p.canal || '---'}</p>
  <p><strong>ASESOR:</strong> ${p.asesor || '---'}</p>
  <p><strong>PAGO:</strong> ${p.pago || '---'}</p>
  <p class="footer">*** COMPROBANTE DE SEDE ***</p>
</div>
</body></html>`;
}

// ── Comanda para pedidos_planta ───────────────────────────────────────────

export function buildComandaPlanta(pedido, logoBase64, recargoServicio) {
    const fmtNum = n => new Intl.NumberFormat('es-CO', { minimumFractionDigits: 0 }).format(n || 0);

    const productosHTML = (pedido.products || []).map(p => {
        const pesoInfo = p.pesoReal > 0 ? `<span class="p-peso"> (${p.pesoReal} kg)</span>` : '';
        return `<div class="product-row">
          <span class="p-qty">${p.quantity}×</span>
          <span class="p-name">${p.name}${pesoInfo}</span>
          <span class="p-price">$${fmtNum(p.totalPrice)}</span>
        </div>`;
    }).join('');

    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8">
<style>
* { box-sizing: border-box; margin: 0; padding: 0; color: #000 !important; font-weight: 700; }
body { background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
@media print { body { margin: 0; } }

.receipt {
  width: 280px;
  background: #fff;
  color: #000;
  font-family: 'Courier New', Courier, monospace;
  font-size: 12px;
  padding: 10px 8px;
  margin: 0 auto;
}

.brand {
  text-align: center;
  padding-bottom: 7px;
  border-bottom: 2px solid #000;
  margin-bottom: 6px;
}
.brand img { max-width: 100px; height: auto; filter: grayscale(1) contrast(10) invert(1); }

.doc-type {
  font-size: 10px;
  letter-spacing: 3px;
  text-align: center;
  color: #000;
  margin-bottom: 2px;
}
.sede {
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 2px;
  text-align: center;
  margin-bottom: 8px;
}

.pedido-box {
  background: #fff;
  text-align: center;
  padding: 4px 0 6px;
  margin-bottom: 8px;
  border: 2px solid #000;
}
.pedido-box .lbl { font-size: 10px; letter-spacing: 2px; }
.pedido-box .num { font-size: 44px; font-weight: 700; line-height: 1; letter-spacing: -2px; }

.meta { font-size: 11px; margin-bottom: 8px; }
.meta-row {
  display: flex;
  justify-content: space-between;
  padding: 2px 0;
  border-bottom: 0.5px dotted #000;
}
.meta-row .k { color: #000; }
.meta-row .v { font-weight: 700; }
.meta-row--center { justify-content: center; gap: 8px; }

hr.dashed { border: none; border-top: 1.5px dashed #000; margin: 6px 0; }

.sec-title {
  text-align: center;
  font-size: 10px;
  letter-spacing: 3px;
  color: #000;
  margin-bottom: 4px;
}

.prod-header,
.product-row {
  display: grid;
  grid-template-columns: 28px 1fr 64px;
  gap: 3px;
  align-items: center;
}
.prod-header {
  font-size: 10px;
  letter-spacing: 1px;
  color: #000;
  border-bottom: 1px solid #000;
  padding-bottom: 3px;
  margin-bottom: 2px;
}
.prod-header .ph-desc  { text-align: center; }
.prod-header .ph-price { text-align: right; }

.product-row {
  padding: 3px 0;
  border-bottom: 0.5px dotted #000;
  font-size: 12px;
}
.product-row:last-child { border-bottom: none; }
.p-qty   { font-weight: 900; white-space: nowrap; }
.p-name  { line-height: 1.3; word-break: break-word; padding-right: 8px; }
.p-peso  { font-size: 10px; font-style: italic; }
.p-price { text-align: right; white-space: nowrap; }

.totals { border-top: 1.5px solid #000; padding-top: 5px; margin-top: 4px; }
.total-row {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: #000;
  padding: 1px 0;
}
.total-final {
  display: flex;
  justify-content: space-between;
  font-size: 17px;
  font-weight: 700;
  border-top: 2px solid #000;
  margin-top: 5px;
  padding-top: 5px;
}

.obs-box {
  border: 2px solid #000;
  border-radius: 3px;
  padding: 8px;
  margin: 8px 0;
  text-align: center;
}
.obs-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 2px;
  color: #000;
  margin-bottom: 5px;
}
.obs-text { font-size: 14px; font-weight: 700; color: #000; line-height: 1.4; }

.footer {
  text-align: center;
  font-size: 10px;
  letter-spacing: 2px;
  color: #000;
  margin-top: 10px;
}
</style>
</head><body>
<div class="receipt">

  <div class="brand">
    <img src="${logoBase64}" />
  </div>

  <p class="doc-type">ORDEN DE PRODUCCIÓN</p>
  <p class="sede">${(pedido.user || '').toUpperCase()}</p>

  <div class="pedido-box">
    <div class="lbl">PEDIDO N°</div>
    <div class="num">#${pedido.idPedido}</div>
  </div>

  <div class="meta">
    <div class="meta-row meta-row--center">
      <span class="k">FECHA ENTREGA</span>
      <span class="v">${pedido.deliveryDate}</span>
    </div>
  </div>

  <hr class="dashed">
  <p class="sec-title">PRODUCTOS</p>

  <div class="prod-header">
    <span>CANT</span>
    <span class="ph-desc">DESCRIPCIÓN</span>
    <span class="ph-price">TOTAL</span>
  </div>

  ${productosHTML}

  ${pedido.orderNotes ? `
  <div class="obs-box">
    <div class="obs-label">— OBSERVACIÓN —</div>
    <div class="obs-text">${pedido.orderNotes}</div>
  </div>` : ''}

  <div class="totals">
    <div class="total-row">
      <span>Valor Neto</span><span>$${fmtNum(pedido.netCost)}</span>
    </div>
    <div class="total-row">
      <span>Recargo (${recargoServicio * 100}%)</span><span>$${fmtNum(pedido.recargo)}</span>
    </div>
    <div class="total-final">
      <span>TOTAL</span><span>$${fmtNum(pedido.total)}</span>
    </div>
  </div>

  <p class="footer">&#42;&#42;&#42; COPIA PLANTA &#42;&#42;&#42;</p>

</div>
</body></html>`;
}
