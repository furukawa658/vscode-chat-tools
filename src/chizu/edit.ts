import type { AstSymbol } from "./ast";

function flatten(symbols: readonly AstSymbol[]): AstSymbol[] {
  return symbols.flatMap((symbol) => [symbol, ...flatten(symbol.children)]);
}

export interface SymbolReplacement {
  text: string;
  startIndex: number;
  oldEndIndex: number;
}

export function findUniqueSymbol(symbols: readonly AstSymbol[], symbolName: string): AstSymbol {
  const matches = flatten(symbols).filter((symbol) => symbol.name === symbolName);
  if (matches.length === 0) throw new Error(`Symbol not found: ${symbolName}`);
  if (matches.length > 1) throw new Error(`Symbol name matches multiple declarations: ${symbolName}`);
  return matches[0];
}

export function replaceSymbolText(source: string, symbols: readonly AstSymbol[], symbolName: string, replacement: string): SymbolReplacement {
  const symbol = findUniqueSymbol(symbols, symbolName);
  return {
    text: `${source.slice(0, symbol.startIndex)}${replacement}${source.slice(symbol.endIndex)}`,
    startIndex: symbol.startIndex,
    oldEndIndex: symbol.endIndex,
  };
}
