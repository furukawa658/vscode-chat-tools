import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { listCredentials, readCredential } from "./credentials";
import { listSerialPorts } from "./ports";
import { runSession } from "./session";
import { assertCredentialName, assertSafeCommands, preflightSession } from "./ttl";

const server = new McpServer({ name: "teraterm-xray", version: "0.2.1" });
const text = (value: unknown, isError = false) => ({ isError, content: [{ type: "text" as const, text: JSON.stringify(value) }] });

server.registerTool("list_serial_ports", {
  title: "List serial COM ports",
  description: "List COM ports available on this Windows PC. Read-only.",
  inputSchema: {},
}, async () => {
  try { return text({ ports: await listSerialPorts() }); } catch (error) { return text({ error: (error as Error).message }, true); }
});

server.registerTool("list_saved_credentials", {
  title: "List saved credential names",
  description: "List names and user names of Windows Credential Manager entries registered as 'TeraTermMCP:<name>'. Passwords are never returned.",
  inputSchema: {},
}, async () => {
  try { return text({ credentials: await listCredentials() }); } catch (error) { return text({ error: (error as Error).message }, true); }
});

server.registerTool("preflight_teraterm_session", {
  title: "Preflight a Tera Term session",
  description: "Validate the endpoint, command safety, encryption and SSH credential selection without connecting to the target.",
  inputSchema: {
    protocol: z.enum(["ssh", "telnet", "serial"]),
    host: z.string().max(253).optional().describe("Host name or IP address (ssh/telnet)"),
    port: z.number().int().min(1).max(65535).optional(),
    comPort: z.number().int().min(1).max(256).optional().describe("COM port number (serial), e.g. 3 for COM3"),
    baudRate: z.number().int().min(300).max(4000000).default(9600),
    credentialName: z.string().max(64).optional().describe("Credential Manager entry name to use for SSH password login"),
    commands: z.array(z.string().max(1000)).min(1).max(50),
    prompts: z.array(z.string().min(1).max(64)).min(1).max(10).default(["# ", "$ ", "> "]),
    timeoutSeconds: z.number().int().min(1).max(300).default(30),
  },
}, async (input) => {
  try { return text(preflightSession(input)); } catch (error) { return text({ error: (error as Error).message }, true); }
});

server.registerTool("run_teraterm_session", {
  title: "Run commands through Tera Term",
  description: "Connect with Tera Term (SSH, Telnet or serial), run the given commands in order, and return the masked session log. Dangerous commands (reload, write erase, shutdown, rm -rf, ...) are blocked. SSH logins use a Credential Manager entry named by credentialName.",
  inputSchema: {
    protocol: z.enum(["ssh", "telnet", "serial"]),
    host: z.string().max(253).optional().describe("Host name or IP address (ssh/telnet)"),
    port: z.number().int().min(1).max(65535).optional(),
    comPort: z.number().int().min(1).max(256).optional().describe("COM port number (serial), e.g. 3 for COM3"),
    baudRate: z.number().int().min(300).max(4000000).default(9600),
    credentialName: z.string().max(64).optional().describe("Credential Manager entry 'TeraTermMCP:<name>' used for SSH password login"),
    commands: z.array(z.string().max(1000)).min(1).max(50),
    prompts: z.array(z.string().min(1).max(64)).min(1).max(10).default(["# ", "$ ", "> "]).describe("Prompt strings that signal command completion"),
    timeoutSeconds: z.number().int().min(1).max(300).default(30).describe("Per-wait timeout"),
  },
}, async (input) => {
  try {
    assertSafeCommands(input.commands);
    let user: string | undefined;
    let password: string | undefined;
    if (input.credentialName) {
      const credential = await readCredential(assertCredentialName(input.credentialName));
      user = credential.user;
      password = credential.password;
    }
    const waits = input.commands.length + 1;
    const hardTimeoutMs = (input.timeoutSeconds * waits + 30) * 1000;
    const result = await runSession({
      protocol: input.protocol, host: input.host, port: input.port, comPort: input.comPort, baudRate: input.baudRate,
      user, password, commands: input.commands, prompts: input.prompts, timeoutSeconds: input.timeoutSeconds,
    }, hardTimeoutMs);
    return text(result, result.status !== "ok");
  } catch (error) {
    return text({ error: (error as Error).message }, true);
  }
});

server.connect(new StdioServerTransport()).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
