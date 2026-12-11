# Backend de prueba de e-cycle

Backend mínimo para el MVP ciudadano, en Supabase (PostgreSQL). **Es un backend de prueba**: no hay operador que lo use, ni SMS real, ni datos de uso real.

## Idea central

Cada cosa que le pasa a un aparato o a un lote escribe una fila en `eventos`. Esa tabla **solo se agrega** (un trigger impide editar o borrar). De ella salen la traza («¿qué pasó con mi aparato?»), el saldo de puntos y el reporte REP.

| Promesa | Dónde vive en el backend |
|---|---|
| Clasificar | `categorias` (con `destino`), `punto_categorias` (lo que acepta cada punto; `registrar_entrega` rechaza lo demás), `recepciones.categoria_real` (2.ª clasificación del operador, proyección) |
| Trazar | `eventos` (solo agregar), `declaraciones.codigo` (EC-XXXXXX), `lotes`, función `trazar(codigo)`, vista `reporte_rep` |
| Educar | `categorias.dato_educativo` y `destino`, que `registrar_entrega` devuelve al terminar |

## Qué es real y qué es simulado

| Paso | Quién | En este backend |
|---|---|---|
| 1 Declarado | Ciudadano | Real (desde la app) |
| 2 Entregado en punto / Retiro solicitado | Ciudadano | Real (desde la app) |
| 3 Retirado | Conductor | Simulado con `demo_avanzar(codigo)` · `simulado = true` |
| 4 Recibido y pesado | Gestión | Simulado (báscula de ejemplo ±15 %) |
| 5 En lote | Gestión | Simulado |
| 6 Entregado al valorizador | Gestión | Simulado («Valorizador de ejemplo») |
| 7 Reportado | Sistema | Simulado |

## Funciones (RPC)

- `registrar_entrega(dispositivo, qr, items)` → código, puntos, dato educativo y destino
- `solicitar_retiro(dispositivo, comuna, direccion, dias, franjas, items)` → código, kg y carga del sector
- `trazar(codigo)` → los 7 pasos con fecha, actor y si fue simulado
- `mi_cuenta(dispositivo)` → saldo e historial
- `canjear(dispositivo, recompensa)` → código de canje
- `demo_avanzar(codigo)` → avanza un paso B2B simulado
- `carga_sector(comuna)` → carga del sector (base de ejemplo + solicitudes pendientes)
- `reporte()` → kilos reales por categoría y mes (hoy, todo simulado)
- `ultimas_declaraciones()` → últimos 12 códigos, sin datos personales (para la consola de la demo)

**Consola de trazabilidad:** `public/trazabilidad.html` (en el preview: `/trazabilidad.html`). Busca un código, muestra los 7 pasos con lo real y lo simulado, permite simular el siguiente paso del operador y declarar una entrega de prueba. Está fuera de la app: no cambia los flujos aprobados.

Dos vistas: `/trazabilidad.html?vivo` es la pantalla del presentador (íconos por paso que se llenan al llegar, QR para el jurado, lista de entregas en vivo con alias anónimo del dispositivo, sigue la última automáticamente). El QR del jurado abre la app en `/?jurado`: Escanear empieza en «¿En qué punto estás?» y pasa directo a «¿Qué vas a depositar?», sin cámara ni tarjeta de bienvenida (`/?punto=<id>` salta directo a declarar). Sin esos parámetros la app no cambia; `/trazabilidad.html` sin `?vivo` redirige a `/?jurado`. La migración `20261211000500_vista_en_vivo.sql` agrega a `ultimas_declaraciones()` el alias (`persona`, 4 caracteres de un hash del dispositivo), lo entregado y cuántos pasos lleva.

Proyecto Supabase: `e-cycle-mvp` (São Paulo, plan gratis). Las tablas no se leen directo desde la API salvo el catálogo; todo pasa por estas funciones. Los avisos del linter «SECURITY DEFINER ejecutable por anon» son intencionales.

## Límites conocidos

- Sin autenticación: el navegador usa un id anónimo (`ec-dispositivo`). Siguiente paso: Supabase Auth anónimo + teléfono con un proveedor SMS.
- `demo_avanzar` lo puede llamar cualquiera con la clave pública: aceptable solo para la demo.
- Carga de sector: La Florida parte del valor de ejemplo del prototipo (1.080 kg); las demás comunas en 0.
- Comercios y recompensas: de ejemplo.

## Probar en local

```sh
psql -f supabase/migrations/20261211000100_esquema_trazabilidad.sql   # y luego 0200 y 0300
```
