// Los puntos que manda el servidor de rastreo (nube/puente-gps.js). Sin login: se identifica con una clave compartida.
const crypto = require('crypto');
const router = require('express').Router();
const { recibir } = require('../services/gps');

const PUNTOS_POR_TANDA = 500;

const huella = v =>
  crypto
    .createHash('sha256')
    .update(String(v || ''))
    .digest();

router.post('/', async (req, res) => {
  const clave = process.env.GPS_CLAVE;
  if (!clave) return res.status(503).json({ error: 'El rastreo GPS no está configurado' });
  if (!crypto.timingSafeEqual(huella(req.get('X-AgroTech-Clave')), huella(clave))) {
    return res.status(401).json({ error: 'Clave incorrecta' });
  }
  const { puntos } = req.body;
  if (!Array.isArray(puntos) || puntos.length > PUNTOS_POR_TANDA) {
    return res.status(400).json({ error: `puntos debe ser una lista de hasta ${PUNTOS_POR_TANDA}` });
  }
  res.json(await recibir(puntos));
});

module.exports = router;
