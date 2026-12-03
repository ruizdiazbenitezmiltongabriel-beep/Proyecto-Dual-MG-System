const pool = require('../config/db');

const METODOS_VALIDOS = ['Efectivo', 'Transferencia bancaria'];

async function listarPagos(req, res, next) {
  try {
    const { rows } = await pool.query(`
      SELECT p.*,
             COALESCE(c1.nombre || ' ' || c1.apellido, c2.nombre || ' ' || c2.apellido) AS cliente,
             COALESCE(c1.ci, c2.ci) AS ci,
             CASE WHEN p.id_orden IS NOT NULL THEN 'Reparación #' || p.id_orden
                  ELSE 'Venta #' || p.id_venta END AS concepto
      FROM pagos p
      LEFT JOIN ordenes_reparacion o ON p.id_orden = o.id_orden
      LEFT JOIN clientes c1 ON o.id_cliente = c1.id_cliente
      LEFT JOIN ventas v ON p.id_venta = v.id_venta
      LEFT JOIN clientes c2 ON v.id_cliente = c2.id_cliente
      ORDER BY p.fecha_pago DESC
    `);
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

// Registra venta directa de accesorios con Consultar Stock y descuento automático (RF02 / RF05 / RN05 / RN06)
async function registrarVenta(req, res, next) {
  const client = await pool.connect();
  try {
    const { id_cliente, id_producto, cantidad, metodo_pago } = req.body;
    const qty = Number(cantidad);

    if (!id_cliente || !id_producto || qty <= 0) {
      return res.status(400).json({ error: 'Seleccione cliente, producto y cantidad válida.' });
    }
    if (!METODOS_VALIDOS.includes(metodo_pago)) {
      return res.status(400).json({
        error: 'Solo se admiten pagos en Efectivo o Transferencia bancaria (RN06).',
      });
    }

    await client.query('BEGIN');

    // Consultar Stock con bloqueo preventivo
    const prodRes = await client.query(
      'SELECT * FROM productos WHERE id_producto = $1 FOR UPDATE',
      [id_producto]
    );
    if (prodRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }

    const producto = prodRes.rows[0];
    if (producto.stock_actual < qty) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Stock insuficiente para completar la operación (disponible: ${producto.stock_actual}) (RN05).`,
      });
    }

    const subtotal = Number(producto.precio_venta) * qty;

    const ventaRes = await client.query(
      `INSERT INTO ventas (id_cliente, total, estado)
       VALUES ($1, $2, 'Confirmada') RETURNING *`,
      [id_cliente, subtotal]
    );
    const venta = ventaRes.rows[0];

    await client.query(
      `INSERT INTO detalle_ventas (id_venta, id_producto, cantidad, precio_unitario, subtotal)
       VALUES ($1, $2, $3, $4, $5)`,
      [venta.id_venta, id_producto, qty, producto.precio_venta, subtotal]
    );

    const updProd = await client.query(
      'UPDATE productos SET stock_actual = stock_actual - $1 WHERE id_producto = $2 RETURNING *',
      [qty, id_producto]
    );

    await client.query(
      `INSERT INTO movimientos_stock (id_producto, tipo_movimiento, cantidad, motivo)
       VALUES ($1, 'SALIDA', $2, $3)`,
      [id_producto, qty, `Venta directa #${venta.id_venta}`]
    );

    const comprobante = `COMP-VEN-${String(venta.id_venta).padStart(4, '0')}`;
    const pagoRes = await client.query(
      `INSERT INTO pagos (id_venta, monto, metodo_pago, numero_comprobante)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [venta.id_venta, subtotal, metodo_pago, comprobante]
    );

    await client.query('COMMIT');

    res.status(201).json({
      mensaje: 'Operación registrada correctamente.',
      venta,
      pago: pagoRes.rows[0],
      alerta_reponer: updProd.rows[0].stock_actual <= updProd.rows[0].stock_minimo,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

// Registra el cobro de una orden de reparación
async function cobrarOrden(req, res, next) {
  try {
    const { id_orden, monto, metodo_pago } = req.body;
    if (!id_orden || Number(monto) < 0) {
      return res.status(400).json({ error: 'Indique orden y monto válido.' });
    }
    if (!METODOS_VALIDOS.includes(metodo_pago)) {
      return res.status(400).json({
        error: 'Solo se admiten pagos en Efectivo o Transferencia bancaria (RN06).',
      });
    }

    const comprobante = `COMP-ORD-${String(id_orden).padStart(4, '0')}`;
    const { rows } = await pool.query(
      `INSERT INTO pagos (id_orden, monto, metodo_pago, numero_comprobante)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [id_orden, Number(monto), metodo_pago, comprobante]
    );

    res.status(201).json({ mensaje: 'Cobro de reparación registrado correctamente.', pago: rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = { listarPagos, registrarVenta, cobrarOrden };
