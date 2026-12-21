import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

interface VaultRecord {
  secretType: string;
  placeholder: string;
  rawHash: string;
  rawValue: string;
  createdAt: string;
}

interface VaultDocument {
  version: 1;
  records: VaultRecord[];
}

interface EncryptedEnvelope {
  version: 1;
  algorithm: "aes-256-gcm";
  iv: string;
  authTag: string;
  ciphertext: string;
}

const ADDITIONAL_DATA = Buffer.from("agent-guardians-secret-vault-v1", "utf8");

function decodeKey(encoded: string): Buffer {
  let key: Buffer;
  try {
    key = Buffer.from(encoded, "base64");
  } catch {
    throw new Error("Secret Guard vault key must be base64-encoded.");
  }
  if (key.length !== 32) throw new Error("Secret Guard vault key must contain exactly 32 bytes.");
  return key;
}

export class SecretGuardVault {
  private readonly dbPath: string;
  private readonly key: Buffer;
  private records: VaultRecord[] = [];
  private closed = false;

  constructor(workspaceRoot: string, encodedKey: string) {
    this.dbPath = join(workspaceRoot, ".vscode", "agent-guardians.secret.enc");
    this.key = decodeKey(encodedKey);
    if (existsSync(this.dbPath)) this.load();
  }

  getOrCreatePlaceholder(secretType: string, rawValue: string): string {
    this.assertOpen();
    const normalizedType = secretType.toUpperCase();
    const rawHash = createHash("sha256").update(rawValue, "utf8").digest("hex");
    const existing = this.records.find((record) => record.rawHash === rawHash);
    if (existing) return existing.placeholder;

    let sequence = this.records.filter((record) => record.secretType === normalizedType).length + 1;
    let placeholder = `{{GUARDIAN:${normalizedType}:${String(sequence).padStart(2, "0")}}}`;
    while (this.records.some((record) => record.placeholder === placeholder)) {
      sequence += 1;
      placeholder = `{{GUARDIAN:${normalizedType}:${String(sequence).padStart(2, "0")}}}`;
    }

    this.records.push({
      secretType: normalizedType,
      placeholder,
      rawHash,
      rawValue,
      createdAt: new Date().toISOString(),
    });
    this.save();
    return placeholder;
  }

  resolvePlaceholder(placeholder: string): string | null {
    this.assertOpen();
    return this.records.find((record) => record.placeholder === placeholder)?.rawValue ?? null;
  }

  purge(): void {
    this.assertOpen();
    this.records = [];
    if (existsSync(this.dbPath)) unlinkSync(this.dbPath);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.key.fill(0);
    this.records = [];
  }

  private assertOpen(): void {
    if (this.closed) throw new Error("Secret Guard vault is closed.");
  }

  private load(): void {
    try {
      const envelope = JSON.parse(readFileSync(this.dbPath, "utf8")) as EncryptedEnvelope;
      if (envelope.version !== 1 || envelope.algorithm !== "aes-256-gcm") throw new Error("Unsupported envelope");
      const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(envelope.iv, "base64"), { authTagLength: 16 });
      decipher.setAAD(ADDITIONAL_DATA);
      decipher.setAuthTag(Buffer.from(envelope.authTag, "base64"));
      const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64")), decipher.final()]);
      const document = JSON.parse(plaintext.toString("utf8")) as VaultDocument;
      if (document.version !== 1 || !Array.isArray(document.records)) throw new Error("Invalid vault document");
      this.records = document.records;
      plaintext.fill(0);
    } catch {
      throw new Error("Unable to decrypt Secret Guard vault with the current workspace key.");
    }
  }

  private save(): void {
    const document: VaultDocument = { version: 1, records: this.records };
    const plaintext = Buffer.from(JSON.stringify(document), "utf8");
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv, { authTagLength: 16 });
    cipher.setAAD(ADDITIONAL_DATA);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const envelope: EncryptedEnvelope = {
      version: 1,
      algorithm: "aes-256-gcm",
      iv: iv.toString("base64"),
      authTag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    };
    mkdirSync(dirname(this.dbPath), { recursive: true });
    const temporaryPath = `${this.dbPath}.${process.pid}.tmp`;
    writeFileSync(temporaryPath, JSON.stringify(envelope), { encoding: "utf8", mode: 0o600, flag: "w" });
    if (process.platform !== "win32") chmodSync(temporaryPath, 0o600);
    renameSync(temporaryPath, this.dbPath);
    if (process.platform !== "win32") chmodSync(this.dbPath, 0o600);
    plaintext.fill(0);
    ciphertext.fill(0);
  }
}
