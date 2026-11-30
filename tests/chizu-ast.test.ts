import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { MultiLanguageAst } from "../src/chizu/ast";

const wasmDir = join(tmpdir(), "chizu-wasm-test");
const ast = new MultiLanguageAst(wasmDir);

beforeAll(async () => {
  mkdirSync(wasmDir, { recursive: true });
  const packageRoot = join(import.meta.dir, "..", "node_modules");
  copyFileSync(join(packageRoot, "web-tree-sitter", "tree-sitter.wasm"), join(wasmDir, "tree-sitter.wasm"));
  for (const file of ["tree-sitter-typescript.wasm", "tree-sitter-tsx.wasm", "tree-sitter-javascript.wasm", "tree-sitter-python.wasm", "tree-sitter-c_sharp.wasm"]) {
    copyFileSync(join(packageRoot, "tree-sitter-wasms", "out", file), join(wasmDir, file));
  }
  await ast.init();
});

afterAll(() => {
  ast.dispose();
  rmSync(wasmDir, { recursive: true, force: true });
});

describe("Chizu multi-language AST", () => {
  test("extracts TypeScript classes, methods, and arrow functions", async () => {
    const result = await ast.extract("src/order.ts", `
export class OrderService {
  constructor(private repo: Repository) {}
  async createOrder(input: CreateOrder): Promise<Order> {
    return this.repo.save(input);
  }
}
export const calculateTax = (amount: number): number => amount * 0.1;
`);
    expect(result.status).toBe("ready");
    expect(result.symbols[0]).toMatchObject({ name: "OrderService", kind: "class", startLine: 1 });
    expect(result.symbols[0].children.map((symbol) => symbol.name)).toEqual(["constructor", "createOrder"]);
    expect(result.symbols.at(-1)).toMatchObject({ name: "calculateTax", kind: "function", startLine: 7 });
  });

  test("extracts TSX components with the TSX grammar", async () => {
    const result = await ast.extract("src/Badge.tsx", "export function Badge({ label }: Props) { return <span>{label}</span>; }\n");
    expect(result.status).toBe("ready");
    expect(result.language).toBe("tsx");
    expect(result.symbols[0].name).toBe("Badge");
  });

  test("extracts Python classes and methods", async () => {
    const result = await ast.extract("services/order.py", `class OrderService:\n    def create_order(self, user_id: str) -> str:\n        return user_id\n`);
    expect(result.status).toBe("ready");
    expect(result.symbols[0]).toMatchObject({ name: "OrderService", kind: "class", startLine: 0 });
    expect(result.symbols[0].children[0]).toMatchObject({ name: "create_order", kind: "method", startLine: 1 });
  });

  test("extracts C# namespace, class, record, constructor, and method", async () => {
    const result = await ast.extract("Api/OrderEndpoint.cs", `namespace Sample;\npublic record Order(string Id);\npublic class Handler {\n  public Handler() {}\n  public void Run() {}\n}\n`);
    expect(result.status).toBe("ready");
    expect(result.symbols.map((symbol) => symbol.name)).toEqual(["Order", "Handler"]);
    expect(result.symbols[1].children.map((symbol) => symbol.name)).toEqual(["Handler", "Run"]);
  });

  test("reports syntax errors and unsupported languages", async () => {
    const broken = await ast.extract("src/broken.ts", "export function broken( {\n");
    expect(broken.status).toBe("ready");
    expect(broken.hasSyntaxErrors).toBe(true);
    const unsupported = await ast.extract("README.md", "# heading\n");
    expect(unsupported.status).toBe("unsupported");
    expect(unsupported.symbols).toEqual([]);
  });
});
