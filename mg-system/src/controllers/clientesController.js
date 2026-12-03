const pool = require('../config/db');

async function listarClientes(req, res, next) {
  try {
    const { q } = req.query;
    let query = `
      SELECT c.*,
        (SELECT COUNT(*)::int FROM ordenes_reparacion o WHERE o.id_cliente = c.id_cliente) AS total_ordenes,
        (SELECT COALESCE(SUM(p.monto), 0)
           FROM pagos p
           LEFT JOIN ordenes_reparacion o ON p.id_orden = o.id_orden
           LEFT JOIN ventas v ON p.id_venta = v.id_venta
          WHERE o.id_cliente = c.id_cliente OR v.id_cliente = c.id_cliente) AS monto_invertido
      FROM clientes c
    `;
    const params = [];

    if (q && q.trim()) {
      params.push(`%${q.trim()}%`);
      query += ` WHERE c.nombre ILIKE $1 OR c.apellido ILIKE $1 OR c.ci ILIKE $1`;
    }
    query += ' ORDER BY c.id_cliente DESC';

    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

async function crearCliente(req, res, next) {
  try {
    const { nombre, apellido, ci, telefono_whatsapp } = req.body;
    if (!nombre || !apellido || !ci || !telefono_whatsapp) {
      return res.status(400).json({
        error: 'Nombre, Apellido, C.I. y número de WhatsApp son obligatorios (RN01/RN07).',
      });
    }

    const { rows } = await pool.query(
      `INSERT INTO clientes (nombre, apellido, ci, telefono_whatsapp)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [nombre.trim(), apellido.trim(), ci.trim(), telefono_whatsapp.trim()]
    );

    res.status(201).json({ mensaje: 'Cliente guardado correctamente.', cliente: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({
        error: 'Ya existe un cliente registrado con ese número de C.I. (RN08).',
      });
    }
    next(err);
  }
}

async function editarCliente(req, res, next) {
  try {
    const { id } = req.params;
    const { nombre, apellido, ci, telefono_whatsapp } = req.body;
    if (!nombre || !apellido || !ci || !telefono_whatsapp) {
      return res.status(400).json({ error: 'Todos los campos del cliente son obligatorios.' });
    }

    const { rows } = await pool.query(
      `UPDATE clientes
       SET nombre = $1, apellido = $2, ci = $3, telefono_whatsapp = $4
       WHERE id_cliente = $5 RETURNING *`,
      [nombre.trim(), apellido.trim(), ci.trim(), telefono_whatsapp.trim(), id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Cliente no encontrado.' });
    }
    res.json({ mensaje: 'Cliente actualizado correctamente.', cliente: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Ya existe otro cliente con esa C.I. (RN08).' });
    }
    next(err);
  }
}

async function historialCliente(req, res, next) {
  try {
    const { id } = req.params;
    const ordenes = await pool.query(
      'SELECT * FROM ordenes_reparacion WHERE id_cliente = $1 ORDER BY fecha_ingreso DESC',
      [id]
    );
    const ventas = await pool.query(
      'SELECT * FROM ventas WHERE id_cliente = $1 ORDER BY fecha_venta DESC',
      [id]
    );
    res.json({ ordenes: ordenes.rows, ventas: ventas.rows });
  } catch (err) {
    next(err);
  }
}

module.exports = { listarClientes, crearCliente, editarCliente, historialCliente };
