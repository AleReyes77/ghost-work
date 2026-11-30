# Ghost Work — El detector de trabajo invisible

[![CI](https://github.com/AleReyes77/ghost-work/actions/workflows/ci.yml/badge.svg)](https://github.com/AleReyes77/ghost-work/actions/workflows/ci.yml)
[![CodeQL](https://github.com/AleReyes77/ghost-work/actions/workflows/codeql.yml/badge.svg)](https://github.com/AleReyes77/ghost-work/actions/workflows/codeql.yml)
[![Licencia: AGPL v3](https://img.shields.io/badge/licencia-AGPL--3.0--or--later-blue.svg)](LICENSE)
![Dependencias en ejecución](https://img.shields.io/badge/dependencias-0-6250d6)

🇬🇧 [Read in English](README.md)

## El problema

En muchas empresas se contabiliza el trabajo que aparece en los sistemas, pero no el trabajo necesario para
mantener esos sistemas funcionando. Un proceso que oficialmente tarda 10 minutos en realidad necesita preparación,
correcciones, esperas, verificaciones y errores que nunca quedan registrados.

**El trabajo invisible no aparece en los informes.**

## La idea

Ghost Work reconstruye el trabajo oculto que existe alrededor de una actividad principal. En lugar de medir solo la
tarea, mide el ecosistema de trabajo que la tarea genera, a partir de los registros de eventos que la empresa ya
tiene y autoriza a analizar.

| Actividad | Tiempo |
| --- | ---: |
| Procesar pedido (oficial) | 5 min |
| Buscar información faltante | 4 min |
| Corregir errores | 7 min |
| Confirmar por otro medio | 3 min |
| Actualizar otro sistema | 6 min |
| **Total real estimado** | **25 min** |

La empresa creía tener un proceso de 5 minutos, pero consumía unos 25 minutos de trabajo. (Este ejemplo exacto forma
parte de las pruebas automáticas).

## Lo que descubre: el mapa de deuda operativa invisible

- **Trabajo no contabilizado:** preparación, búsquedas, verificaciones, doble captura.
- **Correcciones y retrabajo**, incluidos los pasos oficiales que se hacen dos veces.
- **Esperas** entre pasos e **interrupciones** cuando alguien deja un caso a medias.
- **Trabajo fuera del sistema:** correo, teléfono, WhatsApp, hojas de cálculo.
- **Dependencias humanas:** actividades que solo una persona sabe hacer y traspasos por caso.
- **Demanda por fallas:** actividades que existen **solo porque otro proceso falla**, con la evidencia
  ("ocurre en el 90% de los pedidos donde falla la validación de dirección, frente al 1% en los demás").
- **Proyección mensual:** horas ocultas y su costo.

A diferencia de un dashboard tradicional, no intenta mostrar cuánto trabajo existe: descubre el trabajo que nadie
sabía que existía. Cada hallazgo guarda su evidencia, cada clasificación explica su motivo y los nombres de las
personas se reemplazan por seudónimos: **Ghost Work mide procesos, no personas.**

## Inicio rápido

Requisito: Node.js 22.18 o superior.

```bash
git clone https://github.com/AleReyes77/ghost-work.git
cd ghost-work
npm ci
npm run build

npm run demo:es              # analiza el ejemplo de facturas en la terminal, en español
npm start                    # dashboard y API en http://127.0.0.1:4777
```

Con tus propios datos:

```bash
node packages/cli/dist/main.js init mi-proceso
node packages/cli/dist/main.js analyze mi-proceso --lang es
node packages/cli/dist/main.js analyze mi-proceso --lang es --format md --out informe.md
```

Los archivos de entrada se describen en [docs/DATA-FORMAT.md](docs/DATA-FORMAT.md). Se aceptan encabezados en
español (`caso, actividad, inicio, fin, responsable, sistema`), separador `;` (Excel en español) y fechas
`DD/MM/AAAA HH:mm`.

## Estructura

```
packages/core     el motor: TypeScript puro, sin dependencias, corre en Node y en el navegador
packages/server   API HTTP local con valores seguros por defecto; también sirve el dashboard
packages/sdk      cliente para una API de Ghost Work local o remota
packages/cli      comando `ghostwork analyze | serve | init`
apps/dashboard    el informe web (cliente ligero, sin compilación, sin peticiones externas)
examples/         datos de ejemplo deterministas y un plugin de ejemplo
docs/             arquitectura, metodología, formato de datos y guía de protección legal
```

## Open core, licencia y marca

Este repositorio está bajo **[AGPL-3.0-or-later](LICENSE)**. Puedes usarlo, estudiarlo y modificarlo; si ofreces
una versión modificada como servicio en red, debes publicar tu código. Los plugins premium viven en un repositorio
privado aparte y se conectan por la misma [interfaz de plugins](docs/OPEN-CORE.md). Hay licencias comerciales:
ver [LICENSING.md](LICENSING.md).

"Ghost Work" y su logotipo son marcas del autor y **no** están cubiertos por la licencia del código
([TRADEMARKS.md](TRADEMARKS.md)).

La guía de protección del proyecto (registro de derechos de autor, firma de commits, higiene de seguridad) está en
[docs/legal/PROTECCION.es.md](docs/legal/PROTECCION.es.md).

## Licencia

Copyright © 2026 Alejandro Reyes. Distribuido bajo la [GNU Affero General Public License v3.0 o posterior](LICENSE).
