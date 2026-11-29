# Modelo de características de VentaFácil

Responsable: HASQUI ORTEGA GABRIEL LEONARDO

## Características obligatorias

Todas las variantes incluyen:

- Autenticación: ingreso de usuarios al sistema.
- Productos: consulta y registro de productos.
- Clientes: consulta y registro de clientes.
- Ventas: registro de ventas, cálculo de IVA y control de stock.

## Características opcionales

- Reportes: resumen de ventas e indicadores.
- Descuentos: aplicación de códigos de descuento.
- Exportación: descarga de las ventas en formato CSV.

La exportación requiere reportes porque su botón de acceso
se encuentra dentro de esa pantalla.

## Diagrama del modelo

```mermaid
graph TD
    A[VentaFácil] --> B[Características obligatorias]
    A --> C[Características opcionales]
    B --> D[Autenticación]
    B --> E[Productos]
    B --> F[Clientes]
    B --> G[Ventas]
    C --> H[Reportes]
    C --> I[Descuentos]
    C --> J[Exportación CSV]
    J -. requiere .-> H
```

## Configuración de las variantes

| Característica | Básica | Premium |
|---|---|---|
| Autenticación | Activada | Activada |
| Productos | Activada | Activada |
| Clientes | Activada | Activada |
| Ventas | Activada | Activada |
| Reportes | Desactivada | Activada |
| Descuentos | Desactivada | Activada |
| Exportación CSV | Desactivada | Activada |

## Reutilización y selección

Ambas variantes utilizan los mismos archivos de código fuente.
No se mantiene una copia del proyecto para cada variante.

Las funcionalidades se definen en `config/variantes.json`.
La variable de entorno `VARIANTE` selecciona `basica` o `premium`.
El servidor consulta esa configuración y activa los módulos
correspondientes. Si no se establece la variable, utiliza `basica`.
Un nombre de variante desconocido impide iniciar el servidor.

Las dos variantes se ejecutaron desde el mismo artefacto `dist`:
básica en el puerto 3021 y premium en el puerto 3022.
