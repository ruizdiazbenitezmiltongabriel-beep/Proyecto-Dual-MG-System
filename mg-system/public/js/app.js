const gs = (n) => 'Gs. ' + Number(n || 0).toLocaleString('es-PY');

function showToast(msg, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `fixed top-4 right-4 z-50 px-4 py-2.5 rounded-lg glass-panel text-sm font-medium ${
    isError ? 'border-red-500 text-red-300' : 'border-cyan-400 text-cyan-200'
  }`;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3200);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Error en la operación');
  return data;
}

// Verificar sesión al cargar
async function checkSession() {
  const data = await api('/api/auth/session');
  if (data.autenticado) {
    document.getElementById('loginView').classList.add('hidden');
    document.getElementById('appView').classList.remove('hidden');
    document.getElementById('adminName').textContent = data.usuario.nombre_completo;
    cargarTodo();
  }
}

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('loginError');
  errEl.classList.add('hidden');
  try {
    await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        nombre_usuario: document.getElementById('loginUser').value,
        password: document.getElementById('loginPass').value,
      }),
    });
    checkSession();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' });
  location.reload();
});

// Navegación entre secciones
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('nav-active'));
    btn.classList.add('nav-active');
    document.querySelectorAll('.app-section').forEach((s) => s.classList.add('hidden'));
    document.getElementById('sec-' + btn.dataset.section).classList.remove('hidden');
    cargarTodo();
  });
});

async function cargarDashboard() {
  const d = await api('/api/dashboard');
  document.getElementById('kpiReparacion').textContent = d.en_reparacion;
  document.getElementById('kpiListos').textContent = d.listos_entrega;
  document.getElementById('kpiAlertas').textContent = d.alertas_reponer;
  document.getElementById('kpiIngresos').textContent = gs(d.ingresos_mes);

  document.getElementById('dashOrdenesBody').innerHTML = d.ordenes_recientes
    .map(
      (o) => `<tr>
        <td class="py-2">${o.cliente}</td>
        <td>${o.marca} ${o.modelo}</td>
        <td>${o.falla_reportada}</td>
        <td><span class="px-2 py-0.5 rounded-full text-xs border border-cyan-400/50">${o.estado}</span></td>
        <td>${o.fecha_fin_garantia ? 'Hasta ' + o.fecha_fin_garantia.slice(0, 10) : '-'}</td>
      </tr>`
    )
    .join('');

  document.getElementById('dashAlertasList').innerHTML =
    d.productos_bajo_stock.length === 0
      ? '<p class="text-gray-400">Sin alertas de reposición.</p>'
      : d.productos_bajo_stock
          .map(
            (p) => `<div class="flex items-center justify-between py-1.5 border-b border-white/10">
              <span>${p.nombre} (${p.stock_actual})</span>
              <span class="px-2.5 py-0.5 rounded-full text-xs bg-red-600/30 border border-red-500 text-red-300">Reponer</span>
            </div>`
          )
          .join('');
}

async function cargarClientes() {
  const clientes = await api('/api/clientes');
  document.getElementById('clientesBody').innerHTML = clientes
    .map(
      (c) => `<tr>
        <td class="py-2">${c.nombre} ${c.apellido}</td>
        <td>${c.ci}</td>
        <td>${c.telefono_whatsapp}</td>
        <td>${c.total_ordenes}</td>
        <td>${gs(c.monto_invertido)}</td>
      </tr>`
    )
    .join('');

  const opts = clientes
    .map((c) => `<option value="${c.id_cliente}">${c.nombre} ${c.apellido} (C.I. ${c.ci})</option>`)
    .join('');
  document.getElementById('ordCliente').innerHTML = opts;
  document.getElementById('venCliente').innerHTML = opts;
}

async function cargarOrdenes() {
  const ordenes = await api('/api/ordenes');
  document.getElementById('ordenesBody').innerHTML = ordenes
    .map(
      (o) => `<tr>
        <td class="py-2">#${o.id_orden}</td>
        <td>${o.cliente_nombre} ${o.cliente_apellido}</td>
        <td>${o.marca} ${o.modelo}</td>
        <td>${o.falla_reportada}</td>
        <td>${gs(o.presupuesto)}</td>
        <td>
          <select onchange="cambiarEstado(${o.id_orden}, this.value)" class="px-2 py-1 rounded bg-black/60 border border-white/20 text-xs">
            ${['Recibido', 'En reparación', 'Listo', 'Entregado']
              .map((e) => `<option value="${e}" ${o.estado === e ? 'selected' : ''}>${e}</option>`)
              .join('')}
          </select>
        </td>
        <td>${o.fecha_fin_garantia ? o.fecha_fin_garantia.slice(0, 10) : '-'}</td>
      </tr>`
    )
    .join('');
}

window.cambiarEstado = async (id, estado) => {
  try {
    await api(`/api/ordenes/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ estado }),
    });
    showToast(estado === 'Entregado' ? 'Entregado: garantía de 30 días calculada.' : 'Estado actualizado.');
    cargarTodo();
  } catch (err) {
    showToast(err.message, true);
  }
};

async function cargarInventario() {
  const [cats, prods] = await Promise.all([api('/api/categorias'), api('/api/productos')]);
  document.getElementById('prodCat').innerHTML = cats
    .map((c) => `<option value="${c.id_categoria}">${c.nombre}</option>`)
    .join('');

  document.getElementById('inventarioBody').innerHTML = prods
    .map(
      (p) => `<tr>
        <td class="py-2">${p.nombre}</td>
        <td>${p.categoria_nombre}</td>
        <td>${gs(p.precio_venta)}</td>
        <td>${p.stock_actual}</td>
        <td>${p.stock_minimo}</td>
        <td>${
          p.alerta_reponer
            ? '<span class="px-2 py-0.5 rounded-full text-xs bg-red-600/30 border border-red-500 text-red-300">Reponer</span>'
            : '<span class="px-2 py-0.5 rounded-full text-xs bg-green-600/20 border border-green-500 text-green-300">OK</span>'
        }</td>
      </tr>`
    )
    .join('');

  document.getElementById('venProducto').innerHTML = prods
    .map((p) => `<option value="${p.id_producto}">${p.nombre} (Stock: ${p.stock_actual}) - ${gs(p.precio_venta)}</option>`)
    .join('');
}

async function cargarVentasYReportes() {
  const [pagos, reps] = await Promise.all([api('/api/pagos'), api('/api/reportes')]);
  document.getElementById('pagosBody').innerHTML = pagos
    .map(
      (p) => `<tr>
        <td class="py-2">${p.numero_comprobante || '-'}</td>
        <td>${p.concepto}</td>
        <td>${p.cliente || '-'}</td>
        <td>${p.metodo_pago}</td>
        <td>${gs(p.monto)}</td>
        <td>${new Date(p.fecha_pago).toLocaleDateString('es-PY')}</td>
      </tr>`
    )
    .join('');

  document.getElementById('repIngresosBody').innerHTML = reps.ingresos_mensuales
    .map((r) => `<tr><td class="py-2">${r.mes}</td><td>${r.operaciones}</td><td>${gs(r.total)}</td></tr>`)
    .join('');

  document.getElementById('repFallasBody').innerHTML = reps.fallas_frecuentes
    .map((f) => `<tr><td class="py-2">${f.falla_reportada}</td><td>${f.cantidad}</td></tr>`)
    .join('');
}

document.getElementById('clienteForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/clientes', {
      method: 'POST',
      body: JSON.stringify({
        nombre: document.getElementById('cliNombre').value,
        apellido: document.getElementById('cliApellido').value,
        ci: document.getElementById('cliCI').value,
        telefono_whatsapp: document.getElementById('cliTel').value,
      }),
    });
    e.target.reset();
    showToast('Cliente guardado correctamente.');
    cargarTodo();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('ordenForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/ordenes', {
      method: 'POST',
      body: JSON.stringify({
        id_cliente: Number(document.getElementById('ordCliente').value),
        marca: document.getElementById('ordMarca').value,
        modelo: document.getElementById('ordModelo').value,
        falla_reportada: document.getElementById('ordFalla').value,
        presupuesto: Number(document.getElementById('ordPresupuesto').value),
      }),
    });
    e.target.reset();
    showToast('Orden registrada correctamente.');
    cargarTodo();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('productoForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/productos', {
      method: 'POST',
      body: JSON.stringify({
        id_categoria: Number(document.getElementById('prodCat').value),
        nombre: document.getElementById('prodNombre').value,
        precio_costo: Number(document.getElementById('prodCosto').value),
        precio_venta: Number(document.getElementById('prodVenta').value),
        stock_actual: Number(document.getElementById('prodStock').value),
        stock_minimo: Number(document.getElementById('prodMin').value),
      }),
    });
    e.target.reset();
    showToast('Producto guardado correctamente.');
    cargarTodo();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('ventaForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/ventas', {
      method: 'POST',
      body: JSON.stringify({
        id_cliente: Number(document.getElementById('venCliente').value),
        id_producto: Number(document.getElementById('venProducto').value),
        cantidad: Number(document.getElementById('venCantidad').value),
        metodo_pago: document.getElementById('venMetodo').value,
      }),
    });
    showToast('Venta registrada y stock descontado.');
    cargarTodo();
  } catch (err) {
    showToast(err.message, true);
  }
});

async function cargarTodo() {
  try {
    await Promise.all([
      cargarDashboard(),
      cargarClientes(),
      cargarOrdenes(),
      cargarInventario(),
      cargarVentasYReportes(),
    ]);
  } catch (err) {
    showToast(err.message, true);
  }
}

checkSession();
