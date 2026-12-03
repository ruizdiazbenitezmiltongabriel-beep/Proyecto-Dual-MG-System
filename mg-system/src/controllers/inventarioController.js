const pool = require('../config/db');

async function listarProductos(req, res, next) {
  try {
    const { rows } = await pool.query(`
      SELECT p.*, c.nombre AS categoria_nombre,
             (p.stock_actual <= p.stock_minimo) AS alerta_reponer
      FROM productos p
      INNER JOIN categorias c ON p.id_categoria = c.id_categoria
      WHERE p.activo = TRUE
      ORDER BY p.id_producto DESC
    `);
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
        Number(stock_minimo) || 2,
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

    const { rows } = await pool.query(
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

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }

    res.json({
      mensaje: 'Producto actualizado correctamente.',
      producto: rows[0],
      alerta_reponer: rows[0].stock_actual <= rows[0].stock_minimo,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { listarProductos, listarCategorias, crearProducto, editarProducto };
