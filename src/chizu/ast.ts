import { extname, join } from "node:path";
import Parser from "web-tree-sitter";

type Node = Parser.SyntaxNode;

export type AstSymbolKind = "namespace" | "class" | "interface" | "record" | "struct" | "method" | "function" | "property";

export interface AstSymbol {
  name: string;
  kind: AstSymbolKind;
  signature: string;
  startLine: number;
  endLine: number;
  startIndex: number;
  endIndex: number;
  children: AstSymbol[];
}

export interface AstExtraction {
  status: "ready" | "unsupported";
  language: string | null;
  hasSyntaxErrors: boolean;
  symbols: AstSymbol[];
  imports?: string[];
}

interface LanguageSpec {
  id: string;
  wasmFile: string;
  symbolTypes: ReadonlySet<string>;
  delimiter: "{" | ":";
}

interface LoadedLanguage {
  language: Parser.Language;
  spec: LanguageSpec;
}

const languageSpecs: Record<string, LanguageSpec> = {
  ".ts": {
    id: "typescript",
    wasmFile: "tree-sitter-typescript.wasm",
    delimiter: "{",
    symbolTypes: new Set([
      "class_declaration",
      "interface_declaration",
      "type_alias_declaration",
      "method_definition",
      "function_declaration",
      "generator_function_declaration",
      "variable_declarator",
    ]),
  },
  ".tsx": {
    id: "tsx",
    wasmFile: "tree-sitter-tsx.wasm",
    delimiter: "{",
    symbolTypes: new Set([
      "class_declaration",
      "interface_declaration",
      "type_alias_declaration",
      "method_definition",
      "function_declaration",
      "generator_function_declaration",
      "variable_declarator",
    ]),
  },
  ".js": {
    id: "javascript",
    wasmFile: "tree-sitter-javascript.wasm",
    delimiter: "{",
    symbolTypes: new Set(["class_declaration", "method_definition", "function_declaration", "variable_declarator"]),
  },
  ".jsx": {
    id: "javascript-jsx",
    wasmFile: "tree-sitter-javascript.wasm",
    delimiter: "{",
    symbolTypes: new Set(["class_declaration", "method_definition", "function_declaration", "variable_declarator"]),
  },
  ".py": {
    id: "python",
    wasmFile: "tree-sitter-python.wasm",
    delimiter: ":",
    symbolTypes: new Set(["class_definition", "function_definition"]),
  },
  ".cs": {
    id: "csharp",
    wasmFile: "tree-sitter-c_sharp.wasm",
    delimiter: "{",
    symbolTypes: new Set([
      "namespace_declaration",
      "class_declaration",
      "interface_declaration",
      "record_declaration",
      "struct_declaration",
      "constructor_declaration",
      "method_declaration",
      "property_declaration",
    ]),
  },
};

export class MultiLanguageAst {
  private parser?: Parser;
  private readonly loaded = new Map<string, LoadedLanguage>();
  private readonly loading = new Map<string, Promise<LoadedLanguage>>();
  private initPromise?: Promise<void>;

  constructor(private readonly wasmDir: string) {}

  async init(): Promise<void> {
    this.initPromise ??= (async () => {
      await Parser.init({ locateFile: (fileName: string) => join(this.wasmDir, fileName) });
      this.parser = new Parser();
    })();
    await this.initPromise;
  }

  isSupported(filePath: string): boolean {
    return extname(filePath).toLowerCase() in languageSpecs;
  }

  async extract(filePath: string, source: string): Promise<AstExtraction> {
    const spec = languageSpecs[extname(filePath).toLowerCase()];
    if (!spec) return { status: "unsupported", language: null, hasSyntaxErrors: false, symbols: [], imports: [] };
    await this.init();
    const loaded = await this.loadLanguage(spec);
    this.parser!.setLanguage(loaded.language);
    const tree = this.parser!.parse(source);
    if (!tree) throw new Error(`Tree-sitter failed to parse ${filePath}`);

    try {
      const symbols = this.flattenSymbols(tree.rootNode, source, spec);
      const roots = this.buildHierarchy(symbols);
      return {
        status: "ready",
        language: spec.id,
        hasSyntaxErrors: tree.rootNode.hasError,
        symbols: roots,
        imports: this.extractImports(tree.rootNode, spec.id),
      };
    } finally {
      tree.delete();
    }
  }

  dispose(): void {
    this.loaded.clear();
    this.parser?.delete();
    this.parser = undefined;
    this.initPromise = undefined;
  }

  private async loadLanguage(spec: LanguageSpec): Promise<LoadedLanguage> {
    const cached = this.loaded.get(spec.id);
    if (cached) return cached;
    let pending = this.loading.get(spec.id);
    if (!pending) {
      pending = Parser.Language.load(join(this.wasmDir, spec.wasmFile)).then((language) => {
        const loaded = { language, spec };
        this.loaded.set(spec.id, loaded);
        this.loading.delete(spec.id);
        return loaded;
      });
      this.loading.set(spec.id, pending);
    }
    return await pending;
  }

  private extractImports(root: Node, language: string): string[] {
    const imports = new Set<string>();
    const visit = (node: Node) => {
      if (["typescript", "tsx", "javascript", "javascript-jsx"].includes(language) && node.type === "import_statement") {
        const value = node.childForFieldName("source")?.text.replace(/^['\"]|['\"]$/g, "");
        if (value) imports.add(value);
      }
      if (language === "python" && ["import_from_statement", "import_statement"].includes(node.type)) {
        const value = node.childForFieldName("module_name")?.text;
        if (value) imports.add(value.replaceAll(".", "/"));
      }
      if (language === "csharp" && node.type === "using_directive") {
        const text = node.text.replace(/^using\s+/, "").replace(/;$/, "").trim();
        if (text) imports.add(text);
      }
      for (const child of node.namedChildren) visit(child);
    };
    visit(root);
    return [...imports].sort();
  }

  private flattenSymbols(root: Node, source: string, spec: LanguageSpec): AstSymbol[] {
    const found: AstSymbol[] = [];
    const visit = (node: Node) => {
      if (spec.symbolTypes.has(node.type)) {
        const symbol = this.toSymbol(node, source, spec);
        if (symbol) found.push(symbol);
      }
      for (const child of node.namedChildren) visit(child);
    };
    visit(root);
    return found.sort((left, right) => left.startIndex - right.startIndex || right.endIndex - left.endIndex);
  }

  private toSymbol(node: Node, source: string, spec: LanguageSpec): AstSymbol | undefined {
    if (node.type === "variable_declarator") {
      const value = node.childForFieldName("value");
      if (!value || !["arrow_function", "function_expression"].includes(value.type)) return undefined;
    }
    const nameNode = node.childForFieldName("name");
    const name = nameNode?.text || (node.type === "constructor_declaration" ? this.enclosingClassName(node) : "");
    if (!name) return undefined;
    const kind = this.symbolKind(node, spec.id);
    if (!kind) return undefined;
    return {
      name,
      kind,
      signature: this.signature(source, node, spec.delimiter),
      startLine: node.startPosition.row,
      endLine: node.endPosition.row,
      startIndex: node.startIndex,
      endIndex: node.endIndex,
      children: [],
    };
  }

  private symbolKind(node: Node, language: string): AstSymbolKind | undefined {
    switch (node.type) {
      case "namespace_declaration": return "namespace";
      case "class_declaration": return "class";
      case "interface_declaration": return "interface";
      case "record_declaration": return "record";
      case "struct_declaration": return "struct";
      case "type_alias_declaration": return "interface";
      case "constructor_declaration":
      case "method_declaration":
      case "method_definition":
        return "method";
      case "property_declaration": return "property";
      case "function_definition":
        return language === "python" ? "function" : undefined;
      case "function_declaration":
      case "generator_function_declaration":
      case "variable_declarator":
        return "function";
      case "class_definition": return "class";
      default: return undefined;
    }
  }

  private buildHierarchy(flat: AstSymbol[]): AstSymbol[] {
    const roots: AstSymbol[] = [];
    const stack: AstSymbol[] = [];
    for (const symbol of flat) {
      while (stack.length > 0 && symbol.startIndex >= stack[stack.length - 1].endIndex) stack.pop();
      const parent = stack[stack.length - 1];
      if (!parent) roots.push(symbol);
      else {
        if (symbol.kind === "function" && ["class", "record", "interface", "struct"].includes(parent.kind)) {
          symbol.kind = "method";
        }
        parent.children.push(symbol);
      }
      stack.push(symbol);
    }
    return roots;
  }

  private signature(source: string, node: Node, delimiter: "{" | ":"): string {
    const raw = source.slice(node.startIndex, node.endIndex);
    const lines = raw.split(/\r?\n/).slice(0, 7);
    const collected: string[] = [];
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (delimiter === ":" && line.endsWith(":")) {
        collected.push(line.slice(0, -1).trim());
        break;
      }
      if (delimiter === "{") {
        const bodyAt = line.indexOf("{");
        if (bodyAt >= 0) {
          const before = line.slice(0, bodyAt).trim();
          if (before) collected.push(before);
          break;
        }
        if (line.includes("=>")) {
          collected.push(line.slice(0, line.indexOf("=>")).trim());
          break;
        }
        if (line.endsWith(";")) {
          collected.push(line.slice(0, -1).trim());
          break;
        }
      }
      collected.push(line);
    }
    return collected.join(" ").replace(/\s+/g, " ").trim();
  }

  private enclosingClassName(node: Node): string {
    let parent = node.parent;
    while (parent) {
      if (["class_declaration", "record_declaration", "struct_declaration"].includes(parent.type)) {
        return parent.childForFieldName("name")?.text ?? "";
      }
      parent = parent.parent;
    }
    return "";
  }
}
