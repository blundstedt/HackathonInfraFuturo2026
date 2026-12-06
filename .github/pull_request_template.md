## Resumen general

<!-- En 3 a 5 líneas y en lenguaje simple, para cualquier persona del equipo: qué se hizo y por qué. -->
<resumen>

## Qué hace este PR

<!-- Qué cambia para el agricultor, el asesor o quien use Acordao. -->
- <cambio visible>

## Archivos tocados

<!-- Lista de archivos o carpetas y el motivo de cada cambio. -->
- `<archivo>`: <motivo>

## Cómo verificarlo (instrucciones para tu IA)

Copia este bloque y pégaselo a tu IA:

```
Eres revisor de este PR del proyecto Acordao. No edites ni hagas push.
1) Trae la rama <rama> en un worktree aparte y lee AGENTS.md.
2) Corre npm install, npm run build, los tests del motor (npm test) y npm run test:conversacion, desde web/.
3) Comprueba estos comportamientos: <caso: entrada → resultado esperado>.
4) Revisa las reglas: montos solo en web/lib/motor, sin claves en el diff, sin tocar áreas ajenas,
   caso dorado (5,88% ≈ 530 kg, $86.400, 3,59% con flete de $250k).
5) Responde APROBAR o PEDIR CAMBIOS, con lo que probaste y los problemas encontrados (archivo y línea).
```

## Riesgos conocidos

- <riesgo o "ninguno">
