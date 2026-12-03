// Middleware de verificación de sesión activa (RNF04 / RN10)
function requireAuth(req, res, next) {
  if (req.session && req.session.usuario) {
    return next();
  }
  return res.status(401).json({
    error: 'Sesión expirada o no autorizada. Inicie sesión nuevamente.',
  });
}

module.exports = { requireAuth };
