const pool = require('../config/db');

async function listarProductos(req, res, next) {
  try {
    const { q, id_categoria, alerta } = req.query;
    const conditions = ['p.activo = TRUE'];
    const params = [];

    if (q && q.trim()) {
      params.push(`%${q.trim()}%`);
      conditions.push(`(p.nombre ILIKE $${params.length} OR c.nombre ILIKE $${params.length})`);
    }
    if (id_categoria) {
      params.push(Number(id_categoria));
      conditions.push(`p.id_categoria = $${params.length}`);
    }
    if (alerta === 'true') {
      conditions.push('p.stock_actual <= p.stock_minimo');
    }

    const { rows } = await pool.query(
      `
      SELECT p.*, c.nombre AS categoria_nombre,
             (p.stock_actual <= p.stock_minimo) AS alerta_reponer
      FROM productos p
      INNER JOIN categorias c ON p.id_categoria = c.id_categoria
      WHERE ${conditions.join(' AND ')}
      ORDER BY (p.stock_actual <= p.stock_minimo) DESC, p.id_producto DESC
      `,
      params
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

async function listarCategorias(req, res, next) {
  try {
    const { rows } = await pool.query('SELECT * FROM categorias ORDER BY id_categoria ASC');
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

async function crearProducto(req, res, next) {
  try {
    const { id_categoria, nombre, precio_costo, precio_venta, stock_actual, stock_minimo } = req.body;
    if (!id_categoria || !nombre) {
      return res.status(400).json({ error: 'Categoría y nombre son obligatorios.' });
    }
    if (
      Number(precio_costo) < 0 ||
      Number(precio_venta) < 0 ||
      Number(stock_actual) < 0 ||
      Number(stock_minimo) < 0
    ) {
      return res.status(400).json({
        error: 'No se permiten valores negativos en precio ni en cantidad de stock (RN03).',
      });
    }

    const { rows } = await pool.query(
      `INSERT INTO productos (id_categoria, nombre, precio_costo, precio_venta, stock_actual, stock_minimo)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [
        Number(id_categoria),
        nombre.trim(),
        Number(precio_costo) || 0,
        Number(precio_venta) || 0,
        Number(stock_actual) || 0,
        Number(stock_minimo) ?? 2,
      ]
    );

    const producto = rows[0];
    if (producto.stock_actual > 0) {
      await pool.query(
        `INSERT INTO movimientos_stock (id_producto, tipo_movimiento, cantidad, motivo)
         VALUES ($1, 'ENTRADA', $2, 'Carga inicial de producto')`,
        [producto.id_producto, producto.stock_actual]
      );
    }

    res.status(201).json({
      mensaje: 'Producto guardado correctamente.',
      producto,
      alerta_reponer: producto.stock_actual <= producto.stock_minimo,
    });
  } catch (err) {
    next(err);
  }
}

async function editarProducto(req, res, next) {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { id_categoria, nombre, precio_costo, precio_venta, stock_actual, stock_minimo } = req.body;

    if (
      Number(precio_costo) < 0 ||
      Number(precio_venta) < 0 ||
      Number(stock_actual) < 0 ||
      Number(stock_minimo) < 0
    ) {
      return res.status(400).json({
        error: 'No se permiten valores negativos en precio ni en stock (RN03).',
      });
    }

    await client.query('BEGIN');
    const prevRes = await client.query('SELECT * FROM productos WHERE id_producto = $1 FOR UPDATE', [id]);
    if (prevRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }
    const prev = prevRes.rows[0];

    const { rows } = await client.query(
      `UPDATE productos
       SET id_categoria = $1, nombre = $2, precio_costo = $3,
           precio_venta = $4, stock_actual = $5, stock_minimo = $6
       WHERE id_producto = $7 RETURNING *`,
      [
        Number(id_categoria),
        nombre.trim(),
        Number(precio_costo),
        Number(precio_venta),
        Number(stock_actual),
        Number(stock_minimo),
        id,
      ]
    );

    const diff = Number(stock_actual) - Number(prev.stock_actual);
    if (diff !== 0) {
      await client.query(
        `INSERT INTO movimientos_stock (id_producto, tipo_movimiento, cantidad, motivo)
         VALUES ($1, $2, $3, $4)`,
        [
          id,
          diff > 0 ? 'ENTRADA' : 'SALIDA',
          Math.abs(diff),
          diff > 0 ? 'Reposición / ajuste manual de stock' : 'Ajuste manual de stock',
        ]
      );
    }

    await client.query('COMMIT');
    res.json({
      mensaje: 'Producto actualizado correctamente.',
      producto: rows[0],
      alerta_reponer: rows[0].stock_actual <= rows[0].stock_minimo,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function listarMovimientos(req, res, next) {
  try {
    const { rows } = await pool.query(`
      SELECT m.*, p.nombre AS producto_nombre
      FROM movimientos_stock m
      INNER JOIN productos p ON p.id_producto = m.id_producto
      ORDER BY m.fecha_movimiento DESC, m.id_movimiento DESC
      LIMIT 50
    `);
    res.json(rows);
  } catch (err) {
    next(err);
  }
}

module.exports = { listarProductos, listarCategorias, crearProducto, editarProducto, listarMovimientos };
