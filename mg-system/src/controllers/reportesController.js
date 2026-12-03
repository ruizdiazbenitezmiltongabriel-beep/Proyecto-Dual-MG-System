const pool = require('../config/db');

async function obtenerDashboard(req, res, next) {
  try {
    const enReparacion = await pool.query(
      "SELECT COUNT(*)::int AS total FROM ordenes_reparacion WHERE estado IN ('Recibido', 'En reparación')"
    );
    const listos = await pool.query(
      "SELECT COUNT(*)::int AS total FROM ordenes_reparacion WHERE estado = 'Listo'"
    );
    const alertasStock = await pool.query(
      'SELECT id_producto, nombre, stock_actual, stock_minimo FROM productos WHERE activo = TRUE AND stock_actual <= stock_minimo ORDER BY stock_actual ASC'
    );
    const ingresosMes = await pool.query(`
      SELECT COALESCE(SUM(monto), 0)::numeric AS total
      FROM pagos
      WHERE DATE_TRUNC('month', fecha_pago) = DATE_TRUNC('month', CURRENT_DATE)
    `);
    const ordenesRecientes = await pool.query(`
      SELECT o.*, c.nombre || ' ' || c.apellido AS cliente
      FROM ordenes_reparacion o
      INNER JOIN clientes c ON o.id_cliente = c.id_cliente
      ORDER BY o.fecha_ingreso DESC
      LIMIT 6
    `);

    res.json({
      en_reparacion: enReparacion.rows[0].total,
      listos_entrega: listos.rows[0].total,
      alertas_reponer: alertasStock.rows.length,
      ingresos_mes: Number(ingresosMes.rows[0].total),
      productos_bajo_stock: alertasStock.rows,
      ordenes_recientes: ordenesRecientes.rows,
    });
  } catch (err) {
    next(err);
  }
}

async function obtenerReportes(req, res, next) {
  try {
    const ingresosMensuales = await pool.query(`
      SELECT TO_CHAR(fecha_pago, 'YYYY-MM') AS mes,
             COUNT(*)::int AS operaciones,
             SUM(monto)::numeric AS total
      FROM pagos
      GROUP BY TO_CHAR(fecha_pago, 'YYYY-MM')
      ORDER BY mes DESC
    `);

    const fallasFrecuentes = await pool.query(`
      SELECT falla_reportada, COUNT(*)::int AS cantidad
      FROM ordenes_reparacion
      GROUP BY falla_reportada
      ORDER BY cantidad DESC
      LIMIT 10
    `);

    res.json({
      ingresos_mensuales: ingresosMensuales.rows,
      fallas_frecuentes: fallasFrecuentes.rows,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { obtenerDashboard, obtenerReportes };
