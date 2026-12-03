const pool = require('../config/db');

async function obtenerDashboard(req, res, next) {
  try {
    const enReparacion = await pool.query(
      "SELECT COUNT(*)::int AS total FROM ordenes_reparacion WHERE estado IN ('Recibido', 'En reparación')"
    );
    const recibidos = await pool.query(
      "SELECT COUNT(*)::int AS total FROM ordenes_reparacion WHERE estado = 'Recibido'"
    );
    const listos = await pool.query(
      "SELECT COUNT(*)::int AS total FROM ordenes_reparacion WHERE estado = 'Listo'"
    );
    const alertasStock = await pool.query(`
      SELECT p.id_producto, p.nombre, p.stock_actual, p.stock_minimo, c.nombre AS categoria_nombre
      FROM productos p
      INNER JOIN categorias c ON c.id_categoria = p.id_categoria
      WHERE p.activo = TRUE AND p.stock_actual <= p.stock_minimo
      ORDER BY p.stock_actual ASC
    `);
    const ingresosMes = await pool.query(`
      SELECT COALESCE(SUM(monto), 0)::numeric AS total
      FROM pagos
      WHERE DATE_TRUNC('month', fecha_pago) = DATE_TRUNC('month', CURRENT_DATE)
    `);
    const ordenesRecientes = await pool.query(`
      SELECT o.*, c.nombre || ' ' || c.apellido AS cliente
      FROM ordenes_reparacion o
      INNER JOIN clientes c ON o.id_cliente = c.id_cliente
      ORDER BY o.id_orden DESC
      LIMIT 6
    `);

    res.json({
      en_reparacion: enReparacion.rows[0].total,
      recibidos: recibidos.rows[0].total,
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
    const { mes, desde, hasta } = req.query;
    const pagoParams = [];
    const pagoConds = [];
    const ordParams = [];
    const ordConds = [];

    if (mes && mes.trim()) {
      pagoParams.push(mes.trim());
      pagoConds.push(`TO_CHAR(fecha_pago, 'YYYY-MM') = $${pagoParams.length}`);
      ordParams.push(mes.trim());
      ordConds.push(`TO_CHAR(fecha_ingreso, 'YYYY-MM') = $${ordParams.length}`);
    }
    if (desde && desde.trim()) {
      pagoParams.push(desde.trim());
      pagoConds.push(`fecha_pago::date >= $${pagoParams.length}::date`);
      ordParams.push(desde.trim());
      ordConds.push(`fecha_ingreso::date >= $${ordParams.length}::date`);
    }
    if (hasta && hasta.trim()) {
      pagoParams.push(hasta.trim());
      pagoConds.push(`fecha_pago::date <= $${pagoParams.length}::date`);
      ordParams.push(hasta.trim());
      ordConds.push(`fecha_ingreso::date <= $${ordParams.length}::date`);
    }

    const wherePagos = pagoConds.length ? `WHERE ${pagoConds.join(' AND ')}` : '';
    const whereOrd = ordConds.length ? `WHERE ${ordConds.join(' AND ')}` : '';

    const ingresosMensuales = await pool.query(
      `
      SELECT TO_CHAR(fecha_pago, 'YYYY-MM') AS mes,
             COUNT(*)::int AS operaciones,
             COALESCE(SUM(CASE WHEN id_orden IS NOT NULL THEN monto ELSE 0 END), 0)::numeric AS total_reparaciones,
             COALESCE(SUM(CASE WHEN id_venta IS NOT NULL THEN monto ELSE 0 END), 0)::numeric AS total_ventas,
             COALESCE(SUM(CASE WHEN metodo_pago = 'Efectivo' THEN monto ELSE 0 END), 0)::numeric AS total_efectivo,
             COALESCE(SUM(CASE WHEN metodo_pago = 'Transferencia bancaria' THEN monto ELSE 0 END), 0)::numeric AS total_transferencia,
             COALESCE(SUM(monto), 0)::numeric AS total
      FROM pagos
      ${wherePagos}
      GROUP BY TO_CHAR(fecha_pago, 'YYYY-MM')
      ORDER BY mes DESC
      `,
      pagoParams
    );

    const fallasFrecuentes = await pool.query(
      `
      SELECT falla_reportada, COUNT(*)::int AS cantidad
      FROM ordenes_reparacion
      ${whereOrd}
      GROUP BY falla_reportada
      ORDER BY cantidad DESC
      LIMIT 10
      `,
      ordParams
    );

    const totalFallas = fallasFrecuentes.rows.reduce((s, r) => s + Number(r.cantidad), 0);

    res.json({
      ingresos_mensuales: ingresosMensuales.rows.map((r) => ({
        ...r,
        total: Number(r.total),
        total_cobrado: Number(r.total),
        total_reparaciones: Number(r.total_reparaciones),
        total_ventas: Number(r.total_ventas),
        total_efectivo: Number(r.total_efectivo),
        total_transferencia: Number(r.total_transferencia),
      })),
      fallas_frecuentes: fallasFrecuentes.rows.map((f) => ({
        falla_reportada: f.falla_reportada,
        cantidad: Number(f.cantidad),
        porcentaje: totalFallas > 0 ? Math.round((Number(f.cantidad) / totalFallas) * 100) : 0,
      })),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { obtenerDashboard, obtenerReportes };
