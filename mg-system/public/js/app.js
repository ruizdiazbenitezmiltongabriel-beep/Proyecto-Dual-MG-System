/* ==========================================================================
   MG SYSTEM - Lógica de Interfaz Cliente conectada a API REST / PostgreSQL
   Taller Técnico "MG REPARACIONES"
   ========================================================================== */

(function () {
  const state = {
    currentSection: 'dashboard',
    usuario: null,
    categorias: [],
    clientes: [],
    productos: [],
    ordenes: [],
    pagos: [],
    filtroOrdenEstado: '',
    filtroInvCategoria: '',
    filtroInvAlerta: false
  };

  const SECTION_META = {
    dashboard: {
      title: 'Panel de Control - MG REPARACIONES',
      subtitle: 'Métricas operativas en tiempo real, órdenes activas y alertas de reposición'
    },
    clientes: {
      title: 'Gestión de Clientes',
      subtitle: 'Registro con C.I. única, contacto de WhatsApp e historial consolidado de servicios'
    },
    ordenes: {
      title: 'Órdenes de Reparación y Garantías',
      subtitle: 'Recepción de equipos, seguimiento de estados, repuestos y garantía automática a 30 días'
    },
    inventario: {
      title: 'Inventario de Repuestos y Accesorios',
      subtitle: 'Control de existencias en tiempo real, precios y alertas automáticas de stock mínimo'
    },
    ventas: {
      title: 'Ventas Directas y Pagos',
      subtitle: 'Validación previa de stock, cobros en Efectivo o Transferencia y emisión de comprobantes'
    },
    reportes: {
      title: 'Reportes del Taller',
      subtitle: 'Gráficos interactivos de ingresos mensuales y estadísticas de fallas más frecuentes'
    }
  };

  function formatGs(amount) {
    const num = Math.round(Number(amount || 0));
    return 'Gs. ' + num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  function formatDate(isoStr) {
    if (!isoStr) return '—';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return String(isoStr);
    return d.toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatWhatsappUrl(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '#';
    const intl = digits.startsWith('0') ? '595' + digits.slice(1) : digits;
    return `https://wa.me/${intl}`;
  }

  function renderEstadoBadge(estado) {
    const map = {
      'Recibido': 'badge-recibido',
      'En reparación': 'badge-reparacion',
      'Listo': 'badge-listo',
      'Entregado': 'badge-entregado'
    };
    const cls = map[estado] || 'badge-recibido';
    return `<span class="badge ${cls}">${escapeHtml(estado)}</span>`;
  }

  function renderGarantiaInfo(fechaFinStr, estado) {
    if (estado !== 'Entregado' || !fechaFinStr) {
      return '<span style="color:#64748b;">—</span>';
    }
    const cleanDate = String(fechaFinStr).slice(0, 10);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const end = new Date(cleanDate + 'T00:00:00');
    const diffDays = Math.ceil((end - today) / (1000 * 60 * 60 * 24));

    if (diffDays >= 0) {
      return `
        <div>
          <span class="badge badge-ok" style="font-size:0.7rem;">30 días · Activa (${diffDays}d)</span>
          <div style="font-size:0.72rem; color:#94a3b8; margin-top:2px;">Hasta ${cleanDate}</div>
        </div>
      `;
    }
    return `
      <div>
        <span class="badge badge-reponer" style="font-size:0.7rem;">Vencida</span>
        <div style="font-size:0.72rem; color:#64748b; margin-top:2px;">Fin: ${cleanDate}</div>
      </div>
    `;
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3800);
  }

  async function apiFetch(url, options = {}) {
    const opts = {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    };
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !url.includes('/api/auth/')) {
      showLoginScreen();
      throw new Error(data.error || 'Sesión expirada.');
    }
    if (!res.ok) {
      throw new Error(data.error || 'Error en la operación.');
    }
    return data;
  }

  function showLoginScreen() {
    state.usuario = null;
    document.getElementById('appShell').classList.add('hidden');
    document.getElementById('loginView').classList.remove('hidden');
  }

  async function showAppScreen(usuario) {
    state.usuario = usuario;
    document.getElementById('loginView').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    document.getElementById('sidebarUserName').textContent =
      usuario.nombre_completo || 'Milton Gabriel Ruiz Díaz Benítez';
    document.getElementById('sidebarEngineBadge').textContent =
      `${usuario.rol || 'Administrador'} · PostgreSQL`;

    await loadReferenceCatalogs();
    await navigateTo('dashboard');
  }

  async function checkSession() {
    try {
      const data = await apiFetch('/api/auth/session');
      if (data.autenticado && data.usuario) {
        await showAppScreen(data.usuario);
      } else {
        showLoginScreen();
      }
    } catch (_) {
      showLoginScreen();
    }
  }

  async function loadReferenceCatalogs() {
    const [categorias, clientes, productos] = await Promise.all([
      apiFetch('/api/categorias'),
      apiFetch('/api/clientes'),
      apiFetch('/api/productos')
    ]);
    state.categorias = categorias;
    state.clientes = clientes;
    state.productos = productos;
    populateSelects();
  }

  function populateSelects() {
    const catSel = document.getElementById('prodCategoriaSelect');
    catSel.innerHTML = state.categorias
      .map((c) => `<option value="${c.id_categoria}">${escapeHtml(c.nombre)}</option>`)
      .join('');

    const clientOptions = state.clientes.length
      ? state.clientes
          .map(
            (c) =>
              `<option value="${c.id_cliente}">${escapeHtml(c.nombre)} ${escapeHtml(c.apellido)} (C.I. ${escapeHtml(c.ci)})</option>`
          )
          .join('')
      : '<option value="">Registre un cliente primero</option>';

    document.getElementById('ordClienteSelect').innerHTML = clientOptions;
    document.getElementById('venClienteSelect').innerHTML = clientOptions;

    const prodSel = document.getElementById('venProductoSelect');
    prodSel.innerHTML = state.productos
      .map((p) => {
        const agotado = Number(p.stock_actual) <= 0 ? ' — [SIN STOCK: 0]' : ` — Stock: ${p.stock_actual}`;
        return `<option value="${p.id_producto}" data-precio="${p.precio_venta}" data-stock="${p.stock_actual}">
          ${escapeHtml(p.nombre)} (${formatGs(p.precio_venta)}${agotado})
        </option>`;
      })
      .join('');

    updateVentaSubtotal();
  }

  function updateVentaSubtotal() {
    const prodSel = document.getElementById('venProductoSelect');
    const cantInput = document.getElementById('venCantidad');
    const badge = document.getElementById('ventaSubtotalBadge');
    const selectedOpt = prodSel.options[prodSel.selectedIndex];
    if (!selectedOpt) {
      badge.textContent = 'Total: Gs. 0';
      return;
    }
    const precio = Number(selectedOpt.getAttribute('data-precio') || 0);
    const stock = Number(selectedOpt.getAttribute('data-stock') || 0);
    const cant = Math.max(1, Number(cantInput.value || 1));
    badge.textContent = `Total: ${formatGs(precio * cant)}`;
    badge.className = cant > stock ? 'badge badge-reponer' : 'badge badge-listo';
  }

  async function navigateTo(section) {
    state.currentSection = section;
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.section === section);
    });
    document.querySelectorAll('.module-section').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `sec-${section}`);
    });

    const meta = SECTION_META[section] || SECTION_META.dashboard;
    document.getElementById('pageTitle').textContent = meta.title;
    document.getElementById('pageSubtitle').textContent = meta.subtitle;

    if (section === 'dashboard') await refreshDashboard();
    if (section === 'clientes') await refreshClientes();
    if (section === 'ordenes') await refreshOrdenes();
    if (section === 'inventario') await refreshInventario();
    if (section === 'ventas') await refreshVentasYPagos();
    if (section === 'reportes') await refreshReportes();
  }

  // --- 1. DASHBOARD ---
  async function refreshDashboard() {
    const d = await apiFetch('/api/dashboard');

    document.getElementById('kpiEnReparacion').textContent = d.en_reparacion;
    const recibidos = Number(d.recibidos || 0);
    document.getElementById('kpiEnReparacionSub').textContent =
      recibidos > 0
        ? `${d.en_reparacion - recibidos} en reparación · ${recibidos} recibido(s)`
        : 'Equipos activos en reparación';
    document.getElementById('kpiListos').textContent = d.listos_entrega;
    document.getElementById('kpiAlertas').textContent = d.alertas_reponer;
    document.getElementById('kpiIngresosMes').textContent = formatGs(d.ingresos_mes);

    const bellBadge = document.getElementById('bellBadge');
    if (d.alertas_reponer > 0) {
      bellBadge.textContent = d.alertas_reponer;
      bellBadge.classList.remove('hidden');
    } else {
      bellBadge.classList.add('hidden');
    }

    const tbody = document.getElementById('dashOrdenesBody');
    const recientes = d.ordenes_recientes || [];
    if (!recientes.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:#94a3b8;">No hay órdenes registradas.</td></tr>';
    } else {
      tbody.innerHTML = recientes
        .map(
          (o) => `
          <tr>
            <td style="font-weight:600;">${escapeHtml(o.cliente || `${o.cliente_nombre || ''} ${o.cliente_apellido || ''}`)}</td>
            <td>${escapeHtml(o.marca)} ${escapeHtml(o.modelo)}</td>
            <td>${escapeHtml(o.falla_reportada)}</td>
            <td>${renderEstadoBadge(o.estado)}</td>
            <td>${renderGarantiaInfo(o.fecha_fin_garantia, o.estado)}</td>
          </tr>
        `
        )
        .join('');
    }

    const alertContainer = document.getElementById('dashAlertasList');
    const alertas = d.productos_bajo_stock || [];
    if (!alertas.length) {
      alertContainer.innerHTML =
        '<div style="padding:1rem; text-align:center; color:#6ee7b7; font-size:0.86rem;">Todo el stock se encuentra por encima del nivel mínimo.</div>';
    } else {
      alertContainer.innerHTML = alertas
        .map(
          (p) => `
          <div class="alert-item">
            <div>
              <div style="font-weight:600; font-size:0.88rem; color:#f1f5f9;">${escapeHtml(p.nombre)} (${p.stock_actual})</div>
              <div style="font-size:0.74rem; color:#94a3b8;">Mínimo requerido: ${p.stock_minimo}</div>
            </div>
            <button class="badge badge-reponer" style="cursor:pointer;" onclick="window.mgApp.editProductoFromAlert(${p.id_producto})">
              Reponer
            </button>
          </div>
        `
        )
        .join('');
    }
  }

  // --- 2. CLIENTES ---
  async function refreshClientes(searchQuery) {
    const q = searchQuery !== undefined ? searchQuery : document.getElementById('searchClientesInput').value;
    const clientes = await apiFetch(`/api/clientes?q=${encodeURIComponent(q || '')}`);
    if (!q) {
      state.clientes = clientes;
      populateSelects();
    }

    const tbody = document.getElementById('clientesTableBody');
    if (!clientes.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#94a3b8;">No se encontraron clientes.</td></tr>';
      return;
    }

    tbody.innerHTML = clientes
      .map(
        (c) => `
        <tr>
          <td style="font-weight:600;">${escapeHtml(c.nombre)} ${escapeHtml(c.apellido)}</td>
          <td><span style="font-family:monospace; color:#cbd5e1;">${escapeHtml(c.ci)}</span></td>
          <td>
            <a href="${formatWhatsappUrl(c.telefono_whatsapp)}" target="_blank" rel="noopener"
               style="color:#34d399; text-decoration:none; font-weight:500;">
              📱 ${escapeHtml(c.telefono_whatsapp)}
            </a>
          </td>
          <td>${c.total_ordenes} orden(es)</td>
          <td style="font-weight:700; color:#e9d5ff;">${formatGs(c.monto_invertido)}</td>
          <td>
            <div style="display:flex; gap:0.4rem;">
              <button class="btn btn-purple btn-sm" onclick="window.mgApp.verHistorialCliente(${c.id_cliente})">Historial</button>
              <button class="btn btn-ghost btn-sm" onclick="window.mgApp.startEditCliente(${c.id_cliente})">Editar</button>
            </div>
          </td>
        </tr>
      `
      )
      .join('');
  }

  function startEditCliente(idCliente) {
    const cli = state.clientes.find((c) => c.id_cliente === idCliente);
    if (!cli) return;
    document.getElementById('cliId').value = cli.id_cliente;
    document.getElementById('cliNombre').value = cli.nombre;
    document.getElementById('cliApellido').value = cli.apellido;
    document.getElementById('cliCi').value = cli.ci;
    document.getElementById('cliWhatsapp').value = cli.telefono_whatsapp;
    document.getElementById('clienteFormTitle').textContent = `Editando Cliente: ${cli.nombre} ${cli.apellido}`;
    document.getElementById('btnSubmitCliente').textContent = 'Actualizar Cliente';
    document.getElementById('btnCancelEditCliente').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetClienteForm() {
    document.getElementById('clienteForm').reset();
    document.getElementById('cliId').value = '';
    document.getElementById('clienteFormTitle').textContent = 'Registrar Nuevo Cliente';
    document.getElementById('btnSubmitCliente').textContent = 'Guardar Cliente';
    document.getElementById('btnCancelEditCliente').classList.add('hidden');
  }

  async function verHistorialCliente(idCliente) {
    try {
      const data = await apiFetch(`/api/clientes/${idCliente}/historial`);
      const cli = data.cliente || state.clientes.find((c) => c.id_cliente === idCliente) || {};
      const ordenes = data.ordenes || [];
      const ventas = data.ventas || [];
      const totalInv = data.total_invertido ?? cli.monto_invertido ?? 0;

      const ordRows = ordenes.length
        ? ordenes
            .map(
              (o) => `
              <tr>
                <td>#${o.id_orden}</td>
                <td>${escapeHtml(o.marca)} ${escapeHtml(o.modelo)}</td>
                <td>${escapeHtml(o.falla_reportada)}</td>
                <td>${renderEstadoBadge(o.estado)}</td>
                <td>${formatGs(o.presupuesto)}</td>
                <td>${o.fecha_fin_garantia ? String(o.fecha_fin_garantia).slice(0, 10) : '—'}</td>
              </tr>
            `
            )
            .join('')
        : '<tr><td colspan="6" style="text-align:center; color:#94a3b8;">Sin órdenes de reparación.</td></tr>';

      const venRows = ventas.length
        ? ventas
            .map(
              (v) => `
              <tr>
                <td>${escapeHtml(v.numero_comprobante || 'Venta #' + v.id_venta)}</td>
                <td>${formatDate(v.fecha_venta)}</td>
                <td>${escapeHtml(v.metodo_pago || 'Confirmada')}</td>
                <td style="font-weight:700;">${formatGs(v.total)}</td>
              </tr>
            `
            )
            .join('')
        : '<tr><td colspan="4" style="text-align:center; color:#94a3b8;">Sin compras directas de accesorios.</td></tr>';

      openModal(
        `Ficha e Historial — ${cli.nombre || ''} ${cli.apellido || ''}`,
        `
          <div style="display:flex; flex-wrap:wrap; justify-content:space-between; gap:1rem; background:rgba(15,23,42,0.7); padding:0.9rem 1rem; border-radius:10px; margin-bottom:1rem;">
            <div>
              <div style="font-size:0.78rem; color:#94a3b8;">Cédula de Identidad</div>
              <div style="font-weight:700;">${escapeHtml(cli.ci || '')}</div>
            </div>
            <div>
              <div style="font-size:0.78rem; color:#94a3b8;">WhatsApp</div>
              <div style="font-weight:700; color:#34d399;">${escapeHtml(cli.telefono_whatsapp || '')}</div>
            </div>
            <div>
              <div style="font-size:0.78rem; color:#94a3b8;">Total Invertido Confirmado</div>
              <div style="font-weight:800; color:#c084fc; font-size:1.05rem;">${formatGs(totalInv)}</div>
            </div>
          </div>

          <h4 style="font-size:0.9rem; font-weight:700; margin-bottom:0.5rem; color:#67e8f9;">Órdenes de Reparación (${ordenes.length})</h4>
          <div class="table-wrap" style="margin-bottom:1.1rem;">
            <table class="mg-table">
              <thead><tr><th>#</th><th>Equipo</th><th>Falla</th><th>Estado</th><th>Presupuesto</th><th>Fin Garantía</th></tr></thead>
              <tbody>${ordRows}</tbody>
            </table>
          </div>

          <h4 style="font-size:0.9rem; font-weight:700; margin-bottom:0.5rem; color:#6ee7b7;">Compras de Accesorios (${ventas.length})</h4>
          <div class="table-wrap">
            <table class="mg-table">
              <thead><tr><th>Comprobante</th><th>Fecha</th><th>Método</th><th>Monto</th></tr></thead>
              <tbody>${venRows}</tbody>
            </table>
          </div>
        `
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // --- 3. ÓRDENES DE REPARACIÓN Y GARANTÍAS ---
  async function refreshOrdenes() {
    const q = document.getElementById('searchOrdenesInput').value || '';
    const params = new URLSearchParams();
    if (state.filtroOrdenEstado) params.set('estado', state.filtroOrdenEstado);
    if (q) params.set('q', q);

    const ordenes = await apiFetch(`/api/ordenes?${params.toString()}`);
    state.ordenes = ordenes;

    const tbody = document.getElementById('ordenesTableBody');
    if (!ordenes.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:#94a3b8;">No existen órdenes con el filtro actual.</td></tr>';
      return;
    }

    tbody.innerHTML = ordenes
      .map((o) => {
        const repuestosHtml =
          Array.isArray(o.repuestos) && o.repuestos.length
            ? `<div style="font-size:0.73rem; color:#67e8f9; margin-top:3px;">🔧 ${o.repuestos
                .map((r) => `${r.cantidad}x ${escapeHtml(r.nombre)}`)
                .join(', ')}</div>`
            : '';

        const pagoHtml = o.pagado
          ? `<span class="badge badge-ok" title="${escapeHtml(o.metodo_pago || '')}">Pagado</span>`
          : `<button class="btn btn-green btn-sm" onclick="window.mgApp.openCobrarOrdenModal(${o.id_orden})">Cobrar</button>`;

        return `
          <tr>
            <td style="font-weight:700; color:#94a3b8;">#${o.id_orden}</td>
            <td>
              <div style="font-weight:600;">${escapeHtml(o.cliente_nombre)} ${escapeHtml(o.cliente_apellido)}</div>
              <div style="font-size:0.73rem; color:#94a3b8;">C.I. ${escapeHtml(o.cliente_ci)}</div>
            </td>
            <td>${escapeHtml(o.marca)} ${escapeHtml(o.modelo)}</td>
            <td>
              <div>${escapeHtml(o.falla_reportada)}</div>
              ${repuestosHtml}
            </td>
            <td style="font-weight:700;">${formatGs(o.presupuesto)}</td>
            <td>
              <select class="mg-select" style="padding:0.35rem 0.55rem; font-size:0.8rem; min-width:138px;"
                      onchange="window.mgApp.cambiarEstadoOrden(${o.id_orden}, this.value)">
                ${['Recibido', 'En reparación', 'Listo', 'Entregado']
                  .map(
                    (est) =>
                      `<option value="${est}" ${o.estado === est ? 'selected' : ''}>${est}</option>`
                  )
                  .join('')}
              </select>
            </td>
            <td>${renderGarantiaInfo(o.fecha_fin_garantia, o.estado)}</td>
            <td>
              <div style="display:flex; flex-wrap:wrap; gap:0.35rem; align-items:center;">
                ${pagoHtml}
                <button class="btn btn-purple btn-sm" title="Asignar repuesto del stock" onclick="window.mgApp.openAsignarRepuestoModal(${o.id_orden})">+ Repuesto</button>
                <button class="btn btn-ghost btn-sm" title="Emitir comprobante" onclick="window.mgApp.verComprobanteOrden(${o.id_orden})">Recibo</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  async function cambiarEstadoOrden(idOrden, nuevoEstado) {
    try {
      const res = await apiFetch(`/api/ordenes/${idOrden}`, {
        method: 'PUT',
        body: JSON.stringify({ estado: nuevoEstado })
      });
      showToast(res.mensaje, 'success');
      await refreshOrdenes();
    } catch (err) {
      showToast(err.message, 'error');
      await refreshOrdenes();
    }
  }

  function openAsignarRepuestoModal(idOrden) {
    const repuestosDisponibles = state.productos.filter((p) => p.categoria_nombre === 'Repuesto' || p.id_categoria === 1);
    const options = (repuestosDisponibles.length ? repuestosDisponibles : state.productos)
      .map(
        (p) =>
          `<option value="${p.id_producto}">${escapeHtml(p.nombre)} — Stock actual: ${p.stock_actual} (${formatGs(p.precio_venta)})</option>`
      )
      .join('');

    openModal(
      `Asignar Repuesto del Stock — Orden #${idOrden}`,
      `
        <form id="modalRepuestoForm" style="display:flex; flex-direction:column; gap:1rem; margin-top:0.5rem;">
          <p style="font-size:0.84rem; color:#94a3b8;">
            Al confirmar, se descontará automáticamente el stock en PostgreSQL y se registrará la SALIDA en <code>movimientos_stock</code>.
          </p>
          <div class="field-group">
            <label class="field-label">Repuesto del inventario *</label>
            <select id="modalRepProducto" class="mg-select" required>${options}</select>
          </div>
          <div class="field-group">
            <label class="field-label">Cantidad *</label>
            <input id="modalRepCantidad" type="number" min="1" value="1" class="mg-input" required />
          </div>
          <div style="display:flex; justify-content:flex-end; gap:0.6rem;">
            <button type="submit" class="btn btn-cyan">Asignar y Descontar Stock</button>
          </div>
        </form>
      `
    );

    document.getElementById('modalRepuestoForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const id_producto = Number(document.getElementById('modalRepProducto').value);
        const cantidad = Number(document.getElementById('modalRepCantidad').value);
        const res = await apiFetch(`/api/ordenes/${idOrden}/repuestos`, {
          method: 'POST',
          body: JSON.stringify({ id_producto, cantidad })
        });
        closeModal();
        showToast(res.mensaje, 'success');
        await loadReferenceCatalogs();
        await refreshOrdenes();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function openCobrarOrdenModal(idOrden) {
    const orden = state.ordenes.find((o) => o.id_orden === idOrden);
    if (!orden) return;

    openModal(
      `Cobrar Orden de Reparación #${idOrden}`,
      `
        <form id="modalCobroForm" style="display:flex; flex-direction:column; gap:1rem; margin-top:0.5rem;">
          <div style="background:rgba(15,23,42,0.75); padding:0.9rem; border-radius:10px;">
            <div style="font-size:0.84rem; color:#94a3b8;">Cliente: <strong style="color:#f8fafc;">${escapeHtml(orden.cliente_nombre)} ${escapeHtml(orden.cliente_apellido)} (C.I. ${escapeHtml(orden.cliente_ci)})</strong></div>
            <div style="font-size:0.84rem; color:#94a3b8; margin-top:4px;">Equipo: <strong style="color:#f8fafc;">${escapeHtml(orden.marca)} ${escapeHtml(orden.modelo)} — ${escapeHtml(orden.falla_reportada)}</strong></div>
            <div style="font-size:1.1rem; font-weight:800; color:#34d399; margin-top:8px;">Monto a cobrar: ${formatGs(orden.presupuesto)}</div>
          </div>
          <div class="field-group">
            <label class="field-label">Método de Pago (RN06) *</label>
            <select id="modalCobroMetodo" class="mg-select" required>
              <option value="Efectivo">Efectivo</option>
              <option value="Transferencia bancaria">Transferencia bancaria</option>
            </select>
          </div>
          <label style="display:flex; align-items:center; gap:0.5rem; font-size:0.85rem; color:#e2e8f0; cursor:pointer;">
            <input id="modalCobroEntregar" type="checkbox" checked style="accent-color:#22d3ee; width:16px; height:16px;" />
            <span>Marcar equipo como <strong>Entregado</strong> y activar garantía de 30 días</span>
          </label>
          <div style="display:flex; justify-content:flex-end;">
            <button type="submit" class="btn btn-green">Confirmar Pago y Emitir Comprobante</button>
          </div>
        </form>
      `
    );

    document.getElementById('modalCobroForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const metodo_pago = document.getElementById('modalCobroMetodo').value;
        const marcar_entregado = document.getElementById('modalCobroEntregar').checked;
        const res = await apiFetch('/api/pagos/orden', {
          method: 'POST',
          body: JSON.stringify({
            id_orden: idOrden,
            monto: Number(orden.presupuesto),
            metodo_pago,
            marcar_entregado
          })
        });
        closeModal();
        showToast(res.mensaje, 'success');
        await refreshOrdenes();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function verComprobanteOrden(idOrden) {
    const o = state.ordenes.find((ord) => ord.id_orden === idOrden);
    if (!o) return;
    const nro = o.numero_comprobante || `ORD-INT-${String(o.id_orden).padStart(4, '0')}`;

    openModal(
      'Comprobante Interno de Servicio Técnico',
      `
        <div style="border:1px solid rgba(148,163,184,0.28); border-radius:12px; padding:1.25rem; background:rgba(15,23,42,0.55);">
          <div style="display:flex; justify-content:space-between; border-bottom:1px solid rgba(148,163,184,0.2); padding-bottom:0.85rem; margin-bottom:0.9rem;">
            <div>
              <div style="font-size:1.2rem; font-weight:800; color:#22d3ee;">MG REPARACIONES</div>
              <div style="font-size:0.78rem; color:#94a3b8;">Barrio Santa Elena · Distrito de Liberación, San Pedro</div>
              <div style="font-size:0.76rem; color:#94a3b8;">Responsable Técnico: Milton Gabriel Ruiz Díaz Benítez</div>
            </div>
            <div style="text-align:right;">
              <div style="font-weight:800; font-family:monospace; font-size:0.95rem;">${escapeHtml(nro)}</div>
              <div style="font-size:0.76rem; color:#94a3b8;">Ingreso: ${formatDate(o.fecha_ingreso)}</div>
              <div style="margin-top:4px;">${renderEstadoBadge(o.estado)}</div>
            </div>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem; font-size:0.85rem; margin-bottom:1rem;">
            <div><span style="color:#94a3b8;">Cliente:</span> <strong>${escapeHtml(o.cliente_nombre)} ${escapeHtml(o.cliente_apellido)}</strong></div>
            <div><span style="color:#94a3b8;">C.I.:</span> <strong>${escapeHtml(o.cliente_ci)}</strong></div>
            <div><span style="color:#94a3b8;">WhatsApp:</span> <strong>${escapeHtml(o.telefono_whatsapp || '')}</strong></div>
            <div><span style="color:#94a3b8;">Pago:</span> <strong>${o.pagado ? escapeHtml(o.metodo_pago) + ' (Cancelado)' : 'Pendiente al retirar'}</strong></div>
          </div>

          <table class="mg-table" style="margin-bottom:1rem;">
            <thead><tr><th>Equipo</th><th>Falla / Servicio Técnico</th><th>Presupuesto</th></tr></thead>
            <tbody>
              <tr>
                <td>${escapeHtml(o.marca)} ${escapeHtml(o.modelo)}</td>
                <td>${escapeHtml(o.falla_reportada)}</td>
                <td style="font-weight:800;">${formatGs(o.presupuesto)}</td>
              </tr>
            </tbody>
          </table>

          <div style="font-size:0.78rem; color:#cbd5e1; background:rgba(6,182,212,0.1); border:1px solid rgba(34,211,238,0.3); padding:0.7rem; border-radius:8px;">
            <strong>Garantía Técnica (RN02):</strong> Toda reparación entregada cuenta con <strong>30 días corridos de garantía</strong> sobre el trabajo realizado a partir de la fecha de entrega.
            ${o.fecha_fin_garantia ? `<br/>Vigencia de garantía registrada hasta: <strong>${String(o.fecha_fin_garantia).slice(0, 10)}</strong>.` : ''}
          </div>

          <div class="no-print" style="display:flex; justify-content:flex-end; margin-top:1rem;">
            <button class="btn btn-cyan btn-sm" onclick="window.print()">🖨️ Imprimir / Guardar PDF</button>
          </div>
        </div>
      `
    );
  }

  // --- 4. INVENTARIO ---
  async function refreshInventario() {
    const q = document.getElementById('searchInventarioInput').value || '';
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (state.filtroInvCategoria) params.set('id_categoria', state.filtroInvCategoria);
    if (state.filtroInvAlerta) params.set('alerta', 'true');

    const productos = await apiFetch(`/api/productos?${params.toString()}`);
    if (!q && !state.filtroInvCategoria && !state.filtroInvAlerta) {
      state.productos = productos;
      populateSelects();
    }

    const tbody = document.getElementById('inventarioTableBody');
    if (!productos.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:#94a3b8;">No se encontraron artículos en el inventario.</td></tr>';
      return;
    }

    tbody.innerHTML = productos
      .map(
        (p) => `
        <tr>
          <td style="font-weight:600;">${escapeHtml(p.nombre)}</td>
          <td><span style="color:#94a3b8;">${escapeHtml(p.categoria_nombre)}</span></td>
          <td>${formatGs(p.precio_costo)}</td>
          <td style="font-weight:700;">${formatGs(p.precio_venta)}</td>
          <td style="font-weight:700; ${p.alerta_reponer ? 'color:#f87171;' : 'color:#f8fafc;'}">${p.stock_actual}</td>
          <td>${p.stock_minimo}</td>
          <td>
            ${
              p.alerta_reponer
                ? '<span class="badge badge-reponer">Reponer</span>'
                : '<span class="badge badge-ok">OK</span>'
            }
          </td>
          <td>
            <button class="btn btn-ghost btn-sm" onclick="window.mgApp.startEditProducto(${p.id_producto})">Editar / Stock</button>
          </td>
        </tr>
      `
      )
      .join('');
  }

  function startEditProducto(idProducto) {
    const prod = state.productos.find((p) => p.id_producto === idProducto);
    if (!prod) return;
    document.getElementById('prodId').value = prod.id_producto;
    document.getElementById('prodCategoriaSelect').value = prod.id_categoria;
    document.getElementById('prodNombre').value = prod.nombre;
    document.getElementById('prodCosto').value = prod.precio_costo;
    document.getElementById('prodVenta').value = prod.precio_venta;
    document.getElementById('prodStock').value = prod.stock_actual;
    document.getElementById('prodMinimo').value = prod.stock_minimo;
    document.getElementById('prodFormTitle').textContent = `Editando Artículo: ${prod.nombre}`;
    document.getElementById('btnSubmitProd').textContent = 'Actualizar';
    document.getElementById('btnCancelEditProd').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetProductoForm() {
    document.getElementById('productoForm').reset();
    document.getElementById('prodId').value = '';
    document.getElementById('prodMinimo').value = '2';
    document.getElementById('prodFormTitle').textContent = 'Cargar Repuesto o Accesorio';
    document.getElementById('btnSubmitProd').textContent = 'Guardar';
    document.getElementById('btnCancelEditProd').classList.add('hidden');
  }

  async function editProductoFromAlert(idProducto) {
    await navigateTo('inventario');
    startEditProducto(idProducto);
  }

  async function openLowStockInventory() {
    state.filtroInvCategoria = '';
    state.filtroInvAlerta = true;
    document.querySelectorAll('#invFiltroPills .filter-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.alerta === 'true');
    });
    await navigateTo('inventario');
  }

  async function filterOrdersFromDashboard(estado) {
    state.filtroOrdenEstado = estado;
    document.querySelectorAll('#ordenEstadoPills .filter-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.estado === estado);
    });
    await navigateTo('ordenes');
  }

  async function openMovimientosModal() {
    try {
      const movs = await apiFetch('/api/movimientos');
      const rows = movs.length
        ? movs
            .map(
              (m) => `
              <tr>
                <td>${formatDate(m.fecha_movimiento)}</td>
                <td style="font-weight:600;">${escapeHtml(m.producto_nombre)}</td>
                <td>
                  <span class="badge ${m.tipo_movimiento === 'ENTRADA' ? 'badge-ok' : 'badge-reponer'}">
                    ${m.tipo_movimiento}
                  </span>
                </td>
                <td style="font-weight:700;">${m.cantidad}</td>
                <td style="color:#94a3b8;">${escapeHtml(m.motivo || '')}</td>
              </tr>
            `
            )
            .join('')
        : '<tr><td colspan="5" style="text-align:center;">Sin movimientos registrados.</td></tr>';

      openModal(
        'Trazabilidad de Movimientos de Stock (movimientos_stock)',
        `
          <div class="table-wrap">
            <table class="mg-table">
              <thead><tr><th>Fecha</th><th>Artículo</th><th>Tipo</th><th>Cant.</th><th>Motivo</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        `
      );
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // --- 5. VENTAS Y PAGOS ---
  async function refreshVentasYPagos() {
    await loadReferenceCatalogs();
    const [ordenes, pagos] = await Promise.all([apiFetch('/api/ordenes'), apiFetch('/api/pagos')]);
    state.ordenes = ordenes;
    state.pagos = pagos;

    const pendientes = ordenes.filter((o) => !o.pagado);
    const cobSelect = document.getElementById('cobOrdenSelect');
    if (!pendientes.length) {
      cobSelect.innerHTML = '<option value="">Todas las órdenes están cobradas</option>';
    } else {
      cobSelect.innerHTML = pendientes
        .map(
          (o) =>
            `<option value="${o.id_orden}" data-presupuesto="${o.presupuesto}">#${o.id_orden} — ${escapeHtml(o.cliente_nombre)} ${escapeHtml(o.cliente_apellido)} · ${escapeHtml(o.marca)} ${escapeHtml(o.modelo)} (${formatGs(o.presupuesto)})</option>`
        )
        .join('');
    }

    const tbody = document.getElementById('pagosTableBody');
    if (!pagos.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:#94a3b8;">No existen pagos registrados todavía.</td></tr>';
      return;
    }

    tbody.innerHTML = pagos
      .map(
        (p) => `
        <tr>
          <td style="font-family:monospace; font-weight:700; color:#67e8f9;">${escapeHtml(p.numero_comprobante || '—')}</td>
          <td>${escapeHtml(p.concepto)}</td>
          <td>${escapeHtml(p.cliente || '—')} <span style="color:#64748b; font-size:0.76rem;">(${escapeHtml(p.ci || '')})</span></td>
          <td>
            <span class="badge ${p.metodo_pago === 'Efectivo' ? 'badge-ok' : 'badge-reparacion'}">
              ${escapeHtml(p.metodo_pago)}
            </span>
          </td>
          <td style="font-weight:800; color:#f3e8ff;">${formatGs(p.monto)}</td>
          <td>${formatDate(p.fecha_pago)}</td>
          <td>
            <button class="btn btn-ghost btn-sm" onclick="window.mgApp.verComprobantePago(${p.id_pago})">Imprimir</button>
          </td>
        </tr>
      `
      )
      .join('');
  }

  function verComprobantePago(idPago) {
    const p = state.pagos.find((x) => x.id_pago === idPago);
    if (!p) return;

    const detalleRows =
      Array.isArray(p.detalle_items) && p.detalle_items.length
        ? p.detalle_items
            .map(
              (d) => `
              <tr>
                <td>${escapeHtml(d.nombre)}</td>
                <td>${d.cantidad}</td>
                <td>${formatGs(d.precio_unitario)}</td>
                <td style="font-weight:700;">${formatGs(d.subtotal)}</td>
              </tr>
            `
            )
            .join('')
        : `
          <tr>
            <td>${escapeHtml(p.concepto)}${p.orden_falla ? ' — ' + escapeHtml(p.orden_falla) : ''}</td>
            <td>1</td>
            <td>${formatGs(p.monto)}</td>
            <td style="font-weight:700;">${formatGs(p.monto)}</td>
          </tr>
        `;

    const garantiaStr = p.orden_garantia ? String(p.orden_garantia).slice(0, 10) : null;

    openModal(
      `Comprobante Interno de Pago — ${p.numero_comprobante || ''}`,
      `
        <div style="border:1px solid rgba(148,163,184,0.28); border-radius:12px; padding:1.25rem; background:rgba(15,23,42,0.55);">
          <div style="display:flex; justify-content:space-between; border-bottom:1px solid rgba(148,163,184,0.2); padding-bottom:0.85rem; margin-bottom:0.9rem;">
            <div>
              <div style="font-size:1.2rem; font-weight:800; color:#34d399;">MG REPARACIONES</div>
              <div style="font-size:0.78rem; color:#94a3b8;">Barrio Santa Elena · Liberación, Dpto. de San Pedro</div>
              <div style="font-size:0.75rem; color:#64748b;">Comprobante interno administrativo (Sin conexión electrónica SET/DNIT)</div>
            </div>
            <div style="text-align:right;">
              <div style="font-family:monospace; font-weight:800; font-size:0.98rem;">${escapeHtml(p.numero_comprobante || '')}</div>
              <div style="font-size:0.78rem; color:#94a3b8;">Fecha: ${formatDate(p.fecha_pago)}</div>
              <div style="font-size:0.78rem; color:#67e8f9; font-weight:600;">${escapeHtml(p.metodo_pago)}</div>
            </div>
          </div>

          <div style="font-size:0.86rem; margin-bottom:0.95rem;">
            <span style="color:#94a3b8;">Cliente:</span> <strong>${escapeHtml(p.cliente || '')}</strong>
            &nbsp;·&nbsp; <span style="color:#94a3b8;">C.I.:</span> <strong>${escapeHtml(p.ci || '')}</strong>
          </div>

          <table class="mg-table" style="margin-bottom:1rem;">
            <thead><tr><th>Descripción</th><th>Cant.</th><th>Unitario</th><th>Subtotal</th></tr></thead>
            <tbody>${detalleRows}</tbody>
          </table>

          <div style="display:flex; justify-content:space-between; align-items:center; padding-top:0.75rem; border-top:1px solid rgba(148,163,184,0.2);">
            <div style="font-size:0.8rem; color:#94a3b8;">
              ${garantiaStr ? `Garantía activa por 30 días hasta: <strong>${escapeHtml(garantiaStr)}</strong>` : 'Gracias por su preferencia — MG System'}
            </div>
            <div style="font-size:1.2rem; font-weight:800; color:#34d399;">TOTAL: ${formatGs(p.monto)}</div>
          </div>

          <div class="no-print" style="display:flex; justify-content:flex-end; margin-top:1rem;">
            <button class="btn btn-cyan btn-sm" onclick="window.print()">🖨️ Imprimir Comprobante</button>
          </div>
        </div>
      `
    );
  }

  // --- 6. REPORTES CON GRÁFICOS INTERACTIVOS ---
  async function refreshReportes() {
    const mes = document.getElementById('repMesInput').value || '';
    const desde = document.getElementById('repDesdeInput').value || '';
    const hasta = document.getElementById('repHastaInput').value || '';

    const params = new URLSearchParams();
    if (mes) params.set('mes', mes);
    if (desde) params.set('desde', desde);
    if (hasta) params.set('hasta', hasta);

    const data = await apiFetch(`/api/reportes?${params.toString()}`);
    const ingresos_mensuales = data.ingresos_mensuales || [];
    const fallas_frecuentes = data.fallas_frecuentes || [];

    if ((mes || desde || hasta) && ingresos_mensuales.length === 0 && fallas_frecuentes.length === 0) {
      showToast('No existen registros para el período seleccionado', 'warning');
    }

    const totGen = ingresos_mensuales.reduce((s, r) => s + Number(r.total_cobrado ?? r.total ?? 0), 0);
    const totRep = ingresos_mensuales.reduce((s, r) => s + Number(r.total_reparaciones ?? 0), 0);
    const totVen = ingresos_mensuales.reduce((s, r) => s + Number(r.total_ventas ?? 0), 0);
    const totEfe = ingresos_mensuales.reduce((s, r) => s + Number(r.total_efectivo ?? 0), 0);
    const totTra = ingresos_mensuales.reduce((s, r) => s + Number(r.total_transferencia ?? 0), 0);

    document.getElementById('repTotalGeneral').textContent = formatGs(totGen);
    document.getElementById('repTotalReparaciones').textContent = formatGs(totRep);
    document.getElementById('repTotalVentas').textContent = formatGs(totVen);
    document.getElementById('repMetodosResumen').innerHTML = `
      <div style="color:#6ee7b7;">Efectivo: ${formatGs(totEfe)}</div>
      <div style="color:#67e8f9; margin-top:2px;">Transf.: ${formatGs(totTra)}</div>
    `;

    const ingBody = document.getElementById('repIngresosBody');
    const ingChart = document.getElementById('repIngresosChart');
    if (!ingresos_mensuales.length) {
      ingBody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:#94a3b8;">No existen registros para el período seleccionado.</td></tr>';
      ingChart.innerHTML = '<div style="text-align:center; color:#94a3b8; padding:2.5rem 1rem; font-size:0.86rem;">Sin datos suficientes para graficar en este período.</div>';
    } else {
      ingBody.innerHTML = ingresos_mensuales
        .map(
          (r) => `
          <tr>
            <td style="font-weight:700; font-family:monospace;">${escapeHtml(r.mes)}</td>
            <td>${r.operaciones}</td>
            <td>${formatGs(r.total_reparaciones)}</td>
            <td>${formatGs(r.total_ventas)}</td>
            <td style="font-weight:800; color:#e9d5ff;">${formatGs(r.total_cobrado ?? r.total)}</td>
          </tr>
        `
        )
        .join('');
      ingChart.innerHTML = buildMonthlyBarChartSvg(ingresos_mensuales);
    }

    const fallasContainer = document.getElementById('repFallasContainer');
    const fallasDonut = document.getElementById('repFallasDonut');
    const CHART_COLORS = ['#22d3ee', '#a855f7', '#34d399', '#f43f5e', '#f59e0b', '#38bdf8'];
    if (!fallas_frecuentes.length) {
      fallasDonut.innerHTML = '';
      fallasContainer.innerHTML = '<div style="text-align:center; color:#94a3b8; padding:1rem;">No existen órdenes para el período seleccionado.</div>';
    } else {
      const totalF = fallas_frecuentes.reduce((s, f) => s + Number(f.cantidad), 0);
      fallasDonut.innerHTML = buildFallasDonutSvg(fallas_frecuentes, CHART_COLORS, totalF);
      fallasContainer.innerHTML = fallas_frecuentes
        .map((f, idx) => {
          const color = CHART_COLORS[idx % CHART_COLORS.length];
          const pct = f.porcentaje ?? (totalF > 0 ? Math.round((Number(f.cantidad) / totalF) * 100) : 0);
          return `
            <div>
              <div style="display:flex; justify-content:space-between; font-size:0.84rem;">
                <span style="font-weight:600; display:inline-flex; align-items:center; gap:6px;">
                  <span style="width:9px; height:9px; border-radius:999px; background:${color}; box-shadow:0 0 8px ${color};"></span>
                  ${escapeHtml(f.falla_reportada)}
                </span>
                <span style="color:#cbd5e1;"><strong>${f.cantidad}</strong> equipo(s) · ${pct}%</span>
              </div>
              <div class="bar-track">
                <div class="bar-fill" style="width:${Math.max(8, pct)}%; background:${color}; box-shadow:0 0 10px ${color}66;"></div>
              </div>
            </div>
          `;
        })
        .join('');
    }

    const metChart = document.getElementById('repMetodosChart');
    const sumMet = totEfe + totTra;
    if (sumMet <= 0) {
      metChart.innerHTML = '<div style="color:#94a3b8; font-size:0.82rem;">Sin cobros registrados en el período.</div>';
    } else {
      const pctEfe = Math.round((totEfe / sumMet) * 100);
      const pctTra = 100 - pctEfe;
      metChart.innerHTML = `
        <div style="display:flex; justify-content:space-between; font-size:0.82rem; margin-bottom:0.4rem;">
          <span style="color:#6ee7b7; font-weight:600;">Efectivo (${pctEfe}% · ${formatGs(totEfe)})</span>
          <span style="color:#67e8f9; font-weight:600;">Transferencia (${pctTra}% · ${formatGs(totTra)})</span>
        </div>
        <div style="display:flex; width:100%; height:14px; border-radius:999px; overflow:hidden; background:rgba(15,23,42,0.85); border:1px solid rgba(148,163,184,0.2);">
          <div style="width:${pctEfe}%; background:linear-gradient(90deg,#10b981,#34d399); transition:width 0.35s ease;" title="Efectivo: ${formatGs(totEfe)}"></div>
          <div style="width:${pctTra}%; background:linear-gradient(90deg,#06b6d4,#22d3ee); transition:width 0.35s ease;" title="Transferencia: ${formatGs(totTra)}"></div>
        </div>
      `;
    }
  }

  function buildMonthlyBarChartSvg(rows) {
    const ordered = rows.slice().reverse();
    const W = 520;
    const H = 215;
    const padL = 56;
    const padR = 18;
    const padT = 22;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxVal = Math.max(
      100000,
      ...ordered.map((r) =>
        Math.max(Number(r.total_reparaciones || 0), Number(r.total_ventas || 0), Number(r.total_cobrado ?? r.total ?? 0))
      )
    );

    const gridLines = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
      const y = padT + plotH - ratio * plotH;
      const valK = Math.round((maxVal * ratio) / 1000);
      const lbl = valK >= 1000 ? (valK / 1000).toFixed(1) + 'M' : valK + 'k';
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="3 3" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="11">${lbl}</text>
      `;
    }).join('');

    const slotW = plotW / Math.max(1, ordered.length);
    const barW = Math.min(34, Math.max(14, slotW * 0.24));

    const bars = ordered.map((r, i) => {
      const cx = padL + slotW * i + slotW / 2;
      const repVal = Number(r.total_reparaciones || 0);
      const venVal = Number(r.total_ventas || 0);
      const totVal = Number(r.total_cobrado ?? r.total ?? 0);
      const hRep = (repVal / maxVal) * plotH;
      const hVen = (venVal / maxVal) * plotH;
      const yRep = padT + plotH - hRep;
      const yVen = padT + plotH - hVen;
      return `
        <g>
          <rect x="${(cx - barW - 3).toFixed(1)}" y="${yRep.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, hRep).toFixed(1)}" rx="5" fill="url(#gradCyan)">
            <title>${escapeHtml(r.mes)} · Reparaciones: ${formatGs(repVal)}</title>
          </rect>
          <rect x="${(cx + 3).toFixed(1)}" y="${yVen.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, hVen).toFixed(1)}" rx="5" fill="url(#gradGreen)">
            <title>${escapeHtml(r.mes)} · Ventas: ${formatGs(venVal)}</title>
          </rect>
          <text x="${cx.toFixed(1)}" y="${Math.min(yRep, yVen) - 6}" text-anchor="middle" fill="#e9d5ff" font-size="11" font-weight="700">${formatGs(totVal)}</text>
          <text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="#cbd5e1" font-size="12" font-weight="600">${escapeHtml(r.mes)}</text>
        </g>
      `;
    }).join('');

    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;">
        <defs>
          <linearGradient id="gradCyan" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#22d3ee" />
            <stop offset="100%" stop-color="#0891b2" stop-opacity="0.7" />
          </linearGradient>
          <linearGradient id="gradGreen" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#34d399" />
            <stop offset="100%" stop-color="#059669" stop-opacity="0.7" />
          </linearGradient>
        </defs>
        ${gridLines}
        ${bars}
      </svg>
    `;
  }

  function buildFallasDonutSvg(fallas, colors, total) {
    const R = 56;
    const C = 2 * Math.PI * R;
    let offset = 0;

    const segments = fallas.map((f, idx) => {
      const frac = total > 0 ? Number(f.cantidad) / total : 0;
      const dash = frac * C;
      const color = colors[idx % colors.length];
      const seg = `
        <circle cx="76" cy="76" r="${R}" fill="none" stroke="${color}" stroke-width="18"
          stroke-dasharray="${dash.toFixed(2)} ${(C - dash).toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 76 76)">
          <title>${escapeHtml(f.falla_reportada)}: ${f.cantidad}</title>
        </circle>
      `;
      offset += dash;
      return seg;
    }).join('');

    return `
      <svg viewBox="0 0 152 152" width="152" height="152" style="flex-shrink:0;">
        <circle cx="76" cy="76" r="${R}" fill="none" stroke="rgba(15,23,42,0.85)" stroke-width="18" />
        ${segments}
        <text x="76" y="72" text-anchor="middle" fill="#f8fafc" font-size="22" font-weight="800">${total}</text>
        <text x="76" y="90" text-anchor="middle" fill="#94a3b8" font-size="11">Equipos</text>
      </svg>
    `;
  }

  function openModal(title, htmlContent) {
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalContent').innerHTML = htmlContent;
    document.getElementById('modalBackdrop').classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('modalBackdrop').classList.add('hidden');
    document.getElementById('modalContent').innerHTML = '';
  }

  function bindEvents() {
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('loginError');
      errBox.classList.add('hidden');
      try {
        const nombre_usuario = document.getElementById('loginUser').value;
        const password = document.getElementById('loginPass').value;
        const data = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ nombre_usuario, password })
        });
        showToast('Bienvenido a MG System', 'success');
        await showAppScreen(data.usuario);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });

    document.getElementById('btnLogout').addEventListener('click', async () => {
      await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      showToast('Sesión cerrada correctamente');
      showLoginScreen();
    });

    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => navigateTo(btn.dataset.section));
    });

    document.getElementById('btnBellAlerts').addEventListener('click', openLowStockInventory);

    document.getElementById('globalSearchInput').addEventListener('keydown', async (e) => {
      if (e.key === 'Enter') {
        const val = e.target.value.trim();
        if (!val) return;
        document.getElementById('searchOrdenesInput').value = val;
        await navigateTo('ordenes');
      }
    });

    document.getElementById('clienteForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const id = document.getElementById('cliId').value;
        const payload = {
          nombre: document.getElementById('cliNombre').value,
          apellido: document.getElementById('cliApellido').value,
          ci: document.getElementById('cliCi').value,
          telefono_whatsapp: document.getElementById('cliWhatsapp').value
        };
        const res = await apiFetch(id ? `/api/clientes/${id}` : '/api/clientes', {
          method: id ? 'PUT' : 'POST',
          body: JSON.stringify(payload)
        });
        showToast(res.mensaje, 'success');
        resetClienteForm();
        await refreshClientes('');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('btnCancelEditCliente').addEventListener('click', resetClienteForm);
    document.getElementById('searchClientesInput').addEventListener('input', (e) => {
      refreshClientes(e.target.value);
    });

    document.getElementById('ordenForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const payload = {
          id_cliente: Number(document.getElementById('ordClienteSelect').value),
          marca: document.getElementById('ordMarca').value,
          modelo: document.getElementById('ordModelo').value,
          falla_reportada: document.getElementById('ordFalla').value,
          presupuesto: Number(document.getElementById('ordPresupuesto').value)
        };
        const res = await apiFetch('/api/ordenes', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        showToast(res.mensaje, 'success');
        document.getElementById('ordMarca').value = '';
        document.getElementById('ordModelo').value = '';
        document.getElementById('ordFalla').value = '';
        document.getElementById('ordPresupuesto').value = '';
        await refreshOrdenes();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.querySelectorAll('#ordenEstadoPills .filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filtroOrdenEstado = btn.dataset.estado;
        document.querySelectorAll('#ordenEstadoPills .filter-pill').forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
        refreshOrdenes();
      });
    });

    document.getElementById('searchOrdenesInput').addEventListener('input', refreshOrdenes);

    document.getElementById('productoForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const id = document.getElementById('prodId').value;
        const payload = {
          id_categoria: Number(document.getElementById('prodCategoriaSelect').value),
          nombre: document.getElementById('prodNombre').value,
          precio_costo: Number(document.getElementById('prodCosto').value),
          precio_venta: Number(document.getElementById('prodVenta').value),
          stock_actual: Number(document.getElementById('prodStock').value),
          stock_minimo: Number(document.getElementById('prodMinimo').value)
        };
        const res = await apiFetch(id ? `/api/productos/${id}` : '/api/productos', {
          method: id ? 'PUT' : 'POST',
          body: JSON.stringify(payload)
        });
        showToast(res.mensaje, 'success');
        resetProductoForm();
        await refreshInventario();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('btnCancelEditProd').addEventListener('click', resetProductoForm);
    document.getElementById('btnVerMovimientos').addEventListener('click', openMovimientosModal);
    document.getElementById('searchInventarioInput').addEventListener('input', refreshInventario);

    document.querySelectorAll('#invFiltroPills .filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filtroInvCategoria = btn.dataset.cat;
        state.filtroInvAlerta = btn.dataset.alerta === 'true';
        document.querySelectorAll('#invFiltroPills .filter-pill').forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
        refreshInventario();
      });
    });

    document.getElementById('venProductoSelect').addEventListener('change', updateVentaSubtotal);
    document.getElementById('venCantidad').addEventListener('input', updateVentaSubtotal);

    document.getElementById('ventaForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const payload = {
          id_cliente: Number(document.getElementById('venClienteSelect').value),
          id_producto: Number(document.getElementById('venProductoSelect').value),
          cantidad: Number(document.getElementById('venCantidad').value),
          metodo_pago: document.getElementById('venMetodoSelect').value
        };
        const res = await apiFetch('/api/ventas', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        showToast(res.mensaje, 'success');
        if (res.alerta_reponer && res.producto_nombre) {
          showToast(`Alerta Reponer activada para: ${res.producto_nombre}`, 'warning');
        }
        document.getElementById('venCantidad').value = '1';
        await refreshVentasYPagos();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('cobroOrdenForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const sel = document.getElementById('cobOrdenSelect');
      const idOrden = Number(sel.value);
      if (!idOrden) {
        showToast('No hay órdenes pendientes seleccionadas.', 'warning');
        return;
      }
      const opt = sel.options[sel.selectedIndex];
      const monto = Number(opt ? opt.getAttribute('data-presupuesto') : 0);
      try {
        const metodo_pago = document.getElementById('cobMetodoSelect').value;
        const marcar_entregado = document.getElementById('cobMarcarEntregado').checked;
        const res = await apiFetch('/api/pagos/orden', {
          method: 'POST',
          body: JSON.stringify({ id_orden: idOrden, monto, metodo_pago, marcar_entregado })
        });
        showToast(res.mensaje, 'success');
        await refreshVentasYPagos();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('btnFiltrarReportes').addEventListener('click', refreshReportes);
    document.getElementById('btnLimpiarReportes').addEventListener('click', () => {
      document.getElementById('repMesInput').value = '';
      document.getElementById('repDesdeInput').value = '';
      document.getElementById('repHastaInput').value = '';
      refreshReportes();
    });

    document.getElementById('btnCloseModal').addEventListener('click', closeModal);
    document.getElementById('modalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modalBackdrop') closeModal();
    });
  }

  window.mgApp = {
    navigateTo,
    startEditCliente,
    verHistorialCliente,
    cambiarEstadoOrden,
    openAsignarRepuestoModal,
    openCobrarOrdenModal,
    verComprobanteOrden,
    startEditProducto,
    editProductoFromAlert,
    openLowStockInventory,
    filterOrdersFromDashboard,
    verComprobantePago
  };

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    checkSession();
  });
})();
