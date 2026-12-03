const bcrypt = require('bcrypt');
const pool = require('../config/db');

// Crea el usuario administrador por defecto si no existe ninguno en la BD
async function ensureDefaultAdmin() {
  const { rows } = await pool.query('SELECT COUNT(*)::int AS total FROM usuarios');
  if (rows[0].total === 0) {
    const hash = await bcrypt.hash('mg2026', 10);
    await pool.query(
      `INSERT INTO usuarios (nombre_usuario, password_hash, nombre_completo, rol)
       VALUES ($1, $2, $3, $4)`,
      ['admin', hash, 'Milton Gabriel Ruiz Díaz Benítez', 'Administrador']
    );
    console.log('Usuario inicial creado -> Usuario: admin | Contraseña: mg2026');
  }
}

async function login(req, res, next) {
  try {
    const { nombre_usuario, password } = req.body;
    if (!nombre_usuario || !password) {
      return res.status(400).json({ error: 'Ingrese usuario y contraseña.' });
    }

    const { rows } = await pool.query(
      'SELECT * FROM usuarios WHERE nombre_usuario = $1',
      [nombre_usuario.trim()]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Credenciales incorrectas.' });
    }

    const user = rows[0];
    const valido = await bcrypt.compare(password, user.password_hash);
    if (!valido) {
      return res.status(401).json({ error: 'Credenciales incorrectas.' });
    }

    req.session.usuario = {
      id_usuario: user.id_usuario,
      nombre_usuario: user.nombre_usuario,
      nombre_completo: user.nombre_completo,
      rol: user.rol,
    };

    res.json({ mensaje: 'Inicio de sesión exitoso', usuario: req.session.usuario });
  } catch (err) {
    next(err);
  }
}

function logout(req, res) {
  req.session.destroy(() => {
    res.json({ mensaje: 'Sesión cerrada correctamente.' });
  });
}

function sessionInfo(req, res) {
  if (req.session && req.session.usuario) {
    return res.json({ autenticado: true, usuario: req.session.usuario });
  }
  return res.json({ autenticado: false });
}

module.exports = { ensureDefaultAdmin, login, logout, sessionInfo };
