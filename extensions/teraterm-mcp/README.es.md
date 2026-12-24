[![Visual Studio Marketplace](https://img.shields.io/badge/Visual%20Studio%20Marketplace-ShunsukeF.teraterm--mcp-blue?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.teraterm-mcp) [![GitHub](https://img.shields.io/badge/GitHub-vscode--chat--tools-181717?logo=github)](https://github.com/furukawa658/vscode-chat-tools) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# TERATERM-X-RAY

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.md) | [日本語](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.ja.md) | [简体中文](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.zh-CN.md) | [Español](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.es.md)

Para agentes de IA que necesitan inspeccionar y operar equipos de red, servidores o consolas serie mediante Tera Term. TERATERM-X-RAY comprueba la sesión antes de conectarse y devuelve hallazgos de seguridad deterministas con identificadores de regla antes de que un comando llegue al destino.

Tera Term no ofrece una API oficial para control externo. Esta extensión usa macros TTL temporales y `ttpmacro.exe`, y devuelve registros de sesión enmascarados a Copilot Chat. Una persona sigue siendo responsable de aprobar la llamada de la herramienta y el acceso al destino.

## Inicio rápido

1. Instale la extensión:

   ```powershell
   code --install-extension ShunsukeF.teraterm-mcp
   ```

2. Instale Tera Term 5 o 4.106+. Si `ttpmacro.exe` está fuera de las ubicaciones estándar, configure `teraterm-mcp.ttpmacroPath`.
3. Registre un acceso SSH en el Administrador de credenciales de Windows. El agente solo ve el nombre de la entrada:

   ```powershell
   cmdkey /generic:TeraTermMCP:router1 /user:admin /pass:<password>
   ```

Pida en Copilot Chat: «Haz el preflight de 192.0.2.10 con la credencial router1 y ejecuta `show version`».

## Antes y después

| Antes | Con TERATERM-X-RAY |
| :--- | :--- |
| El agente descubre durante la ejecución un destino no válido o un comando bloqueado. | `preflight_teraterm_session` informa sobre el destino, los comandos, el cifrado y las credenciales sin conectarse. |
| Las operaciones destructivas pueden llegar a la automatización del terminal. | El guard bloquea reinicio, borrado, apagado, eliminación y variantes encadenadas comunes. |
| Los registros de automatización pueden revelar credenciales. | Los registros devueltos sustituyen los secretos conocidos por `********`. |

## Herramientas MCP

| Herramienta | Resultado |
| :--- | :--- |
| `preflight_teraterm_session` | Valida el destino y los comandos sin conectarse; devuelve `ready`, `ready-with-warnings` o `blocked` con IDs de regla. |
| `list_serial_ports` | Lista los puertos COM locales. |
| `list_saved_credentials` | Lista nombres de entrada y usuario para `TeraTermMCP:<nombre>`. Nunca devuelve contraseñas. |
| `run_teraterm_session` | Se conecta por SSH, Telnet o serie, ejecuta comandos en orden y devuelve un registro enmascarado con estado. |

## Reglas de preflight

| Regla | Severidad | Condición |
| :--- | :--- | :--- |
| `TTX-001` | Error | El comando es destructivo o contiene saltos de línea o caracteres de control. |
| `TTX-002` | Aviso | Se selecciona Telnet sin cifrado de transporte. |
| `TTX-003` | Aviso | Se selecciona SSH sin una credencial guardada. |
| `TTX-004` | Error | El host, puerto, puerto COM, velocidad o nombre de credencial no es válido. |

## Seguridad y privacidad

- Las contraseñas se leen del Administrador de credenciales de Windows solo durante la ejecución y no se guardan en la configuración de la extensión.
- Solo pueden listarse o leerse credenciales cuyo nombre empieza por `TeraTermMCP:`.
- Se validan hosts, usuarios y nombres de credenciales, y se escapan las cadenas TTL para impedir la inyección de macros.
- Se comprueban los comandos peligrosos tras separadores comunes como `;`, `&&`, `||`, `|` y sustituciones de comando.
- Los archivos temporales de macro y registro se eliminan después de cada ejecución. Al agotar el tiempo, se termina el árbol de procesos de Tera Term.
- Los registros devueltos eliminan secuencias ANSI y enmascaran secretos conocidos.

## Requisitos y límites

- Solo Windows.
- Requiere Tera Term 5 o 4.106+ y `ttpmacro.exe`.
- Las contraseñas SSH no pueden contener espacios porque Tera Term las recibe como argumento de línea de comandos de una macro. Use una cuenta dedicada con privilegios mínimos.
- Las herramientas pueden operar equipos y servidores reales. Revise cada solicitud y resultado de preflight antes de aprobarla.
- La extensión no agrega una vía de aprobación desatendida ni modifica la autorización del dispositivo remoto.

## Configuración

| Configuración | Predeterminado | Finalidad |
| :--- | :--- | :--- |
| `teraterm-mcp.ttpmacroPath` | Vacío | Ruta absoluta a `ttpmacro.exe`; si está vacía, se buscan las ubicaciones estándar de Tera Term. |

## Soporte

Informe de problemas en [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues). La extensión usa la licencia [MIT](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE).
