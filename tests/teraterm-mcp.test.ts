import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildTtl, findDangerousCommand, preflightSession, redact, sessionStatus, ttlString, assertHost, assertCredentialName } from "../src/teraterm-mcp/ttl";
import { parseCredentialList, parseCredentialOutput } from "../src/teraterm-mcp/credentials";
import { parseSerialComm } from "../src/teraterm-mcp/ports";

const base = { prompts: ["# ", "$ "], timeoutSeconds: 10, logPath: "C:\\tmp\\s.log", commands: ["show version"] };
const b64 = (s: string) => Buffer.from(s).toString("base64");

describe("TTL builder", () => {
  test("ttlString escapes quotes and control characters", () => {
    expect(ttlString("a'b")).toBe("'a'#39'b'");
    expect(ttlString("x\ny")).toBe("'x'#10'y'");
    expect(ttlString("")).toBe("''");
  });

  test("SSH password login puts the secret only in a TTL string", () => {
    const ttl = buildTtl({ ...base, protocol: "ssh", host: "192.0.2.10", user: "admin", password: "p'w" });
    expect(ttl).toContain("/passwd=p'#39'w'");
    expect(ttl).toContain("sendln 'show version'");
    expect(ttl).toContain("MCP_STATUS:OK");
  });

  test("serial and telnet connect strings", () => {
    expect(buildTtl({ ...base, protocol: "serial", comPort: 3, baudRate: 115200 })).toContain("'/C=3 /BAUD=115200'");
    expect(buildTtl({ ...base, protocol: "telnet", host: "sw1" })).toContain("'sw1:23 /nossh'");
  });

  test("rejects injection in host, user and credential name", () => {
    expect(() => assertHost("a b; sendln 'x'")).toThrow();
    expect(() => buildTtl({ ...base, protocol: "ssh", host: "h", user: "a b", password: "x" })).toThrow();
    expect(() => assertCredentialName("../x")).toThrow();
    expect(() => buildTtl({ ...base, protocol: "ssh", host: "h", user: "u", password: "a b" })).toThrow();
  });

  test("rejects multi-line commands", () => {
    expect(() => buildTtl({ ...base, protocol: "telnet", host: "h", commands: ["a\nreload"] })).toThrow();
  });
});

describe("dangerous command guard", () => {
  test.each(["reload", "write erase", "shutdown -h now", "rm -rf /", "show ver; reload", "a && sudo reboot", "x | halt", "echo `reboot`", "delete flash:/x"])(
    "blocks %s", (command) => expect(findDangerousCommand(command)).toBeDefined());
  test.each(["show version", "ls -l", "ip addr", "cat /etc/hosts"])("allows %s", (command) => expect(findDangerousCommand(command)).toBeUndefined());
});

describe("session preflight", () => {
  test("returns endpoint, warnings and blocked commands without credentials", () => {
    const result = preflightSession({
      protocol: "telnet",
      host: "192.0.2.10",
      commands: ["show version", "reload"],
      prompts: ["> "],
      timeoutSeconds: 10,
    });

    expect(result.status).toBe("blocked");
    expect(result.endpoint).toBe("telnet://192.0.2.10:23");
    expect(result.findings).toContainEqual(expect.objectContaining({ ruleId: "TTX-001", severity: "error" }));
    expect(result.findings).toContainEqual(expect.objectContaining({ ruleId: "TTX-002", severity: "warning" }));
    expect(JSON.stringify(result)).not.toContain("password");
  });

  test("warns when SSH has no saved credential", () => {
    const result = preflightSession({
      protocol: "ssh",
      host: "switch1.example.test",
      commands: ["show version"],
      prompts: ["# "],
      timeoutSeconds: 10,
    });

    expect(result.status).toBe("ready-with-warnings");
    expect(result.endpoint).toBe("ssh://switch1.example.test:22");
    expect(result.findings).toContainEqual(expect.objectContaining({ ruleId: "TTX-003", severity: "warning" }));
  });

  test("accepts a safe SSH session with a credential", () => {
    const result = preflightSession({
      protocol: "ssh",
      host: "switch1.example.test",
      credentialName: "router1",
      commands: ["show version"],
      prompts: ["# "],
      timeoutSeconds: 10,
    });

    expect(result).toEqual({ status: "ready", endpoint: "ssh://switch1.example.test:22", findings: [] });
  });

  test.each([
    { protocol: "ssh" as const, host: "bad host", commands: ["show version"] },
    { protocol: "serial" as const, comPort: 0, commands: ["show version"] },
    { protocol: "serial" as const, comPort: 3, baudRate: 200, commands: ["show version"] },
    { protocol: "ssh" as const, host: "switch1", credentialName: "router1", commands: ["show\nversion"] },
  ])("blocks invalid preflight input: %o", (input) => {
    const result = preflightSession({
      ...input,
      prompts: ["# "],
      timeoutSeconds: 10,
    });

    expect(result.status).toBe("blocked");
    expect(result.findings).toContainEqual(expect.objectContaining({ severity: "error" }));
  });
});

describe("redaction and status", () => {
  test("masks secrets and strips ANSI", () => {
    expect(redact("\x1b[31mpass hunter2 hunter2\x1b[0m", ["hunter2"])).toBe("pass ******** ********");
  });
  test("session status markers", () => {
    expect(sessionStatus("x MCP_STATUS:OK")).toBe("ok");
    expect(sessionStatus("MCP_STATUS:TIMEOUT")).toBe("command_timeout");
    expect(sessionStatus("MCP_STATUS:CONNECT_FAILED")).toBe("connect_failed");
    expect(sessionStatus("")).toBe("unknown");
  });
});

describe("parsers", () => {
  test("COM ports", () => {
    const out = "HKEY\r\n    \\Device\\Serial0    REG_SZ    COM10\r\n    \\Device\\Serial1    REG_SZ    COM3\r\n";
    expect(parseSerialComm(out)).toEqual([{ port: "COM3", comNumber: 3 }, { port: "COM10", comNumber: 10 }]);
  });
  test("credential output and list", () => {
    expect(parseCredentialOutput(`${b64("admin")},${b64("pw")}`)).toEqual({ user: "admin", password: "pw" });
    expect(parseCredentialOutput("")).toBeUndefined();
    const list = parseCredentialList([`${b64("TeraTermMCP:r1")}:${b64("admin")}`, `${b64("Other:x")}:${b64("y")}`].join(","));
    expect(list).toEqual([{ name: "r1", user: "admin" }]);
  });
});

describe("package contract", () => {
  const dir = join(import.meta.dir, "..", "extensions");
  const manifest = JSON.parse(readFileSync(join(dir, "teraterm-mcp", "package.json"), "utf8"));
  test("manifest", () => {
    expect(manifest.name).toBe("teraterm-mcp");
    expect(manifest.displayName).toContain("TERATERM-X-RAY");
    expect(manifest.version).toBe("0.2.1");
    expect(manifest.contributes.mcpServerDefinitionProviders[0].id).toBe("shunsukef.teraterm-mcp");
    expect(manifest.os).toEqual(["win32"]);
  });
});
