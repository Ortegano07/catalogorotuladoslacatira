/**
 * Impormotos La Catira - Catálogo de rotulados
 * - Carga catálogo (local JS/JSON + fusión con Apps Script ?action=catalogo)
 * - Búsqueda, filtros y orden
 * - Carrito con precio al mayor desde 6 unidades TOTALES (combinables)
 * - Modal obligatorio de datos del cliente + registro automático en CRM
 * - Pedido por WhatsApp
 */
(() => {
  'use strict';

  const WHOLESALE_MIN_UNITS = 6;
  const WHATSAPP_NUMBER = '584225557890';
  const WHATSAPP_BASE = 'https://wa.me/' + WHATSAPP_NUMBER;
  const STORAGE_KEY = 'impormotos_catira_cart_v1';

  // Pega aquí la URL de tu Web App de Google Apps Script o webhook de tu CRM
  const CRM_WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbzp-Dm4SVi4wvgFw_HZ-VREIRCtWA5qjZysASNd-x4odbsWvBoSBJ0dt20QLw38s9F_Aw/exec';

  const FALLBACK_IMAGE_SVG =
    'data:image/svg+xml;charset=UTF-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">' +
        '<rect width="600" height="600" fill="#141414"/>' +
        '<rect x="36" y="36" width="528" height="528" rx="20" fill="none" stroke="#FAFD3D" stroke-opacity="0.35" stroke-width="3"/>' +
        '<text x="300" y="285" text-anchor="middle" fill="#FAFD3D" font-family="Arial, sans-serif" font-size="30" font-weight="700">IMPORMOTOS</text>' +
        '<text x="300" y="330" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="22" opacity="0.85">Imagen no disponible</text>' +
      '</svg>'
    );

  /** @type {Array<any>} */
  let products = [];
  /** @type {Map<string, any>} */
  let productMap = new Map();
  /** @type {Map<string, number>} */
  let cart = loadCart();

  // DOM
  const $ = (id) => document.getElementById(id);
  const productGrid = $('productGrid');
  const searchInput = $('searchInput');
  const searchClear = $('searchClear');
  const brandFilter = $('brandFilter');
  const typeFilter = $('typeFilter');
  const sortFilter = $('sortFilter');
  const resultsCount = $('resultsCount');
  const activeChips = $('activeChips');
  const noResults = $('noResults');
  const clearFiltersBtn = $('clearFiltersBtn');
  const noResultsClear = $('noResultsClear');
  const statTotal = $('statTotal');
  const custCedulaTipo = $('custCedulaTipo');
  const openCartBtn = $('openCartBtn');
  const closeCartBtn = $('closeCartBtn');
  const cartOverlay = $('cartOverlay');
  const cartItems = $('cartItems');
  const cartCountBadge = $('cartCountBadge');
  const cartDistinct = $('cartDistinct');
  const cartUnits = $('cartUnits');
  const cartTotal = $('cartTotal');
  const cartTierStatus = $('cartTierStatus');
  const whatsappBtn = $('whatsappBtn');
  const clearCartBtn = $('clearCartBtn');

  const mobileCartBar = $('mobileCartBar');
  const mobileCartBarBtn = $('mobileCartBarBtn');
  const mobileCartCount = $('mobileCartCount');
  const mobileCartTotal = $('mobileCartTotal');

  const menuToggle = $('menuToggle');
  const mainNav = $('mainNav');

  const imageModal = $('imageModal');
  const imageModalImg = $('imageModalImg');
  const imageModalCaption = $('imageModalCaption');
  const imageModalClose = $('imageModalClose');
  const imageModalBackdrop = $('imageModalBackdrop');

  // Checkout Modal DOM
  const checkoutModal = $('checkoutModal');
  const checkoutModalBackdrop = $('checkoutModalBackdrop');
  const checkoutModalClose = $('checkoutModalClose');
  const checkoutCancelBtn = $('checkoutCancelBtn');
  const checkoutForm = $('checkoutForm');
  const checkoutSubmitBtn = $('checkoutSubmitBtn');
  const checkoutSummary = $('checkoutSummary');
  const checkoutError = $('checkoutError');

  const custNombre = $('custNombre');
  const custApellido = $('custApellido');
  const custCedula = $('custCedula');
  const custTelefono = $('custTelefono');
  const custEstado = $('custEstado');
  const custCiudad = $('custCiudad');
  const custEntrega = $('custEntrega');
  const custObservaciones = $('custObservaciones');

  const footerYear = $('footerYear');

  // ---------- Utils ----------
  function formatPrice(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return '$0';
    if (Math.abs(num - Math.round(num)) < 0.0001) return '$' + Math.round(num);
    return '$' + num.toFixed(2);
  }

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function debounce(fn, delay) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), delay);
    };
  }

  function extractDriveFileId(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    const patterns = [
      /[?&]id=([a-zA-Z0-9_-]{10,})/,
      /\/d\/([a-zA-Z0-9_-]{10,})/,
      /\/file\/d\/([a-zA-Z0-9_-]{10,})/
    ];
    for (const re of patterns) {
      const m = raw.match(re);
      if (m && m[1]) return m[1];
    }
    return '';
  }

  function getImageCandidates(url) {
    const raw = String(url || '').trim();
    if (!raw) return [FALLBACK_IMAGE_SVG];

    const driveId = extractDriveFileId(raw);
    const candidates = [];

    if (driveId) {
      candidates.push(`https://lh3.googleusercontent.com/d/${driveId}`);
      candidates.push(`https://drive.google.com/thumbnail?id=${driveId}&sz=w1000`);
      candidates.push(`https://drive.google.com/uc?export=view&id=${driveId}`);
    } else {
      candidates.push(raw);
    }

    candidates.push(FALLBACK_IMAGE_SVG);
    return Array.from(new Set(candidates));
  }

  function applyImageFallback(imgEl, originalUrl) {
    if (!imgEl) return;
    const candidates = getImageCandidates(originalUrl);
    const primary = candidates[0] || FALLBACK_IMAGE_SVG;
    const backups = candidates.slice(1);

    imgEl.dataset.imgFallbacks = JSON.stringify(backups);
    imgEl.dataset.imgFallbackIdx = '0';
    imgEl.src = primary;
  }

  function handleImgError(imgEl) {
    if (!imgEl) return;
    let backups = [];
    try {
      backups = JSON.parse(imgEl.dataset.imgFallbacks || '[]');
    } catch (_) {
      backups = [];
    }
    const idx = Number(imgEl.dataset.imgFallbackIdx || '0');
    if (idx < backups.length) {
      imgEl.dataset.imgFallbackIdx = String(idx + 1);
      imgEl.src = backups[idx];
      return;
    }
    if (imgEl.src !== FALLBACK_IMAGE_SVG) {
      imgEl.src = FALLBACK_IMAGE_SVG;
    }
  }

  function getCartUnits() {
    let total = 0;
    for (const qty of cart.values()) total += qty;
    return total;
  }

  function getCartDistinct() {
    return cart.size;
  }

  function isWholesale(units) {
    return units >= WHOLESALE_MIN_UNITS;
  }

  function getAppliedPrice(product, wholesaleActive) {
    return wholesaleActive ? Number(product.precioMayor) : Number(product.precioDetal);
  }

  function getCartTotal(wholesaleActive) {
    let total = 0;
    for (const [code, qty] of cart.entries()) {
      const p = productMap.get(code);
      if (!p) continue;
      total += getAppliedPrice(p, wholesaleActive) * qty;
    }
    return total;
  }

  function loadCart() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return new Map();
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') return new Map();
      const map = new Map();
      for (const [k, v] of Object.entries(obj)) {
        const qty = Math.max(0, Math.floor(Number(v) || 0));
        if (qty > 0) map.set(String(k), qty);
      }
      return map;
    } catch (_) {
      return new Map();
    }
  }

  function saveCart() {
    try {
      const obj = {};
      for (const [k, v] of cart.entries()) obj[k] = v;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
    } catch (_) {
      // ignore
    }
  }

  function getProductType(product) {
    const tags = Array.isArray(product.etiquetas) ? product.etiquetas : [];
    if (tags.includes('Tornasol')) return 'Tornasol';
    if (tags.includes('Edición especial')) return 'Edición especial';
    if (tags.includes('Estampado')) return 'Estampado';
    if (tags.includes('Original')) return 'Original';
    return 'Estándar';
  }

  function getPrimaryTag(product) {
    const t = getProductType(product);
    return t === 'Estándar' ? '' : t;
  }

  function getBrand(product) {
    return String(product.marca || 'OTROS').trim().toUpperCase();
  }

  // ---------- Data loading ----------
  async function fetchRemoteCatalog() {
    if (!CRM_WEBHOOK_URL || CRM_WEBHOOK_URL.includes('PEGA_AQUI')) return null;

    const sep = CRM_WEBHOOK_URL.includes('?') ? '&' : '?';
    const url = `${CRM_WEBHOOK_URL}${sep}action=catalogo&_=${Date.now()}`;

    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;

      try {
        const res = await fetch(url, {
          cache: 'no-store',
          signal: controller ? controller.signal : undefined
        });
        if (!res.ok) {
          console.warn('Catálogo remoto HTTP:', res.status);
          continue;
        }

        const data = await res.json();
        const list = Array.isArray(data?.productos)
          ? data.productos
          : (Array.isArray(data?.items) ? data.items : null);

        if (Array.isArray(list)) return list;
      } catch (err) {
        console.warn('Catálogo remoto falló (intento ' + (attempt + 1) + '):', err);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    return null;
  }

  function mergeCatalogProducts(localList, remoteList) {
    const byCode = new Map();

    for (const p of (localList || [])) {
      const key = String(p?.codigo || p?.id || '').trim();
      if (key) byCode.set(key, { ...p });
    }

    for (const r of (remoteList || [])) {
      const codigo = String(r?.codigo || r?.id || '').trim();
      const nombre = String(r?.nombre || '').trim();
      const key = codigo || nombre;
      if (!key) continue;

      const prev = byCode.get(key) || {};
      const etiquetas = Array.isArray(r?.etiquetas) && r.etiquetas.length
        ? r.etiquetas
        : (r?.tipo ? [r.tipo] : (prev.etiquetas || []));

      byCode.set(key, {
        ...prev,
        ...r,
        codigo: codigo || prev.codigo || key,
        nombre: nombre || prev.nombre || key,
        marca: String(r?.marca || prev.marca || 'OTROS').trim().toUpperCase(),
        precioDetal: Number(r?.precioDetal ?? r?.precio_detal ?? prev.precioDetal ?? 0),
        precioMayor: Number(r?.precioMayor ?? r?.precio_mayor ?? prev.precioMayor ?? 0),
        imagen: String(r?.imagen || r?.imagen_url || prev.imagen || '').trim(),
        etiquetas
      });
    }

    return Array.from(byCode.values());
  }

  async function loadCatalog() {
    let localProducts = [];

    if (window.CATALOGO && Array.isArray(window.CATALOGO.productos)) {
      localProducts = window.CATALOGO.productos;
    } else {
      const res = await fetch('data/catalogo.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('No se pudo cargar data/catalogo.json');
      const json = await res.json();
      localProducts = Array.isArray(json.productos) ? json.productos : [];
    }

    const remoteProducts = await fetchRemoteCatalog();
    if (remoteProducts && remoteProducts.length > 0) {
      return { productos: mergeCatalogProducts(localProducts, remoteProducts) };
    }

    return { productos: localProducts };
  }

  function prepareProducts(rawProducts) {
    return rawProducts
      .filter(p => p && (p.codigo || p.nombre))
      .map(p => {
        const nombre = String(p.nombre || '').trim();
        const codigo = String(p.codigo || '').trim();
        const marca = getBrand(p);
        const precioDetal = Number(p.precioDetal);
        const precioMayor = Number(p.precioMayor);
        const imagen = String(p.imagen || '').trim();
        const etiquetas = Array.isArray(p.etiquetas) ? p.etiquetas : [];
        const tipo = getProductType({ etiquetas });
        return {
          ...p,
          nombre,
          codigo,
          marca,
          precioDetal,
          precioMayor,
          imagen,
          etiquetas,
          tipo,
          _search: normalizeText([nombre, codigo, marca, etiquetas.join(' '), p.nombreCompleto || ''].join(' '))
        };
      });
  }

  function populateBrandFilter(items) {
    const brands = Array.from(new Set(items.map(p => p.marca).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));

    const keep = brandFilter.options[0];
    brandFilter.innerHTML = '';
    brandFilter.appendChild(keep);
    for (const brand of brands) {
      const opt = document.createElement('option');
      opt.value = brand;
      opt.textContent = brand;
      brandFilter.appendChild(opt);
    }
  }

  // ---------- Filtering / rendering ----------
  function getFilteredProducts() {
    const q = normalizeText(searchInput.value);
    const brand = brandFilter.value;
    const type = typeFilter.value;
    const sort = sortFilter.value;

    let list = products.filter(p => {
      if (brand !== 'todas' && p.marca !== brand) return false;
      if (type !== 'todos' && p.tipo !== type) return false;
      if (q) {
        const tokens = q.split(/\s+/).filter(Boolean);
        for (const token of tokens) {
          if (!p._search.includes(token)) return false;
        }
      }
      return true;
    });

    list.sort((a, b) => {
      switch (sort) {
        case 'nombre-asc':
          return a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' });
        case 'precio-asc':
          return a.precioDetal - b.precioDetal || a.nombre.localeCompare(b.nombre, 'es');
        case 'precio-desc':
          return b.precioDetal - a.precioDetal || a.nombre.localeCompare(b.nombre, 'es');
        case 'marca':
          return a.marca.localeCompare(b.marca, 'es') || a.nombre.localeCompare(b.nombre, 'es');
        case 'relevancia':
        default:
          return 0;
      }
    });

    if (q && sort === 'relevancia') {
      const qRaw = normalizeText(searchInput.value);
      list.sort((a, b) => scoreRelevance(b, qRaw) - scoreRelevance(a, qRaw));
    }

    return list;
  }

  function scoreRelevance(product, q) {
    if (!q) return 0;
    let score = 0;
    const name = normalizeText(product.nombre);
    const code = normalizeText(product.codigo);
    if (code === q) score += 100;
    if (code.startsWith(q)) score += 60;
    if (name.startsWith(q)) score += 40;
    if (code.includes(q)) score += 20;
    if (name.includes(q)) score += 10;
    const tokens = q.split(/\s+/).filter(Boolean);
    let hits = 0;
    for (const t of tokens) if (product._search.includes(t)) hits++;
    score += hits * 2;
    return score;
  }

  function renderProducts() {
    const list = getFilteredProducts();
    const totalUnits = getCartUnits();
    const wholesaleActive = isWholesale(totalUnits);

    resultsCount.textContent = `Mostrando ${list.length} de ${products.length} rotulados` + (wholesaleActive ? ' · Precio al mayor activo' : '');

    if (list.length === 0) {
      productGrid.innerHTML = '';
      noResults.hidden = false;
      renderActiveChips();
      return;
    }

    noResults.hidden = true;
    productGrid.innerHTML = list.map(p => productCardHTML(p, wholesaleActive)).join('');
    productGrid.querySelectorAll('img.product-img').forEach(imgEl => {
      const original = imgEl.getAttribute('data-original-src') || '';
      applyImageFallback(imgEl, original);
    });
    renderActiveChips();
  }

  function productCardHTML(product, wholesaleActive) {
    const code = escapeHtml(product.codigo);
    const name = escapeHtml(product.nombre);
    const brand = escapeHtml(product.marca);
    const candidates = getImageCandidates(product.imagen || '');
    const img = escapeHtml(candidates[0] || FALLBACK_IMAGE_SVG);
    const originalImg = escapeHtml(product.imagen || '');
    const type = getPrimaryTag(product);
    const typeClass = type === 'Tornasol' ? 'tornasol' : type === 'Original' ? 'original' : (type === 'Edición especial' ? 'especial' : '');
    const inCartQty = cart.get(product.codigo) || 0;
    const btnClass = inCartQty > 0 ? 'add-cart-btn in-cart' : 'add-cart-btn';
    const btnLabel = inCartQty > 0 ? `Agregado (${inCartQty})` : 'Agregar';
    const detalActive = !wholesaleActive;
    const mayorActive = wholesaleActive;
    const note = product.nota ? `<p class="product-meta-note">${escapeHtml(product.nota)}</p>` : '';
    const safeNameAttr = escapeHtml(product.nombre);
    const safeCodeAttr = escapeHtml(product.codigo);

    return `
      <article class="product-card" data-code="${code}">
        <div class="product-media">
          <button type="button" class="product-img-btn js-zoom-image" data-code="${safeCodeAttr}" aria-label="Ver imagen de ${safeNameAttr}">
            <img class="product-img" src="${img}" data-original-src="${originalImg}" alt="${safeNameAttr}" loading="lazy" width="600" height="600">
          </button>
          <div class="product-badges">
            <span class="badge badge-brand">${brand}</span>
            ${type ? `<span class="badge badge-type ${typeClass}">${escapeHtml(type)}</span>` : ''}
          </div>
        </div>
        <div class="product-body">
          <p class="product-code">Código: ${code}</p>
          <h3 class="product-name" title="${safeNameAttr}">${name}</h3>
          <div class="product-prices" aria-label="Precios">
            <div class="price-box ${detalActive ? 'active-tier' : ''}">
              <span class="price-label">Detal</span>
              <span class="price-value">${formatPrice(product.precioDetal)}</span>
              <span class="price-note">1 a 5 unidades</span>
            </div>
            <div class="price-box ${mayorActive ? 'active-tier' : ''}">
              <span class="price-label">Mayor</span>
              <span class="price-value">${formatPrice(product.precioMayor)}</span>
              <span class="price-note">Desde 6 en total</span>
            </div>
          </div>
          ${note}
        </div>
        <div class="product-footer">
          <div class="qty-control" aria-label="Cantidad para ${safeNameAttr}">
            <button type="button" class="qty-btn js-qty-dec" data-code="${safeCodeAttr}" aria-label="Disminuir cantidad de ${safeNameAttr}">−</button>
            <input type="number" class="qty-input js-qty-input" data-code="${safeCodeAttr}" min="1" max="999" value="1" inputmode="numeric" aria-label="Cantidad de ${safeNameAttr}">
            <button type="button" class="qty-btn js-qty-inc" data-code="${safeCodeAttr}" aria-label="Aumentar cantidad de ${safeNameAttr}">+</button>
          </div>
          <button type="button" class="${btnClass} js-add-cart" data-code="${safeCodeAttr}" aria-label="Agregar ${safeNameAttr} al pedido">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 5h2l2.1 9.2a1 1 0 0 0 1 .8h7.9a1 1 0 0 0 1-.7L19 8H7"/><path d="M12 9v4M10 11h4"/></svg>
            <span>${btnLabel}</span>
          </button>
        </div>
      </article>
    `;
  }

  function renderActiveChips() {
    const chips = [];
    const q = searchInput.value.trim();
    const brand = brandFilter.value;
    const type = typeFilter.value;

    if (q) chips.push({ key: 'q', label: `Búsqueda: "${q}"` });
    if (brand !== 'todas') chips.push({ key: 'brand', label: `Marca: ${brand}` });
    if (type !== 'todos') chips.push({ key: 'type', label: `Tipo: ${type}` });

    if (chips.length === 0) {
      activeChips.innerHTML = '';
      return;
    }

    activeChips.innerHTML = chips.map(chip => `
      <span class="filter-chip">
        <span>${escapeHtml(chip.label)}</span>
        <button type="button" class="js-remove-chip" data-chip="${escapeHtml(chip.key)}" aria-label="Quitar filtro ${escapeHtml(chip.label)}">×</button>
      </span>
    `).join('');
  }

  function clearFilters() {
    searchInput.value = '';
    brandFilter.value = 'todas';
    typeFilter.value = 'todos';
    sortFilter.value = 'relevancia';
    syncSearchClear();
    renderProducts();
  }

  function syncSearchClear() {
    searchClear.hidden = !searchInput.value;
  }

  // ---------- Cart ----------
  function addToCart(code, qtyToAdd) {
    const product = productMap.get(code);
    if (!product) return;
    const current = cart.get(code) || 0;
    const next = Math.max(0, Math.min(999, current + qtyToAdd));
    if (next <= 0) cart.delete(code);
    else cart.set(code, next);
    saveCart();
    syncCartUI();
    refreshVisibleProductCards();
  }

  function setCartQty(code, qty) {
    const product = productMap.get(code);
    if (!product) return;
    const next = Math.max(0, Math.min(999, Math.floor(Number(qty) || 0)));
    if (next <= 0) cart.delete(code);
    else cart.set(code, next);
    saveCart();
    syncCartUI();
    refreshVisibleProductCards();
  }

  function removeFromCart(code) {
    cart.delete(code);
    saveCart();
    syncCartUI();
    refreshVisibleProductCards();
  }

  function clearCart() {
    if (cart.size === 0) return;
    const ok = window.confirm('¿Vaciar todo el pedido?');
    if (!ok) return;
    cart.clear();
    saveCart();
    syncCartUI();
    refreshVisibleProductCards();
  }

  function refreshVisibleProductCards() {
    const totalUnits = getCartUnits();
    const wholesaleActive = isWholesale(totalUnits);

    productGrid.querySelectorAll('.product-card').forEach(card => {
      const code = card.getAttribute('data-code');
      const qty = cart.get(code) || 0;
      const btn = card.querySelector('.js-add-cart');
      if (btn) {
        btn.classList.toggle('in-cart', qty > 0);
        const span = btn.querySelector('span');
        if (span) span.textContent = qty > 0 ? `Agregado (${qty})` : 'Agregar';
      }
      const priceBoxes = card.querySelectorAll('.price-box');
      if (priceBoxes.length === 2) {
        priceBoxes[0].classList.toggle('active-tier', !wholesaleActive);
        priceBoxes[1].classList.toggle('active-tier', wholesaleActive);
      }
    });

    const list = getFilteredProducts();
    resultsCount.textContent = `Mostrando ${list.length} de ${products.length} rotulados` + (wholesaleActive ? ' · Precio al mayor activo' : '');
  }

  function syncCartUI() {
    const totalUnits = getCartUnits();
    const distinct = getCartDistinct();
    const wholesaleActive = isWholesale(totalUnits);
    const total = getCartTotal(wholesaleActive);

    cartCountBadge.textContent = String(totalUnits);
    cartDistinct.textContent = String(distinct);
    cartUnits.textContent = String(totalUnits);
    cartTotal.textContent = formatPrice(total);

    mobileCartCount.textContent = String(totalUnits);
    mobileCartTotal.textContent = formatPrice(total);

    const hasItems = totalUnits > 0;
    mobileCartBar.classList.toggle('visible', hasItems);
    mobileCartBar.setAttribute('aria-hidden', hasItems ? 'false' : 'true');
    document.body.classList.toggle('has-cart-bar', hasItems);

    whatsappBtn.disabled = !hasItems;

    renderTierStatus(totalUnits, wholesaleActive);
    renderCartItems(wholesaleActive);
  }

  function renderTierStatus(totalUnits, wholesaleActive) {
    if (totalUnits === 0) {
      cartTierStatus.innerHTML = `
        <div class="tier-status retail">
          <strong>Precio detal activo.</strong> Agrega productos para armar tu pedido. Al llegar a <strong>6 unidades en total</strong> (pueden ser modelos distintos) se activa el precio al mayor.
          <div class="tier-status-progress" aria-hidden="true"><div class="tier-status-bar" style="width:0%"></div></div>
        </div>`;
      return;
    }

    if (wholesaleActive) {
      cartTierStatus.innerHTML = `
        <div class="tier-status wholesale">
          <strong>¡Precio al mayor activo!</strong> Tienes <strong>${totalUnits} unidades</strong> en total (mínimo ${WHOLESALE_MIN_UNITS}). Se aplicó el precio al mayor a los productos de tu pedido.
          <div class="tier-status-progress" aria-hidden="true"><div class="tier-status-bar" style="width:100%"></div></div>
        </div>`;
      return;
    }

    const missing = WHOLESALE_MIN_UNITS - totalUnits;
    const pct = Math.max(0, Math.min(100, (totalUnits / WHOLESALE_MIN_UNITS) * 100));
    cartTierStatus.innerHTML = `
      <div class="tier-status retail">
        <strong>Precio detal activo.</strong> Te falta${missing === 1 ? '' : 'n'} <strong>${missing} unidad${missing === 1 ? '' : 'es'}</strong> para activar el precio al mayor (desde ${WHOLESALE_MIN_UNITS} unidades en total, combinando modelos distintos).
        <div class="tier-status-progress" aria-hidden="true"><div class="tier-status-bar" style="width:${pct}%"></div></div>
      </div>`;
  }

  function renderCartItems(wholesaleActive) {
    if (cart.size === 0) {
      cartItems.innerHTML = `
        <div class="cart-empty">
          <div class="cart-empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 5h2l2.1 9.2a1 1 0 0 0 1 .8h7.9a1 1 0 0 0 1-.7L19 8H7"/><circle cx="9" cy="19" r="1.5"/><circle cx="16" cy="19" r="1.5"/></svg>
          </div>
          <h3>Tu pedido está vacío</h3>
          <p>Agrega rotulados del catálogo para armar tu pedido y enviarlo por WhatsApp.</p>
        </div>`;
      return;
    }

    const items = [];
    for (const [code, qty] of cart.entries()) {
      const p = productMap.get(code);
      if (!p) continue;
      const unit = getAppliedPrice(p, wholesaleActive);
      const subtotal = unit * qty;
      const candidates = getImageCandidates(p.imagen || '');
      const img = escapeHtml(candidates[0] || FALLBACK_IMAGE_SVG);
      const originalImg = escapeHtml(p.imagen || '');
      items.push(`
        <div class="cart-item" data-code="${escapeHtml(code)}">
          <img class="cart-item-img" src="${img}" data-original-src="${originalImg}" alt="${escapeHtml(p.nombre)}" loading="lazy" width="96" height="96">
          <div class="cart-item-main">
            <p class="cart-item-name">${escapeHtml(p.nombre)}</p>
            <p class="cart-item-code">Código: ${escapeHtml(p.codigo)}</p>
            <p class="cart-item-price"><strong>${formatPrice(unit)}</strong> c/u · ${wholesaleActive ? 'Mayor' : 'Detal'}</p>
            <div class="cart-item-controls">
              <div class="cart-qty" aria-label="Cantidad de ${escapeHtml(p.nombre)}">
                <button type="button" class="cart-qty-btn js-cart-dec" data-code="${escapeHtml(code)}" aria-label="Disminuir ${escapeHtml(p.nombre)}">−</button>
                <span class="cart-qty-num" aria-live="polite">${qty}</span>
                <button type="button" class="cart-qty-btn js-cart-inc" data-code="${escapeHtml(code)}" aria-label="Aumentar ${escapeHtml(p.nombre)}">+</button>
              </div>
              <button type="button" class="cart-remove js-cart-remove" data-code="${escapeHtml(code)}">Quitar</button>
            </div>
          </div>
          <div class="cart-item-subtotal">${formatPrice(subtotal)}</div>
        </div>
      `);
    }
    cartItems.innerHTML = items.join('');
    cartItems.querySelectorAll('img.cart-item-img').forEach(imgEl => {
      applyImageFallback(imgEl, imgEl.getAttribute('data-original-src') || '');
    });
  }

  // ---------- Checkout Form + CRM + WhatsApp ----------
  function getCustomerData() {
    const tipo = (custCedulaTipo?.value || 'V').trim().toUpperCase();
    const numero = (custCedula?.value || '').replace(/\D+/g, '').trim();
    const cedula_rif = numero ? `${tipo}-${numero}` : '';

    return {
      nombre: (custNombre?.value || '').trim(),
      apellido: (custApellido?.value || '').trim(),
      cedula_tipo: tipo,
      cedula_numero: numero,
      cedula_rif,
      telefono: (custTelefono?.value || '').trim(),
      estado: (custEstado?.value || '').trim(),
      ciudad: (custCiudad?.value || '').trim(),
      modalidad_entrega: (custEntrega?.value || '').trim(),
      observaciones: (custObservaciones?.value || '').trim(),
    };
  }

  function validateCustomerForm() {
    const data = getCustomerData();
    const ok = Boolean(
      data.nombre &&
      data.apellido &&
      data.cedula_rif &&
      data.telefono &&
      data.estado &&
      data.ciudad
    );
    if (checkoutSubmitBtn) checkoutSubmitBtn.disabled = !ok;
    if (ok && checkoutError) {
      checkoutError.hidden = true;
      checkoutError.textContent = '';
    }
    return ok;
  }

  function openCheckoutModal() {
    if (cart.size === 0) {
      window.alert('Agrega al menos un rotulado a tu pedido para continuar.');
      return;
    }
    const totalUnits = getCartUnits();
    const wholesaleActive = isWholesale(totalUnits);
    const total = getCartTotal(wholesaleActive);
    const tierLabel = wholesaleActive ? 'Mayor (6+)' : 'Detal';

    if (checkoutSummary) {
      checkoutSummary.innerHTML = `
        <span><strong>${totalUnits}</strong> unidad${totalUnits === 1 ? '' : 'es'} · Tarifa: <strong>${tierLabel}</strong></span>
        <span>Total: <strong>${formatPrice(total)} USD</strong></span>
      `;
    }
    if (checkoutError) {
      checkoutError.hidden = true;
      checkoutError.textContent = '';
    }
    validateCustomerForm();

    checkoutModal.classList.add('open');
    checkoutModal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
    if (custNombre) custNombre.focus();
  }

  function closeCheckoutModal() {
    checkoutModal.classList.remove('open');
    checkoutModal.setAttribute('aria-hidden', 'true');
    if (!cartOverlay.classList.contains('open') && !imageModal.classList.contains('open')) {
      document.body.classList.remove('drawer-open');
    }
  }

  function buildOrderPayload(customer) {
    const totalUnits = getCartUnits();
    const wholesaleActive = isWholesale(totalUnits);
    const total = getCartTotal(wholesaleActive);
    const tarifa = wholesaleActive ? 'Mayor (6+ unidades)' : 'Detal';
    const productos = [];

    for (const [code, qty] of cart.entries()) {
      const p = productMap.get(code);
      if (!p) continue;
      const unit = getAppliedPrice(p, wholesaleActive);
      productos.push({
        codigo: p.codigo,
        nombre: p.nombre,
        cantidad: qty,
        precio_unitario: unit,
        subtotal: unit * qty,
      });
    }

    return {
      fecha_hora: new Date().toISOString(),
      nombre: customer.nombre,
      apellido: customer.apellido,
      cedula_rif: customer.cedula_rif,
      telefono: customer.telefono,
      estado: customer.estado,
      ciudad: customer.ciudad,
      modalidad_entrega: customer.modalidad_entrega,
      observaciones: customer.observaciones,
      tarifa_aplicada: tarifa,
      cantidad_total: totalUnits,
      total_usd: Number(total.toFixed(2)),
      productos,
    };
  }

  function sendOrderToCRM(payload) {
    if (!CRM_WEBHOOK_URL || CRM_WEBHOOK_URL.includes('PEGA_AQUI')) return;
    try {
      fetch(CRM_WEBHOOK_URL, {
        method: 'POST',
        mode: 'no-cors',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      }).catch(() => {
        // Silencioso para nunca bloquear la venta por WhatsApp
      });
    } catch (_) {
      // Silencioso
    }
  }

  function buildWhatsAppMessage(customer) {
    const totalUnits = getCartUnits();
    const wholesaleActive = isWholesale(totalUnits);
    const total = getCartTotal(wholesaleActive);
    const tierLabel = wholesaleActive ? 'Precio al mayor (desde 6 unidades en total)' : 'Precio al detal';

    const lines = [];
    lines.push('Hola Impormotos La Catira, quiero hacer este pedido de rotulados:');
    lines.push('');
    lines.push('*Datos del cliente:*');
    lines.push(`- Nombre: ${customer.nombre}`);
    lines.push(`- Apellido: ${customer.apellido}`);
    lines.push(`- Cédula / RIF: ${customer.cedula_rif}`);
    lines.push(`- Teléfono: ${customer.telefono}`);
    lines.push(`- Estado: ${customer.estado}`);
    lines.push(`- Ciudad: ${customer.ciudad}`);
    if (customer.modalidad_entrega) lines.push(`- Entrega: ${customer.modalidad_entrega}`);
    if (customer.observaciones) lines.push(`- Observaciones: ${customer.observaciones}`);
    lines.push('');
    lines.push(`*Productos (${totalUnits} unidad${totalUnits === 1 ? '' : 'es'} en total):*`);

    let index = 1;
    for (const [code, qty] of cart.entries()) {
      const p = productMap.get(code);
      if (!p) continue;
      const unit = getAppliedPrice(p, wholesaleActive);
      const subtotal = unit * qty;
      lines.push(`${index}. ${p.nombre}`);
      lines.push(`   - Código: ${p.codigo}`);
      lines.push(`   - Cantidad: ${qty}`);
      lines.push(`   - Precio: ${formatPrice(unit)} c/u`);
      lines.push(`   - Subtotal: ${formatPrice(subtotal)}`);
      index++;
    }

    lines.push('');
    lines.push(`*Tarifa aplicada:* ${tierLabel}`);
    lines.push(`*Total estimado:* ${formatPrice(total)} USD`);
    lines.push('');
    lines.push('Solo venta de rotulados, no incluye instalación.');
    lines.push('');
    lines.push('Quedo atento(a) a la confirmación de disponibilidad y forma de pago. Gracias.');

    return lines.join('\n');
  }

  function handleCheckoutSubmit(e) {
    e.preventDefault();
    if (!validateCustomerForm()) {
      if (checkoutError) {
        checkoutError.textContent = 'Completa todos los campos obligatorios marcados con *.';
        checkoutError.hidden = false;
      }
      return;
    }
    const customer = getCustomerData();
    const payload = buildOrderPayload(customer);

    // 1. Envío silencioso al CRM (no bloquea WhatsApp)
    sendOrderToCRM(payload);

    // 2. Abrir WhatsApp con mensaje formateado
    const message = buildWhatsAppMessage(customer);
    const url = WHATSAPP_BASE + '?text=' + encodeURIComponent(message);
    window.open(url, '_blank', 'noopener');

    closeCheckoutModal();
  }

  // ---------- Modal / drawer ----------
  function openCart() {
    cartOverlay.classList.add('open');
    cartOverlay.setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
  }

  function closeCart() {
    cartOverlay.classList.remove('open');
    cartOverlay.setAttribute('aria-hidden', 'true');
    if (!imageModal.classList.contains('open') && !checkoutModal.classList.contains('open')) {
      document.body.classList.remove('drawer-open');
    }
  }

  function openImageModal(product) {
    imageModalImg.alt = product.nombre;
    applyImageFallback(imageModalImg, product.imagen || '');
    imageModalCaption.textContent = `${product.nombre} · Código: ${product.codigo}`;
    imageModal.classList.add('open');
    imageModal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('drawer-open');
  }

  function closeImageModal() {
    imageModal.classList.remove('open');
    imageModal.setAttribute('aria-hidden', 'true');
    imageModalImg.dataset.imgFallbacks = '[]';
    imageModalImg.dataset.imgFallbackIdx = '0';
    imageModalImg.src = '';
    if (!cartOverlay.classList.contains('open') && !checkoutModal.classList.contains('open')) {
      document.body.classList.remove('drawer-open');
    }
  }

  function closeMobileMenu() {
    mainNav.classList.remove('open');
    menuToggle.setAttribute('aria-expanded', 'false');
  }

  // ---------- Events ----------
  function bindEvents() {
    const onFilterChange = debounce(() => { syncSearchClear(); renderProducts(); }, 120);

    document.addEventListener('error', (e) => {
      const target = e.target;
      if (target && target.tagName === 'IMG') {
        handleImgError(target);
      }
    }, true);

    searchInput.addEventListener('input', onFilterChange);
    brandFilter.addEventListener('change', () => { renderProducts(); });
    typeFilter.addEventListener('change', () => { renderProducts(); });
    sortFilter.addEventListener('change', () => { renderProducts(); });

    searchClear.addEventListener('click', () => {
      searchInput.value = '';
      syncSearchClear();
      renderProducts();
      searchInput.focus();
    });

    clearFiltersBtn.addEventListener('click', clearFilters);
    noResultsClear.addEventListener('click', clearFilters);

    activeChips.addEventListener('click', (e) => {
      const btn = e.target.closest('.js-remove-chip');
      if (!btn) return;
      const key = btn.getAttribute('data-chip');
      if (key === 'q') searchInput.value = '';
      if (key === 'brand') brandFilter.value = 'todas';
      if (key === 'type') typeFilter.value = 'todos';
      syncSearchClear();
      renderProducts();
    });

    custCedula?.addEventListener('input', () => {
      const raw = custCedula.value.trim().toUpperCase();
      const match = raw.match(/^([VEJGC])[-\s]*(\d+)$/);
      if (match && custCedulaTipo) {
        custCedulaTipo.value = match[1];
        custCedula.value = match[2];
        return;
      }
      const digitsOnly = raw.replace(/\D+/g, '');
      if (custCedula.value !== digitsOnly) custCedula.value = digitsOnly;
    });

    productGrid.addEventListener('click', (e) => {
      const dec = e.target.closest('.js-qty-dec');
      const inc = e.target.closest('.js-qty-inc');
      const add = e.target.closest('.js-add-cart');
      const zoom = e.target.closest('.js-zoom-image');

      if (dec) {
        const code = dec.getAttribute('data-code');
        const input = productGrid.querySelector(`.js-qty-input[data-code="${CSS.escape(code)}"]`);
        if (input) input.value = String(Math.max(1, (parseInt(input.value, 10) || 1) - 1));
        return;
      }
      if (inc) {
        const code = inc.getAttribute('data-code');
        const input = productGrid.querySelector(`.js-qty-input[data-code="${CSS.escape(code)}"]`);
        if (input) input.value = String(Math.min(999, (parseInt(input.value, 10) || 1) + 1));
        return;
      }
      if (add) {
        const code = add.getAttribute('data-code');
        const input = productGrid.querySelector(`.js-qty-input[data-code="${CSS.escape(code)}"]`);
        const qty = Math.max(1, Math.min(999, parseInt(input ? input.value : '1', 10) || 1));
        addToCart(code, qty);
        if (input) input.value = '1';
        return;
      }
      if (zoom) {
        const code = zoom.getAttribute('data-code');
        const product = productMap.get(code);
        if (product) openImageModal(product);
        return;
      }
    });

    productGrid.addEventListener('input', (e) => {
      const input = e.target.closest('.js-qty-input');
      if (!input) return;
      if (input.value === '') return;
      const n = parseInt(input.value, 10);
      if (Number.isNaN(n)) input.value = '1';
      else if (n < 1) input.value = '1';
      else if (n > 999) input.value = '999';
    });
    productGrid.addEventListener('blur', (e) => {
      const input = e.target.closest('.js-qty-input');
      if (!input) return;
      if (!input.value || parseInt(input.value, 10) < 1) input.value = '1';
    }, true);

    openCartBtn.addEventListener('click', openCart);
    closeCartBtn.addEventListener('click', closeCart);
    mobileCartBarBtn.addEventListener('click', openCart);
    cartOverlay.addEventListener('click', (e) => {
      if (e.target === cartOverlay) closeCart();
    });

    cartItems.addEventListener('click', (e) => {
      const dec = e.target.closest('.js-cart-dec');
      const inc = e.target.closest('.js-cart-inc');
      const rem = e.target.closest('.js-cart-remove');
      if (dec) {
        const code = dec.getAttribute('data-code');
        setCartQty(code, (cart.get(code) || 0) - 1);
      } else if (inc) {
        const code = inc.getAttribute('data-code');
        setCartQty(code, (cart.get(code) || 0) + 1);
      } else if (rem) {
        const code = rem.getAttribute('data-code');
        removeFromCart(code);
      }
    });

    // Ahora "Pedir por WhatsApp" abre el modal obligatorio de cliente
    whatsappBtn.addEventListener('click', openCheckoutModal);
    clearCartBtn.addEventListener('click', clearCart);

    // Checkout modal events
    checkoutModalClose.addEventListener('click', closeCheckoutModal);
    checkoutModalBackdrop.addEventListener('click', closeCheckoutModal);
    checkoutCancelBtn.addEventListener('click', closeCheckoutModal);
    checkoutForm.addEventListener('input', validateCustomerForm);
    checkoutForm.addEventListener('submit', handleCheckoutSubmit);

    // Image modal
    imageModalClose.addEventListener('click', closeImageModal);
    imageModalBackdrop.addEventListener('click', closeImageModal);

    // Mobile menu
    menuToggle.addEventListener('click', () => {
      const isOpen = mainNav.classList.toggle('open');
      menuToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
    mainNav.querySelectorAll('a.nav-link').forEach(a => {
      a.addEventListener('click', closeMobileMenu);
    });

    // Escape closes overlays
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (checkoutModal.classList.contains('open')) { closeCheckoutModal(); return; }
        if (imageModal.classList.contains('open')) { closeImageModal(); return; }
        if (cartOverlay.classList.contains('open')) { closeCart(); return; }
        if (mainNav.classList.contains('open')) { closeMobileMenu(); menuToggle.focus(); }
      }
    });
  }

  // ---------- Init ----------
  async function init() {
    if (footerYear) footerYear.textContent = String(new Date().getFullYear());
    bindEvents();
    syncSearchClear();

    try {
      const catalog = await loadCatalog();
      const raw = Array.isArray(catalog.productos) ? catalog.productos : [];
      products = prepareProducts(raw);
      productMap = new Map(products.map(p => [p.codigo, p]));

      let cartChanged = false;
      for (const code of Array.from(cart.keys())) {
        if (!productMap.has(code)) { cart.delete(code); cartChanged = true; }
      }
      if (cartChanged) saveCart();

      if (statTotal) statTotal.textContent = String(products.length);
      populateBrandFilter(products);
      renderProducts();
      syncCartUI();
    } catch (err) {
      console.error('Error cargando catálogo:', err);
      resultsCount.textContent = 'No se pudo cargar el catálogo.';
      productGrid.innerHTML = `
        <div class="no-results" style="grid-column:1/-1;">
          <div class="no-results-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><path d="M12 7v6"/><path d="M12 16h.01"/></svg>
          </div>
          <h3>No se pudo cargar el catálogo</h3>
          <p>Si abriste el archivo directamente, asegúrate de que <code>data/catalogo.js</code> está en la carpeta <code>data/</code>. También puedes abrir la página con un servidor local.</p>
          <p style="margin-top:10px;font-size:0.82rem;color:#777;">Detalle: ${escapeHtml(err.message || String(err))}</p>
        </div>`;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();