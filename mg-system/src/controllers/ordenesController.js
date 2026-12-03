const pool = require('../config/db');

const ESTADOS_VALIDOS = ['Recibido', 'En reparación', 'Listo', 'Entregado'];

async function listarOrdenes(req, res, next) {
  try {
    const { estado } = req.query;
    let query = `
      SELECT o.*, c.nombre AS cliente_nombre, c.apellido AS cliente_apellido,
             c.ci AS cliente_ci, c.telefono_whatsapp
      FROM ordenes_reparacion o
      INNER JOIN clientes c ON o.id_cliente = c.id_cliente
    `;
    const params = [];
    if (estado && ESTADOS_VALIDOS.includes(estado)) {
      params.push(estado);
      query += ' WHERE o.estado = $1';
    }
    query += ' ORDER BY o.fecha_ingreso DESC';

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
      mensaje: 'Orden registrada correctamente.',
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
            fecha_fin_garantia = COALESCE(fecha_fin_garantia, CURRENT_DATE + INTERVAL '30 days')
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
      mensaje: 'Orden actualizada correctamente.',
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
      return res.status(400).json({ error: 'Stock insuficiente para asignar el repuesto.' });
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
    res.json({ mensaje: 'Repuesto asignado y descontado del stock correctamente.' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

module.exports = { listarOrdenes, crearOrden, actualizarEstadoOrden, asignarRepuesto };
