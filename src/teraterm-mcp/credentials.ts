import { execFile } from "node:child_process";
import { assertCredentialName } from "./ttl";

export const CREDENTIAL_PREFIX = "TeraTermMCP:";

const CSHARP = `
using System;
using System.Runtime.InteropServices;
public static class TtCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public uint Flags; public uint Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist;
    public uint AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredReadW(string target, uint type, uint flags, out IntPtr cred);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool CredEnumerateW(string filter, uint flags, out uint count, out IntPtr creds);
  [DllImport("advapi32.dll")] static extern void CredFree(IntPtr buffer);
  static string B64(string s) { return Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(s ?? "")); }
  public static string Read(string target) {
    IntPtr p;
    if (!CredReadW(target, 1, 0, out p)) return "";
    try {
      CREDENTIAL c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
      string pw = c.CredentialBlobSize == 0 ? "" : Marshal.PtrToStringUni(c.CredentialBlob, (int)c.CredentialBlobSize / 2);
      return B64(c.UserName) + "," + B64(pw);
    } finally { CredFree(p); }
  }
  public static string List(string filter) {
    uint n; IntPtr arr;
    if (!CredEnumerateW(filter, 0, out n, out arr)) return "";
    try {
      string[] names = new string[n];
      for (int i = 0; i < n; i++) {
        IntPtr item = Marshal.ReadIntPtr(arr, i * IntPtr.Size);
        CREDENTIAL c = (CREDENTIAL)Marshal.PtrToStructure(item, typeof(CREDENTIAL));
        names[i] = B64(c.TargetName) + ":" + B64(c.UserName);
      }
      return string.Join(",", names);
    } finally { CredFree(arr); }
  }
}
`;

function runPowerShell(body: string, env: Record<string, string>): Promise<string> {
  const script = `$ErrorActionPreference='Stop'\nAdd-Type -TypeDefinition @'\n${CSHARP}\n'@\n${body}`;
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return new Promise((resolve, reject) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
      env: { ...process.env, ...env }, windowsHide: true, timeout: 30_000, maxBuffer: 1024 * 1024,
    }, (error, stdout) => (error ? reject(new Error("Credential Manager access failed.")) : resolve(stdout.trim())));
  });
}

const decode = (value: string) => Buffer.from(value, "base64").toString("utf8");

export function parseCredentialOutput(output: string): { user: string; password: string } | undefined {
  if (!output) return undefined;
  const [user, password] = output.split(",");
  if (user === undefined || password === undefined) return undefined;
  return { user: decode(user), password: decode(password) };
}

export function parseCredentialList(output: string): { name: string; user: string }[] {
  if (!output) return [];
  return output.split(",").filter(Boolean).flatMap((entry) => {
    const [target, user] = entry.split(":");
    if (target === undefined) return [];
    const full = decode(target);
    if (!full.startsWith(CREDENTIAL_PREFIX)) return [];
    return [{ name: full.slice(CREDENTIAL_PREFIX.length), user: user ? decode(user) : "" }];
  });
}

export async function readCredential(name: string): Promise<{ user: string; password: string }> {
  assertCredentialName(name);
  const output = await runPowerShell("[TtCred]::Read($env:TT_TARGET)", { TT_TARGET: CREDENTIAL_PREFIX + name });
  const credential = parseCredentialOutput(output);
  if (!credential) throw new Error(`Credential '${name}' was not found. Register it with: cmdkey /generic:${CREDENTIAL_PREFIX}${name} /user:<user> /pass:<password>`);
  return credential;
}

export async function listCredentials(): Promise<{ name: string; user: string }[]> {
  const output = await runPowerShell("[TtCred]::List($env:TT_FILTER)", { TT_FILTER: `${CREDENTIAL_PREFIX}*` });
  return parseCredentialList(output);
}
