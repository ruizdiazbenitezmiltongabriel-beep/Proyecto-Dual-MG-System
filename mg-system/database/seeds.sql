-- ============================================================
-- MG SYSTEM - Datos Iniciales de Prueba
-- Nota: El usuario administrador por defecto (admin / mg2026)
-- se crea automáticamente al iniciar src/server.js con bcrypt.
-- ============================================================

INSERT INTO categorias (nombre, descripcion) VALUES
    ('Repuesto', 'Pantallas, baterías, pines de carga y componentes técnicos'),
    ('Accesorio', 'Fundas, vidrios templados, cables y cargadores')
ON CONFLICT (nombre) DO NOTHING;

INSERT INTO clientes (nombre, apellido, ci, telefono_whatsapp) VALUES
    ('Juan', 'Pérez', '4512389', '0981123456'),
    ('María', 'Gómez', '5123987', '0982654321'),
    ('Carlos', 'Ruiz', '3987456', '0971456789')
ON CONFLICT (ci) DO NOTHING;

INSERT INTO productos (id_categoria, nombre, precio_costo, precio_venta, stock_actual, stock_minimo) VALUES
    (1, 'Display Samsung A54', 280000, 420000, 1, 2),
    (1, 'Batería iPhone 11', 120000, 220000, 0, 2),
    (1, 'Pin de carga USB-C', 15000, 60000, 8, 3),
    (2, 'Vidrio Templado Universal', 8000, 25000, 2, 3),
    (2, 'Funda Silicona Reforzada', 15000, 45000, 10, 3),
    (2, 'Cable USB-C Carga Rápida', 18000, 40000, 6, 2);

INSERT INTO ordenes_reparacion (id_cliente, marca, modelo, falla_reportada, presupuesto, estado, fecha_entrega, fecha_fin_garantia) VALUES
    (1, 'Samsung', 'Galaxy A54', 'Pantalla rota', 450000, 'En reparación', NULL, NULL),
    (2, 'Apple', 'iPhone 12', 'Pin de carga', 180000, 'Listo', NULL, NULL),
    (3, 'Xiaomi', 'Redmi Note 12', 'Batería dañada', 220000, 'Entregado', CURRENT_TIMESTAMP, CURRENT_DATE + INTERVAL '30 days');

INSERT INTO pagos (id_orden, monto, metodo_pago, numero_comprobante) VALUES
    (3, 220000, 'Efectivo', 'COMP-ORD-0003');
