const pool = require('../config/db');

const ESTADOS_VALIDOS = ['Recibido', 'En reparación', 'Listo', 'Entregado'];

async function listarOrdenes(req, res, next) {
  try {
    const { estado, q } = req.query;
    const conditions = [];
    const params = [];

    if (estado && ESTADOS_VALIDOS.includes(estado)) {
      params.push(estado);
      conditions.push(`o.estado = $${params.length}`);
    }
    if (q && q.trim()) {
      params.push(`%${q.trim()}%`);
      conditions.push(
        `((c.nombre || ' ' || c.apellido) ILIKE $${params.length} OR c.ci ILIKE $${params.length} OR (o.marca || ' ' || o.modelo) ILIKE $${params.length} OR o.falla_reportada ILIKE $${params.length} OR ('#' || o.id_orden::text) ILIKE $${params.length})`
      );
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const query = `
      SELECT o.*,
             c.nombre AS cliente_nombre,
             c.apellido AS cliente_apellido,
             c.ci AS cliente_ci,
             c.telefono_whatsapp,
             p.id_pago,
             p.metodo_pago,
             p.numero_comprobante,
             (p.id_pago IS NOT NULL) AS pagado,
             COALESCE(
               (SELECT json_agg(json_build_object(
                  'id_orden_repuesto', orp.id_orden_repuesto,
                  'id_producto', orp.id_producto,
                  'nombre', pr.nombre,
                  'cantidad', orp.cantidad,
                  'precio_unitario', orp.precio_unitario
                ))
                FROM orden_repuestos orp
                INNER JOIN productos pr ON pr.id_producto = orp.id_producto
                WHERE orp.id_orden = o.id_orden),
               '[]'::json
             ) AS repuestos
      FROM ordenes_reparacion o
      INNER JOIN clientes c ON o.id_cliente = c.id_cliente
      LEFT JOIN pagos p ON p.id_orden = o.id_orden
      ${whereClause}
      ORDER BY o.id_orden DESC
    `;

    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

async function crearOrden(req, res, next) {
  try {
    const { id_cliente, marca, modelo, falla_reportada, presupuesto } = req.body;
    if (!id_cliente || !marca || !modelo || !falla_reportada || presupuesto === undefined) {
      return res.status(400).json({ error: 'Complete todos los datos de la orden.' });
    }
    if (Number(presupuesto) < 0) {
      return res.status(400).json({ error: 'El presupuesto no puede ser negativo.' });
    }

    const { rows } = await pool.query(
      `INSERT INTO ordenes_reparacion (id_cliente, marca, modelo, falla_reportada, presupuesto, estado)
       VALUES ($1, $2, $3, $4, $5, 'Recibido') RETURNING *`,
      [id_cliente, marca.trim(), modelo.trim(), falla_reportada.trim(), Number(presupuesto)]
    );

    res.status(201).json({
      mensaje: 'Orden registrada correctamente en estado Recibido.',
      orden: rows[0],
    });
  } catch (err) {
    next(err);
  }
}

// Actualiza estado y calcula garantía automática a 30 días corridos al entregar (RF04 / RN02)
async function actualizarEstadoOrden(req, res, next) {
  try {
    const { id } = req.params;
    const { estado } = req.body;

    if (!ESTADOS_VALIDOS.includes(estado)) {
      return res.status(400).json({ error: 'Estado de orden no válido.' });
    }

    let query;
    if (estado === 'Entregado') {
      query = `
        UPDATE ordenes_reparacion
        SET estado = $1,
            fecha_entrega = COALESCE(fecha_entrega, CURRENT_TIMESTAMP),
            fecha_fin_garantia = COALESCE(fecha_fin_garantia, (CURRENT_DATE + INTERVAL '30 days')::date)
        WHERE id_orden = $2
        RETURNING *
      `;
    } else {
      query = `
        UPDATE ordenes_reparacion
        SET estado = $1
        WHERE id_orden = $2
        RETURNING *
      `;
    }

    const { rows } = await pool.query(query, [estado, id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Orden de reparación no encontrada.' });
    }

    res.json({
      mensaje:
        estado === 'Entregado'
          ? 'Orden entregada: garantía calculada automáticamente a 30 días corridos.'
          : 'Estado de orden actualizado correctamente.',
      orden: rows[0],
    });
  } catch (err) {
    next(err);
  }
}

// Asigna repuesto del stock a una orden con transacción SQL
async function asignarRepuesto(req, res, next) {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { id_producto, cantidad } = req.body;
    const qty = Number(cantidad);

    if (!id_producto || qty <= 0) {
      return res.status(400).json({ error: 'Producto y cantidad válida son obligatorios.' });
    }

    await client.query('BEGIN');

    const prodRes = await client.query(
      'SELECT * FROM productos WHERE id_producto = $1 FOR UPDATE',
      [id_producto]
    );
    if (prodRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Repuesto no encontrado.' });
    }

    const prod = prodRes.rows[0];
    if (prod.stock_actual < qty) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Stock insuficiente para "${prod.nombre}" (disponible: ${prod.stock_actual}).`,
      });
    }

    await client.query(
      `INSERT INTO orden_repuestos (id_orden, id_producto, cantidad, precio_unitario)
       VALUES ($1, $2, $3, $4)`,
      [id, id_producto, qty, prod.precio_venta]
    );

    await client.query(
      'UPDATE productos SET stock_actual = stock_actual - $1 WHERE id_producto = $2',
      [qty, id_producto]
    );

    await client.query(
      `INSERT INTO movimientos_stock (id_producto, tipo_movimiento, cantidad, motivo)
       VALUES ($1, 'SALIDA', $2, $3)`,
      [id_producto, qty, `Asignado a Orden #${id}`]
    );

    await client.query('COMMIT');
    res.json({ mensaje: `Repuesto "${prod.nombre}" asignado y descontado del stock correctamente.` });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

module.exports = { listarOrdenes, crearOrden, actualizarEstadoOrden, asignarRepuesto };
