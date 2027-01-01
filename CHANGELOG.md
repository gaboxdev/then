# Changelog · Cambios

What changes for whoever uses Then, newest first. Earlier versions are in the [releases](https://github.com/gaboxdev/then/releases).

Lo que cambia para quien usa Then, lo más nuevo primero. Las versiones anteriores están en los [releases](https://github.com/gaboxdev/then/releases).

## 1.2.1 (2026-12-31)

- A background shell that never exits (a dev server, a tunnel, followed logs) is recognized beyond the JavaScript tools: PHP, Python, Java, Docker, kubectl, ssh. The band no longer waits for one of those, and the options come at the end of the turn.

---

- Una terminal de fondo que nunca termina (un servidor de desarrollo, un túnel, registros en vivo) se reconoce más allá de las herramientas de JavaScript: PHP, Python, Java, Docker, kubectl, ssh. La banda ya no se queda esperando una de esas, y las opciones llegan al final del turno.

## 1.2.0 (2026-12-23)

**English**

- **You can go on after the number.** A number typed alone is sent half a second later, so there is time to add to it (`2 but skip the tests`) or take it back with Backspace.
- **Esc hides the band** when the prompt is empty.
- **`!` marks what is hard to undo** (a production deploy, deleting data, a force push). Its number only ticks it; Enter confirms.
- **More ways to pick several:** `+24`, `all but 3`. The rows light up as you type, exactly the ones Enter will send. Your own numbered lists, `2 or 3`, `3 files fail` and `3 is wrong` are no longer taken for a pick.
- **A click keeps what you wrote.** With something in the prompt (`2 but skip the tests`), clicking a row ticks it beside your words, and Enter sends both.
- **The options come back with the session.** Close it, resume it, and they are there.
- **Picks from your phone count,** and so do the ones from an SDK app or Slack.
- **`/then status`** tells how it is set and changes nothing.
- **The band reads better.** The details get the room before the ornaments, emojis no longer push a row out of line, every colour has enough contrast, and it leaves a clean gap under plan-progress's bars.
- **Short terminals too.** Where four rows do not fit, the four options share one line or two: number and title.
- **Waiting on background work?** The band also says for how long.
- **Quieter.** One chime, not two, when plan-progress already rang for the same ending. A turn sent back for its options also brings the plan-progress bars it left open up to date. `claude -p` and SDK scripts get no options, no reminder and no sound.
- **One pick, one message.** A double click sends one option, and a pick that does not go through leaves the options up.
- **Shorter options** that combine better, in the order to do them. The rule is a bit longer for it: about 400 tokens.
- **Codex:** the hook also works on Node 23.6 to 24.1, where it did nothing, and inside a CommonJS project. The README adds a `matcher` that puts the rule back after a clear or a compact: copy it.

**Español**

- **Puedes seguir después del número.** Un número solo sale medio segundo después: alcanzas a agregarle algo (`2 pero sin pruebas`) o a quitarlo con Borrar.
- **Esc quita la banda** cuando el prompt está vacío.
- **`!` marca lo difícil de deshacer** (subir a producción, borrar datos, un force push). Su número solo la marca; Enter la confirma.
- **Más formas de elegir varias:** `+24`, `todas menos la 3`. Las filas se encienden mientras escribes, justo las que Enter va a mandar. Tus propias listas numeradas, `2 o 3`, `3 archivos fallan` y `la 3 no me gusta` ya no se toman como una elección.
- **Un clic no pierde lo que escribiste.** Si hay algo en el prompt (`2 pero sin pruebas`), el clic marca la fila junto a tus palabras, y Enter manda las dos cosas.
- **Las opciones vuelven con la sesión.** La cierras, la retomas y ahí están.
- **Elegir desde el celular cuenta,** y también desde una app del SDK o Slack.
- **`/then estado`** dice cómo está todo, sin cambiar nada.
- **La banda se lee mejor.** El detalle tiene espacio antes que los adornos, los emojis ya no descuadran las filas, todos los colores tienen buen contraste y queda un espacio limpio debajo de las barras de plan-progress.
- **También en terminales bajitas.** Donde no caben cuatro filas, las cuatro opciones van en una línea o dos: número y título.
- **¿Espera un trabajo de fondo?** La banda también dice hace cuánto.
- **Menos ruido.** Un sonido, no dos, cuando plan-progress ya sonó por el mismo final. Si Claude olvida las opciones, al pedírselas también se le pide poner al día las barras de plan-progress que dejó abiertas. En `claude -p` y los scripts del SDK no hay opciones, ni recordatorio, ni sonido.
- **Una elección, un mensaje.** Un doble clic manda una sola opción, y si la elección no entra, las opciones siguen ahí.
- **Opciones más cortas** que se combinan mejor, en el orden en que conviene hacerlas. Por eso la regla es un poco más larga: unos 400 tokens.
- **Codex:** el hook también sirve en Node 23.6 a 24.1, donde no hacía nada, y dentro de un proyecto CommonJS. El README trae un `matcher` que vuelve a poner la regla después de un clear o un compact: cópialo.

## 1.1.2 (2026-11-09)

- A turn waiting on background work no longer costs an extra call to ask for its options: the band says what it is waiting for, and the options come when that ends.
- A softer, shorter chime.

---

- Un turno que espera un trabajo de fondo ya no gasta una llamada extra para pedir las opciones: la banda dice qué espera, y las opciones llegan cuando termina.
- Un sonido más suave y corto.

## 1.1.1 (2026-10-28)

- A title too long for its column scrolls under the mouse, as the detail already did. A click on it still picks the option.

---

- Un título que no cabe en su columna se desplaza al pasar el mouse, como ya hacía el detalle. El clic sigue eligiendo la opción.
