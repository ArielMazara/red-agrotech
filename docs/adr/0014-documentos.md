# 0014. Los documentos van a un almacenamiento privado y la base guarda solo la referencia

- **Estado:** Aceptada
- **Fecha:** 2026-12-29

## Contexto

Las facturas, remitos y contratos quedaban en papel. Guardarlos dentro de la base la agranda y agranda sus
copias. Además son datos privados: no pueden quedar en una dirección pública.

## Decisión

1. **Supabase Storage, en un espacio privado.** Ya es el proveedor de la base. Todo lo que habla con él está
   en `services/almacenamiento.js`: para mudarse se cambia ese archivo.
2. **La subida pasa por la API; la descarga no.** La API revisa el contenido (los primeros bytes, no el
   nombre), el tamaño y el espacio. Para abrirlo entrega un enlace que vence a los 5 minutos.
3. **La llave de Supabase está solo en el servidor.** Da acceso a todo el proyecto: no sale en respuestas ni
   en el log.
4. **El vínculo son cinco columnas con clave foránea**, y un control de que se use una sola. Un gasto o un
   ingreso con comprobante se une al comprobante: una factura repartida lleva su archivo una sola vez.
5. **No quedan filas sin archivo.** Al subir va primero el archivo; al borrar, la fila se confirma recién
   cuando el archivo se borró. Lo que puede quedar es un archivo suelto, y se va al borrar la cuenta.
6. **En un mes cerrado no se borra ni se cambia de movimiento**, pero se puede agregar y corregir.
7. **El contador recibe un ZIP del mes.** AgroTech no tiene usuarios de contador.

## Consecuencias

- El plan gratis trae 1 GB en total. Cada productor tiene hasta 300 MB, y las fotos se achican antes de subir.
- El backup de la base no trae los archivos: se copian con `scripts/backup-documentos.js`.
- El enlace funciona sin sesión mientras no vence: quien lo recibe puede abrir ese archivo.
- El service worker guarda en el navegador solo los archivos de la app y las librerías, nunca los documentos.
- La copia digital no reemplaza al papel. Qué conservar en original lo define el contador.
