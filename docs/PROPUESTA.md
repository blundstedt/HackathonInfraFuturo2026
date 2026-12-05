# Propuesta: el auditor de ventas del agricultor por WhatsApp

> Nombre de trabajo: **Trato Justo** (cambiable; lo decide Benja).
> Idea original: `propuesta1_benja_main.md`. Este documento la formaliza para construir y presentar.

## 1. En una frase
Un agente de WhatsApp que acompaña al pequeño agricultor en la venta de su cosecha: compara las ofertas que le llegan, recuerda lo que acordó y revisa la liquidación contra ese acuerdo, para mostrarle cualquier cobro que nadie aceptó.

## 2. Track y encaje
Track 04, Industrias Olvidadas ([definición](https://hackinfrafuturo.cl/welcome#26)):
- **Sin computador ni teclado:** todo ocurre en WhatsApp, con audios y fotos.
- **Superpoderes al chico:** el agricultor recibe el análisis comercial que tendría una empresa grande.
- **Agentes de principio a fin:** el agente pide los datos que faltan, verifica al comprador, guarda el acuerdo y prepara el reclamo.

## 3. Problema
- La pequeña agricultura que abastece el mercado interno vende sobre todo a través de **acopiadores e intermediarios**, centrales de abastecimiento y ferias mayoristas ([ODEPA, comercialización hortofrutícola en la pequeña agricultura](https://www.odepa.gob.cl/publicaciones/articulos/comercializacion-de-productos-hortofruticolas-en-la-pequena-agricultura-2012)).
- Las ofertas llegan en formatos que no se comparan fácil: por caja o malla, retiro en el predio o entrega en bodega, con flete y rechazo por cuenta del agricultor o del comprador.
- El agricultor decide al teléfono y semanas después recibe una **liquidación** con descuentos (rechazo, embalaje, flete, comisiones) que rara vez se revisan contra lo acordado.
- Escala: INDAP atiende a **261.068 usuarios** ([estudio INDAP 2023, p. de resumen](https://indap.gob.cl/sites/default/files/2024-12/EstudioDDA-INDAP2023.pdf)).
- **POR CONFIRMAR con el testimonio:** con qué frecuencia aparecen cobros no acordados y de qué monto. Es el dato duro que falta (ver `FALENCIAS.md`, punto 2).

## 4. Usuario y comprador
- **Usuario:** el pequeño agricultor hortícola (primer caso: cebolla) que vende a acopiadores. Usa WhatsApp y manda audios.
- **Quien lo acompaña:** el asesor PRODESAL o municipal (el perfil del papá de Benja). Ve los casos en el panel web.
- **Quien paga (hipótesis):** municipios y PRODESAL/INDAP como herramienta para sus asesores, y cooperativas. Gratis para el agricultor.

## 5. Flujo principal (lo que se construye)
1. **Oferta:** el agricultor reenvía o dicta dos ofertas. El agente transcribe el audio (ElevenLabs), extrae las condiciones (IA) y pregunta lo que falta: volumen, kilos por malla, costo del flete y si le pagan solo lo aceptado.
2. **Contexto:** el agente agrega el precio de referencia semanal de ODEPA y, si existen, los precios que publica el comprador (Firecrawl). También busca al comprador en fallos civiles del Poder Judicial y la norma aplicable de la Ley 20.656 (Croma).
3. **Comparación:** el motor determinista calcula el neto de cada oferta y el **umbral de rechazo** ("la B te conviene si te rechazan menos de 5,9%"). La respuesta llega en texto y en audio.
4. **Acuerdo:** el agricultor elige y dicta el acuerdo. Queda guardado como versión del **expediente vivo** del caso.
5. **Liquidación:** el agricultor manda la foto de la liquidación. El agente lee las líneas, **pide confirmar** los números y concilia contra el acuerdo.
6. **Hallazgo:** "Los kilos coinciden, pero te descontaron $86.400 por embalaje que no estaba en el acuerdo. Con ese cobro, la oferta A te habría convenido más." El agente prepara un mensaje de reclamo para reenviar al comprador.
7. **Panel web:** el asesor ve el caso con ofertas, acuerdo, liquidación, observaciones y versiones.

**Fuera del MVP:** señal de siembra por zona, envío automático al comprador, varios productos por caso, IVA y retenciones reales, autenticación de usuarios.

## 6. Caso dorado (el de la demo)
Datos completos en `data/casos/caso_cebolla.json`. Montos sin IVA (simplificación de la demo).
- 9.000 kg de cebolla.
- **Oferta A (acopiador):** $5.400 por malla de 18 kg, retira en el predio y paga todo lo cargado: $2.700.000.
- **Oferta B (comercializadora):** $340 por kg entregado en bodega, flete de $180.000 por cuenta del agricultor, paga solo los kilos aceptados.
- **Umbral:** B conviene si el rechazo es menor a **5,88%**.
- **Liquidación de B:** 360 kg rechazados (4%), 8.640 kg × $340 = $2.937.600, menos **"embalaje" $86.400 no acordado** = $2.851.200.
- **Hallazgo:** sin el cobro, B deja $2.757.600 netos de flete (mejor que A). Con el cobro deja $2.671.200 (peor que A). **El cobro oculto dio vuelta la decisión.**
- **Momento del jurado:** un juez dicta "el flete subió a $250.000" → el umbral baja a 3,59% y, con 4% de rechazo, B deja de convenir.

## 7. Por qué es distinto
| Alternativa | Qué hace | Qué no hace |
|---|---|---|
| [Instacrops](https://www.df.cl/df-lab/innovacion-y-startups/instacrops-ampliara-su-portafolio-de-agentes-de-ia-que-operan-por-whatsapp), Miido | Agentes agronómicos por WhatsApp (heladas, poda, registro de campo). | No revisan la venta. |
| ODEPA (boletines, consulta de precios) | Informa precios mayoristas. | No compara ofertas reales ni revisa liquidaciones. |
| Asesor PRODESAL | Conoce el rubro. | Tiene poco tiempo para revisar a mano cada liquidación. |

## 8. Impacto que se puede medir
- Pesos recuperados por cobros no acordados (solo cuentan si el comprador corrige).
- Decisiones de venta en las que el agente cambió la elección.
- Minutos de asesor ahorrados por caso revisado.

## 9. Rúbrica (estimación para priorizar, no oficial)
| Criterio | Nota | Qué la sube |
|---|---|---|
| Impacto 35% | 7,5 | Testimonio real y un monto recuperado concreto. |
| Creatividad 25% | 7 | Abrir con el auditor (cobro oculto), no con la calculadora. |
| Funcionalidad 25% | 8 | Flujo completo por WhatsApp más el simulador de respaldo. |
| Complejidad 15% | 6,5 | Extracción multimodal, motor determinista, expediente versionado y verificaciones externas. |
| **Ponderado** | **7,4** | |
