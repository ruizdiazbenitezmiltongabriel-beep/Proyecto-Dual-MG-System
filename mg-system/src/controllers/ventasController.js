const pool = require('../config/db');

const METODOS_VALIDOS = ['Efectivo', 'Transferencia bancaria'];

async function listarPagos(req, res, next) {
  try {
    const { rows } = await pool.query(`
      SELECT p.*,
             COALESCE(c1.nombre || ' ' || c1.apellido, c2.nombre || ' ' || c2.apellido) AS cliente,
             COALESCE(c1.ci, c2.ci) AS ci,
             CASE WHEN p.id_orden IS NOT NULL THEN 'Reparación #' || p.id_orden || ' (' || o.marca || ' ' || o.modelo || ')'
                  ELSE 'Venta Directa #' || p.id_venta END AS concepto,
             o.falla_reportada AS orden_falla,
             o.fecha_fin_garantia AS orden_garantia,
             COALESCE(
               (SELECT json_agg(json_build_object(
                  'nombre', pr.nombre,
                  'cantidad', dv.cantidad,
                  'precio_unitario', dv.precio_unitario,
                  'subtotal', dv.subtotal
                ))
                FROM detalle_ventas dv
                INNER JOIN productos pr ON pr.id_producto = dv.id_producto
                WHERE dv.id_venta = p.id_venta),
               '[]'::json
             ) AS detalle_items
      FROM pagos p
      LEFT JOIN ordenes_reparacion o ON p.id_orden = o.id_orden
      LEFT JOIN clientes c1 ON o.id_cliente = c1.id_cliente
      LEFT JOIN ventas v ON p.id_venta = v.id_venta
      LEFT JOIN clientes c2 ON v.id_cliente = c2.id_cliente
      ORDER BY p.fecha_pago DESC, p.id_pago DESC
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
        error: `Stock insuficiente para "${producto.nombre}" (disponible: ${producto.stock_actual}) (RN05).`,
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
      mensaje: `Operación registrada correctamente (${comprobante}).`,
      comprobante,
      venta,
      pago: pagoRes.rows[0],
      alerta_reponer: updProd.rows[0].stock_actual <= updProd.rows[0].stock_minimo,
      producto_nombre: updProd.rows[0].nombre,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

// Registra el cobro de una orden de reparación (con opción de marcar Entregado +30 días garantía)
async function cobrarOrden(req, res, next) {
  const client = await pool.connect();
  try {
    const { id_orden, monto, metodo_pago, marcar_entregado } = req.body;
    if (!id_orden) {
      return res.status(400).json({ error: 'Indique la orden de reparación a cobrar.' });
    }
    if (!METODOS_VALIDOS.includes(metodo_pago)) {
      return res.status(400).json({
        error: 'Solo se admiten pagos en Efectivo o Transferencia bancaria (RN06).',
      });
    }

    await client.query('BEGIN');
    const ordRes = await client.query('SELECT * FROM ordenes_reparacion WHERE id_orden = $1 FOR UPDATE', [id_orden]);
    if (ordRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Orden no encontrada.' });
    }
    const orden = ordRes.rows[0];

    const pagoPrev = await client.query('SELECT id_pago FROM pagos WHERE id_orden = $1', [id_orden]);
    if (pagoPrev.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `La Orden #${id_orden} ya fue cobrada anteriormente.` });
    }

    const montoFinal = monto !== undefined ? Number(monto) : Number(orden.presupuesto);
    const comprobante = `COMP-ORD-${String(id_orden).padStart(4, '0')}`;
    const { rows } = await client.query(
      `INSERT INTO pagos (id_orden, monto, metodo_pago, numero_comprobante)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [id_orden, montoFinal, metodo_pago, comprobante]
    );

    if (marcar_entregado && orden.estado !== 'Entregado') {
      await client.query(
        `UPDATE ordenes_reparacion
         SET estado = 'Entregado',
             fecha_entrega = COALESCE(fecha_entrega, CURRENT_TIMESTAMP),
             fecha_fin_garantia = COALESCE(fecha_fin_garantia, (CURRENT_DATE + INTERVAL '30 days')::date)
         WHERE id_orden = $1`,
        [id_orden]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({
      mensaje: `Cobro registrado correctamente (${comprobante}).`,
      pago: rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

module.exports = { listarPagos, registrarVenta, cobrarOrden };
