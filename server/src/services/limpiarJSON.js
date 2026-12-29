// La IA a veces devuelve el JSON dentro de un bloque ```json: se lo saca antes de leerlo.
module.exports = function limpiarJSON(texto) {
  return texto
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
};
