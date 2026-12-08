# Tera Term MCP

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.md) | [日本語](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.ja.md) | [简体中文](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.zh-CN.md) | [Español](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.es.md)

Permite que Copilot Chat opere equipos de red, servidores y consolas serie mediante **Tera Term**, manteniendo a una persona en el circuito (AI-IN-THE-LOOP).

Tera Term no ofrece una API oficial para control externo. Esta extensión usa su vía de automatización admitida: genera una macro TTL temporal, la ejecuta con `ttpmacro.exe`, lee el registro de la sesión, enmascara los secretos y devuelve el resultado al agente.

## Herramientas

| Herramienta | Qué hace |
| :--- | :--- |
| `list_serial_ports` | Lista los puertos COM de este PC (solo lectura). |
| `list_saved_credentials` | Lista las entradas `TeraTermMCP:<nombre>` del Administrador de credenciales de Windows. Nunca devuelve contraseñas. |
| `run_teraterm_session` | Se conecta por SSH, Telnet o serie, ejecuta los comandos en orden y devuelve el registro enmascarado con un estado (`ok`, `connect_failed`, `command_timeout`). |

## Configuración

1. Instale Tera Term 5 (o 4.106+). La extensión busca en las carpetas de instalación estándar; si no, defina `teraterm-mcp.ttpmacroPath`.
2. Registre una vez el acceso SSH. La IA solo ve el nombre:

   ```powershell
   cmdkey /generic:TeraTermMCP:router1 /user:admin /pass:<contraseña>
   ```

3. Pida en Copilot Chat, por ejemplo: «Ejecuta `show version` en 192.0.2.10 con la credencial router1».

## Seguridad

- La contraseña se lee del Administrador de credenciales en tiempo de ejecución, no se guarda en la configuración y se reemplaza por `********` en los registros devueltos.
- Solo se pueden leer credenciales con el prefijo `TeraTermMCP:`.
- Se validan host, usuario y nombre de credencial, y las cadenas TTL se escapan para evitar la inyección de macros.
- Se bloquean comandos como `reload`, `write erase`, `shutdown` y `rm -rf`, también tras `;`, `&&`, `||` o `|`.
- Los archivos temporales de macro y registro se eliminan en cada ejecución; al agotar el tiempo se termina todo el árbol de procesos de Tera Term.

## Límites

- Solo Windows. No se admiten contraseñas con espacios.
- La contraseña llega a `ttpmacro` como argumento de línea de comandos dentro de la macro temporal; use una cuenta dedicada con privilegios mínimos.

## Licencia

MIT
