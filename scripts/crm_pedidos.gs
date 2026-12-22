/**
 * CRM de Pedidos y Autoalimentación - Impormotos La Catira
 * - Pestaña "Pedidos": 1 fila por pedido (con formato tabla y seguimiento a 7 días).
 * - Pestaña "Detalle_Pedidos": 1 fila por producto del pedido.
 * - Pestaña "Catalogo_Rotulados": catálogo autoalimentado vía cargar-rotulado.html + token.
 * - Acciones POST admin: agregar_rotulado, editar_rotulado, eliminar_rotulado.
 * - Seguimiento: activar trigger diario en enviarSeguimientos7Dias().
 */
const SHEET_PEDIDOS = 'Pedidos';
const SHEET_DETALLE = 'Detalle_Pedidos';
const SHEET_CATALOGO = 'Catalogo_Rotulados';
const FOLLOWUP_DAYS = 7;
const ADMIN_EMAIL = Session.getActiveUser().getEmail(); // O pon tu correo fijo entre comillas

function parsePrice_(value, fallback) {
  if (typeof value === 'number') {
    return isFinite(value) ? value : fallback;
  }
  const cleaned = String(value == null ? '' : value)
    .trim()
    .replace(',', '.')
    .replace(/[^0-9.-]/g, '');
  const num = Number(cleaned);
  return isFinite(num) && cleaned !== '' ? num : fallback;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function findCatalogRowByCode_(sheet, codigoBuscado) {
  const target = String(codigoBuscado || '').trim();
  if (!target || sheet.getLastRow() < 2) return -1;
  const codes = sheet.getRange(2, 2, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < codes.length; i++) {
    if (String(codes[i][0] || '').trim() === target) {
      return i + 2;
    }
  }
  return -1;
}

function doGet(e) {
  const action = String((e && e.parameter && e.parameter.action) || '').trim();

  if (action === 'catalogo' || action === 'catalogo_admin') {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_CATALOGO);
    if (!sheet || sheet.getLastRow() < 2) {
      return jsonResponse_({ ok: true, productos: [], items: [] });
    }

    const includeInactive = action === 'catalogo_admin';
    const lastCol = Math.min(Math.max(sheet.getLastColumn(), 9), 9);
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();

    const productos = rows
      .map((r, idx) => ({ r, rowIndex: idx + 2 }))
      .filter(({ r }) => {
        const activo = String(r[0] || 'SI').trim().toUpperCase();
        const hasIdentity = Boolean(r[1] || r[2]);
        if (!hasIdentity) return false;
        return includeInactive ? true : activo !== 'NO';
      })
      .map(({ r, rowIndex }) => {
        const activo = String(r[0] || 'SI').trim().toUpperCase() === 'NO' ? 'NO' : 'SI';
        const codigo = String(r[1] || '').trim();
        const nombre = String(r[2] || '').trim();
        const marca = String(r[3] || 'OTROS').trim().toUpperCase();
        const tipo = String(r[4] || 'Estándar').trim();
        const precioDetal = parsePrice_(r[5], 12);
        const precioMayor = parsePrice_(r[6], precioDetal >= 15 ? 10.5 : 9.5);
        const imagen = String(r[7] || '').trim();
        const nota = String(r[8] || '').trim();

        return {
          id: codigo || nombre,
          fila: rowIndex,
          activo,
          codigo,
          nombre,
          nombreCompleto: `ROTULADO ${nombre}`.trim(),
          marca,
          tipo,
          precioDetal,
          precioMayor,
          precio_detal: precioDetal,
          precio_mayor: precioMayor,
          imagen,
          imagen_url: imagen,
          imagenesExtra: [],
          etiquetas: [tipo],
          nota
        };
      });

    return jsonResponse_({ ok: true, productos, items: productos });
  }

  return ContentService
    .createTextOutput('CRM Pedidos Impormotos La Catira activo. Usa POST para registrar pedidos.')
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const data = JSON.parse(raw);
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    const isCatalogAction =
      data.action === 'agregar_rotulado' ||
      data.action === 'editar_rotulado' ||
      data.action === 'eliminar_rotulado';

    if (isCatalogAction) {
      const expectedToken = PropertiesService.getScriptProperties().getProperty('CATALOG_ADMIN_TOKEN') || '';
      if (!expectedToken || data.token !== expectedToken) {
        return jsonResponse_({ ok: false, error: 'Token no autorizado.' });
      }

      const sheetCatalogo = ensureCatalogoSheet_(ss);

      if (data.action === 'agregar_rotulado') {
        let imagenUrl = String(data.imagen_url || '').trim();
        if (data.imagen_base64) {
          imagenUrl = saveCatalogImageToDrive_(
            data.imagen_base64,
            data.imagen_mime || 'image/jpeg',
            data.imagen_nombre || `${data.codigo || 'rotulado'}.jpg`
          );
        }

        const precioDetal = parsePrice_(data.precio_detal, 0);
        const precioMayor = parsePrice_(data.precio_mayor, 0);

        sheetCatalogo.appendRow([
          String(data.activo || 'SI').trim().toUpperCase() === 'NO' ? 'NO' : 'SI',
          String(data.codigo || '').trim(),
          String(data.nombre || '').trim(),
          String(data.marca || 'OTROS').trim().toUpperCase(),
          String(data.tipo || 'Estándar').trim(),
          precioDetal,
          precioMayor,
          imagenUrl,
          String(data.nota || '').trim()
        ]);

        return jsonResponse_({ ok: true, imagen_url: imagenUrl });
      }

      if (data.action === 'editar_rotulado') {
        const codigoOriginal = String(data.codigo_original || data.codigo || '').trim();
        let rowIndex = Number(data.fila || 0);
        if (!(rowIndex >= 2 && rowIndex <= sheetCatalogo.getLastRow())) {
          rowIndex = findCatalogRowByCode_(sheetCatalogo, codigoOriginal);
        }

        let imagenUrl = String(data.imagen_url || '').trim();
        if (data.imagen_base64) {
          imagenUrl = saveCatalogImageToDrive_(
            data.imagen_base64,
            data.imagen_mime || 'image/jpeg',
            data.imagen_nombre || `${data.codigo || codigoOriginal || 'rotulado'}.jpg`
          );
        }

        const activo = String(data.activo || 'SI').trim().toUpperCase() === 'NO' ? 'NO' : 'SI';
        const codigo = String(data.codigo || codigoOriginal).trim();
        const nombre = String(data.nombre || '').trim();
        const marca = String(data.marca || 'OTROS').trim().toUpperCase();
        const tipo = String(data.tipo || 'Estándar').trim();
        const precioDetal = parsePrice_(data.precio_detal, 0);
        const precioMayor = parsePrice_(data.precio_mayor, 0);
        const nota = String(data.nota || '').trim();

        if (rowIndex >= 2) {
          const currentRow = sheetCatalogo.getRange(rowIndex, 1, 1, 9).getValues()[0];
          if (!imagenUrl && data.imagen_url === undefined) {
            imagenUrl = String(currentRow[7] || '').trim();
          }
          sheetCatalogo.getRange(rowIndex, 1, 1, 9).setValues([[
            activo,
            codigo,
            nombre,
            marca || 'OTROS',
            tipo || 'Estándar',
            precioDetal,
            precioMayor,
            imagenUrl,
            nota
          ]]);
          return jsonResponse_({ ok: true, fila: rowIndex, modo: 'actualizado', imagen_url: imagenUrl });
        }

        // Si venía del catálogo base (data/catalogo.json), se materializa en Catalogo_Rotulados
        sheetCatalogo.appendRow([
          activo,
          codigo,
          nombre,
          marca || 'OTROS',
          tipo || 'Estándar',
          precioDetal,
          precioMayor,
          imagenUrl,
          nota
        ]);
        return jsonResponse_({
          ok: true,
          fila: sheetCatalogo.getLastRow(),
          modo: 'materializado',
          imagen_url: imagenUrl
        });
      }

        const currentRow = sheetCatalogo.getRange(rowIndex, 1, 1, 9).getValues()[0];
        let imagenUrl = data.imagen_url !== undefined
          ? String(data.imagen_url || '').trim()
          : String(currentRow[7] || '').trim();

        if (data.imagen_base64) {
          imagenUrl = saveCatalogImageToDrive_(
            data.imagen_base64,
            data.imagen_mime || 'image/jpeg',
            data.imagen_nombre || `${data.codigo || codigoOriginal || 'rotulado'}.jpg`
          );
        }

        const activo = data.activo !== undefined
          ? (String(data.activo).trim().toUpperCase() === 'NO' ? 'NO' : 'SI')
          : (String(currentRow[0] || 'SI').trim().toUpperCase() === 'NO' ? 'NO' : 'SI');
        const codigo = String(data.codigo !== undefined ? data.codigo : currentRow[1]).trim();
        const nombre = String(data.nombre !== undefined ? data.nombre : currentRow[2]).trim();
        const marca = String(data.marca !== undefined ? data.marca : currentRow[3]).trim().toUpperCase();
        const tipo = String(data.tipo !== undefined ? data.tipo : currentRow[4]).trim();
        const precioDetal = data.precio_detal !== undefined
          ? parsePrice_(data.precio_detal, 0)
          : parsePrice_(currentRow[5], 0);
        const precioMayor = data.precio_mayor !== undefined
          ? parsePrice_(data.precio_mayor, 0)
          : parsePrice_(currentRow[6], 0);
        const nota = data.nota !== undefined
          ? String(data.nota || '').trim()
          : String(currentRow[8] || '').trim();

        sheetCatalogo.getRange(rowIndex, 1, 1, 9).setValues([[
          activo,
          codigo,
          nombre,
          marca || 'OTROS',
          tipo || 'Estándar',
          precioDetal,
          precioMayor,
          imagenUrl,
          nota
        ]]);

        return jsonResponse_({ ok: true, fila: rowIndex, imagen_url: imagenUrl });
      }

      if (data.action === 'eliminar_rotulado') {
        const codigo = String(data.codigo || '').trim();
        let rowIndex = Number(data.fila || 0);
        if (!(rowIndex >= 2 && rowIndex <= sheetCatalogo.getLastRow())) {
          rowIndex = findCatalogRowByCode_(sheetCatalogo, codigo);
        }

        if (rowIndex >= 2) {
          if (data.permanente === true) {
            sheetCatalogo.deleteRow(rowIndex);
            return jsonResponse_({ ok: true, eliminado: 'permanente', fila: rowIndex });
          }
          sheetCatalogo.getRange(rowIndex, 1).setValue('NO');
          return jsonResponse_({ ok: true, eliminado: 'inactivo', fila: rowIndex });
        }

        // Si es un ítem base y se pide ocultar, se inserta en Sheet con activo = 'NO'
        if (data.permanente !== true) {
          sheetCatalogo.appendRow([
            'NO',
            codigo,
            String(data.nombre || '').trim(),
            String(data.marca || 'OTROS').trim().toUpperCase(),
            String(data.tipo || 'Estándar').trim(),
            parsePrice_(data.precio_detal, 0),
            parsePrice_(data.precio_mayor, 0),
            String(data.imagen_url || '').trim(),
            String(data.nota || '').trim()
          ]);
          return jsonResponse_({ ok: true, eliminado: 'inactivo', fila: sheetCatalogo.getLastRow() });
        }

        return jsonResponse_({ ok: false, error: 'Los rotulados base solo pueden ocultarse (activo = NO) o sobrescribirse editándolos.' });
      }
    }

    const sheetPedidos = ensurePedidosSheet_(ss);
    const sheetDetalle = ensureDetalleSheet_(ss);

    const orderId = 'PED-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
    const fechaRegistro = data.fecha_hora ? new Date(data.fecha_hora) : new Date();
    const fechaSeguimiento = new Date(fechaRegistro.getTime() + FOLLOWUP_DAYS * 24 * 60 * 60 * 1000);

    const productos = Array.isArray(data.productos) ? data.productos : [];
    const resumenProductos = productos
      .map(p => `${p.codigo} (${p.cantidad}x $${parsePrice_(p.precio_unitario, 0).toFixed(2)})`)
      .join(' | ');

    const rowPedidos = [
      orderId,
      fechaRegistro,
      fechaSeguimiento,
      'PENDIENTE',
      data.nombre || '',
      data.apellido || '',
      data.cedula_rif || '',
      data.telefono || '',
      data.estado || '',
      data.ciudad || '',
      data.modalidad_entrega || '',
      data.observaciones || '',
      data.tarifa_aplicada || '',
      Number(data.cantidad_total || 0),
      parsePrice_(data.total_usd, 0),
      resumenProductos
    ];

    sheetPedidos.appendRow(rowPedidos);
    const lastRow = sheetPedidos.getLastRow();
    formatPedidosRow_(sheetPedidos, lastRow);

    productos.forEach(p => {
      const qty = Number(p.cantidad || 0);
      const unit = parsePrice_(p.precio_unitario, 0);
      const subtotal = p.subtotal != null ? parsePrice_(p.subtotal, qty * unit) : qty * unit;
      sheetDetalle.appendRow([
        orderId,
        fechaRegistro,
        `${data.nombre || ''} ${data.apellido || ''}`.trim(),
        data.telefono || '',
        p.codigo || '',
        p.nombre || '',
        qty,
        unit,
        subtotal
      ]);
      const dRow = sheetDetalle.getLastRow();
      sheetDetalle.getRange(dRow, 2).setNumberFormat('yyyy-mm-dd hh:mm');
      sheetDetalle.getRange(dRow, 7).setNumberFormat('#,##0');
      sheetDetalle.getRange(dRow, 8, 1, 2).setNumberFormat('$#,##0.00');
    });

    return jsonResponse_({ ok: true, pedido_id: orderId });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

function enviarSeguimientos7Dias() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_PEDIDOS);
  if (!sheet || sheet.getLastRow() < 2) return;

  const now = new Date();
  const cutoffMs = FOLLOWUP_DAYS * 24 * 60 * 60 * 1000;
  const numRows = sheet.getLastRow() - 1;
  const range = sheet.getRange(2, 1, numRows, 16);
  const values = range.getValues();

  const pendientes = [];

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const orderId = row[0];
    const fechaReg = row[1] instanceof Date ? row[1] : new Date(row[1]);
    const estadoSeg = String(row[3] || 'PENDIENTE').toUpperCase();

    if (estadoSeg !== 'PENDIENTE') continue;
    if (isNaN(fechaReg.getTime())) continue;

    if (now.getTime() - fechaReg.getTime() >= cutoffMs) {
      const nombre = `${row[4] || ''} ${row[5] || ''}`.trim();
      const cedula = row[6] || '';
      const telClean = String(row[7] || '').replace(/\D+/g, '');
      const waPhone = telClean.startsWith('58') ? telClean : (telClean.startsWith('0') ? '58' + telClean.slice(1) : telClean);
      const waLink = waPhone
        ? `https://wa.me/${waPhone}?text=${encodeURIComponent(`Hola ${row[4] || ''}, te saludamos de Impormotos La Catira. Pasaron 7 días desde tu pedido ${orderId}, ¿cómo te fue con los rotulados?`)}`
        : '';

      pendientes.push({
        rowIndex: i + 2,
        orderId,
        nombre,
        cedula,
        telefono: row[7] || '',
        total: parsePrice_(row[14], 0),
        productos: row[15] || '',
        waLink
      });
    }
  }

  if (pendientes.length === 0) return;

  const recipient = ADMIN_EMAIL || Session.getEffectiveUser().getEmail();
  const lines = pendientes.map(p =>
    `• ${p.orderId} | ${p.nombre} (${p.cedula}) | Tel: ${p.telefono} | $${p.total.toFixed(2)}\n  Items: ${p.productos}\n  WhatsApp: ${p.waLink || 'N/A'}`
  );

  MailApp.sendEmail({
    to: recipient,
    subject: `Seguimiento 7 días CRM - ${pendientes.length} cliente(s) por contactar`,
    body: `Clientes con 7+ días desde su pedido en Impormotos La Catira:\n\n${lines.join('\n\n')}`
  });

  pendientes.forEach(p => {
    const cell = sheet.getRange(p.rowIndex, 4);
    cell.setValue('NOTIFICADO');
    cell.setBackground('#fef9c3');
    cell.setFontColor('#854d0e');
  });
}

function ensureCatalogoSheet_(ss) {
  let sheet = ss.getSheetByName(SHEET_CATALOGO);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_CATALOGO);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow([
      'activo', 'codigo', 'nombre', 'marca', 'tipo',
      'precio_detal', 'precio_mayor', 'imagen_url', 'nota'
    ]);
    sheet.getRange(1, 1, 1, 9)
      .setBackground('#111111')
      .setFontColor('#FAFD3D')
      .setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function ensurePedidosSheet_(ss) {
  let sheet = ss.getSheetByName(SHEET_PEDIDOS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_PEDIDOS);
  }
  if (sheet.getLastRow() === 0) {
    const headers = [
      'ID Pedido',
      'Fecha / Hora',
      'Seguimiento (7 días)',
      'Estado Seguimiento',
      'Nombre',
      'Apellido',
      'Cédula / RIF',
      'Teléfono',
      'Estado',
      'Ciudad',
      'Entrega',
      'Observaciones',
      'Tarifa',
      'Unidades',
      'Total USD',
      'Resumen Productos'
    ];
    sheet.appendRow(headers);
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange
      .setBackground('#111111')
      .setFontColor('#FAFD3D')
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setVerticalAlignment('middle');
    sheet.setRowHeight(1, 32);
    sheet.setFrozenRows(1);
    if (sheet.getFilter()) sheet.getFilter().remove();
    headerRange.createFilter();
    sheet.setColumnWidth(16, 360);
  }
  return sheet;
}

function ensureDetalleSheet_(ss) {
  let sheet = ss.getSheetByName(SHEET_DETALLE);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_DETALLE);
  }
  if (sheet.getLastRow() === 0) {
    const headers = [
      'ID Pedido',
      'Fecha / Hora',
      'Cliente',
      'Teléfono',
      'Código',
      'Producto',
      'Cantidad',
      'Precio Unit. USD',
      'Subtotal USD'
    ];
    sheet.appendRow(headers);
    const headerRange = sheet.getRange(1, 1, 1, headers.length);
    headerRange
      .setBackground('#111111')
      .setFontColor('#FAFD3D')
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setVerticalAlignment('middle');
    sheet.setRowHeight(1, 30);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function formatPedidosRow_(sheet, rowIndex) {
  const rowRange = sheet.getRange(rowIndex, 1, 1, 16);
  const bg = rowIndex % 2 === 0 ? '#ffffff' : '#f8f8f8';
  rowRange
    .setBackground(bg)
    .setVerticalAlignment('middle')
    .setWrap(true)
    .setBorder(true, true, true, true, true, true, '#e5e5e5', SpreadsheetApp.BorderStyle.SOLID);

  sheet.getRange(rowIndex, 2, 1, 2).setNumberFormat('yyyy-mm-dd hh:mm');
  sheet.getRange(rowIndex, 14).setNumberFormat('#,##0');
  sheet.getRange(rowIndex, 15).setNumberFormat('$#,##0.00');

  const statusCell = sheet.getRange(rowIndex, 4);
  statusCell.setBackground('#e0f2fe').setFontColor('#075985').setFontWeight('bold').setHorizontalAlignment('center');
}

function saveCatalogImageToDrive_(base64Data, mimeType, fileName) {
  const folderName = 'Catalogo_Rotulados_Imagenes';
  const folders = DriveApp.getFoldersByName(folderName);
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(folderName);

  const normalizedBase64 = String(base64Data || '').replace(/^data:[^;]+;base64,/, '');
  const bytes = Utilities.base64Decode(normalizedBase64);
  const blob = Utilities.newBlob(bytes, mimeType, fileName);
  const file = folder.createFile(blob);

  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const fileId = file.getId();
  return `https://lh3.googleusercontent.com/d/${fileId}`;
}