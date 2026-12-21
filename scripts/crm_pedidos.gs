/**
 * CRM de Pedidos - Impormotos La Catira
 * Pegar en Google Sheets -> Extensiones -> Apps Script
 * Publicar como: Implementar -> Nueva implementación -> Aplicación web
 * Ejecutar como: Yo | Quién tiene acceso: Cualquier usuario
 */
const SHEET_NAME = 'Pedidos';

function doGet() {
  return ContentService
    .createTextOutput('CRM Pedidos Impormotos La Catira activo. Usa POST para registrar pedidos.')
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(SHEET_NAME);

    if (!sheet) {
      sheet = ss.insertSheet(SHEET_NAME);
      sheet.appendRow([
        'Fecha / Hora',
        'Nombre',
        'Apellido',
        'Cédula / RIF',
        'Teléfono',
        'Estado',
        'Ciudad',
        'Modalidad de Entrega',
        'Observaciones',
        'Tarifa Aplicada',
        'Cantidad Total',
        'Total USD',
        'Detalle de Productos'
      ]);
    }

    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const data = JSON.parse(raw);

    const detalle = Array.isArray(data.productos)
      ? data.productos
          .map(p => `${p.codigo} | ${p.nombre} x${p.cantidad} ($${p.precio_unitario} c/u)`)
          .join('\n')
      : '';

    sheet.appendRow([
      data.fecha_hora || new Date().toISOString(),
      data.nombre || '',
      data.apellido || '',
      data.cedula_rif || '',
      data.telefono || '',
      data.estado || '',
      data.ciudad || '',
      data.modalidad_entrega || '',
      data.observaciones || '',
      data.tarifa_aplicada || '',
      data.cantidad_total || 0,
      data.total_usd || 0,
      detalle
    ]);

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}