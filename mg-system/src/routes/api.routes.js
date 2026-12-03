const express = require('express');
const router = express.Router();

const { requireAuth } = require('../middlewares/auth');
const authCtrl = require('../controllers/authController');
const clientesCtrl = require('../controllers/clientesController');
const ordenesCtrl = require('../controllers/ordenesController');
const inventarioCtrl = require('../controllers/inventarioController');
const ventasCtrl = require('../controllers/ventasController');
const reportesCtrl = require('../controllers/reportesController');

// Autenticación
router.post('/auth/login', authCtrl.login);
router.post('/auth/logout', authCtrl.logout);
router.get('/auth/session', authCtrl.sessionInfo);

// Rutas protegidas (requieren sesión de Administrador)
router.get('/dashboard', requireAuth, reportesCtrl.obtenerDashboard);
router.get('/reportes', requireAuth, reportesCtrl.obtenerReportes);

router.get('/clientes', requireAuth, clientesCtrl.listarClientes);
router.post('/clientes', requireAuth, clientesCtrl.crearCliente);
router.put('/clientes/:id', requireAuth, clientesCtrl.editarCliente);
router.get('/clientes/:id/historial', requireAuth, clientesCtrl.historialCliente);

router.get('/ordenes', requireAuth, ordenesCtrl.listarOrdenes);
router.post('/ordenes', requireAuth, ordenesCtrl.crearOrden);
router.put('/ordenes/:id', requireAuth, ordenesCtrl.actualizarEstadoOrden);
router.post('/ordenes/:id/repuestos', requireAuth, ordenesCtrl.asignarRepuesto);

router.get('/categorias', requireAuth, inventarioCtrl.listarCategorias);
router.get('/productos', requireAuth, inventarioCtrl.listarProductos);
router.post('/productos', requireAuth, inventarioCtrl.crearProducto);
router.put('/productos/:id', requireAuth, inventarioCtrl.editarProducto);
router.get('/movimientos', requireAuth, inventarioCtrl.listarMovimientos);

router.get('/pagos', requireAuth, ventasCtrl.listarPagos);
router.post('/ventas', requireAuth, ventasCtrl.registrarVenta);
router.post('/pagos/orden', requireAuth, ventasCtrl.cobrarOrden);

module.exports = router;
