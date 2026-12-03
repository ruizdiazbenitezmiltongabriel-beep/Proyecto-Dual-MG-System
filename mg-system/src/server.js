const path = require('path');
const express = require('express');
const session = require('express-session');
require('dotenv').config();

const apiRoutes = require('./routes/api.routes');
const { ensureDefaultAdmin } = require('./controllers/authController');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
  session({
    secret: process.env.SESSION_SECRET || 'mg_system_secret_2026',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      maxAge: 1000 * 60 * 60 * 8, // 8 horas
    },
  })
);

// Archivos estáticos del Frontend
app.use(express.static(path.join(__dirname, '..', 'public')));

// Rutas de la API REST
app.use('/api', apiRoutes);

// Middleware centralizado de manejo de errores
app.use((err, req, res, next) => {
  console.error('Error en el servidor:', err.message);
  res.status(500).json({
    error: 'Ocurrió un error interno en el servidor. Verifique la conexión a PostgreSQL.',
  });
});

app.listen(PORT, async () => {
  console.log(`MG System ejecutándose en http://localhost:${PORT}`);
  try {
    await ensureDefaultAdmin();
  } catch (err) {
    console.warn('Aviso: aún no se pudo inicializar el usuario admin (verifique PostgreSQL y schema.sql):', err.message);
  }
});
