export type ContractCategory = "signature" | "code" | "dto" | "database" | "http" | "generated";

export interface ContractMentions {
  categories: ContractCategory[];
  terms: string[];
  environments: string[];
}

const CONTRACT_PATTERNS: [ContractCategory, RegExp][] = [
  ["signature", /シグネチャ|\bsignatures?\b|引数|パラメーター?|\bparameters?\b|コンストラクター?|\bconstructors?\b|メソッド|\bmethods?\b|戻り値|return type|\binterface\b|インターフェ[ー]?ス|公開API|public API|共通部品|置き換え|リポジトリ(?:へ|に)|\bI[A-Z][A-Za-z]+(?:<[^>]{0,100}>)?/g],
  ["code", /(?<![\w*.\/-])[\w*.\/-]{1,200}\.(?:cs|tsx?|rs|py|java|go|kt|rb|php|swift|vb)\b/g],
  ["dto", /\bDTO\b|リクエスト型|レスポンス型|request body|response body|\bschema\b/gi],
  ["database", /テーブル定義|DB定義|DB列|\bcolumns?\b|列の(?:追加|削除|型)|スキーマ|\bmigrations?\b|マイグレーション|rowversion|\bdecimal\b|精度|データ型|型変換|\bconverter\b/gi],
  ["http", /\bHTTP\b|\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/|\bETag\b|If-Match|ステータスコード|status code|OpenAPI|エンドポイント|\bendpoints?\b|\b[1-5]\d\d\s*(?:を返|response)/g],
  ["generated", /自動生成|\bgenerated\b|\bNSwag\b|生成物|\bcodegen\b/gi],
];

const ENVIRONMENT_PATTERN = /\bProduction\b|\bStaging\b|\bDevelopment\b|\bSQLite\b|\bSQL ?Server\b|\bPostgreSQL\b|\bMySQL\b|\bAzure(?: SQL)?\b|\bWindows\b|\bLinux\b|\bmacOS\b|\bChrome\b|\bEdge\b|\bFirefox\b|\bSafari\b|\bDocker\b|本番|ステージング|開発環境|検証環境|ポータブル/gi;

function unique(values: string[]): string[] {
  const seen = new Map<string, string>();
  for (const value of values) {
    const key = value.toLowerCase().replace(/\s+/g, "");
    if (!seen.has(key)) seen.set(key, value);
  }
  return [...seen.values()];
}

export function environmentsIn(text: string): string[] {
  return unique(text.match(ENVIRONMENT_PATTERN) ?? []);
}

export function findContracts(text: string): ContractMentions {
  const categories: ContractCategory[] = [];
  const terms: string[] = [];
  for (const [category, pattern] of CONTRACT_PATTERNS) {
    const found = text.match(pattern);
    if (!found) continue;
    categories.push(category);
    if (category !== "code") for (const term of found) terms.push(term);
  }
  return { categories, terms: unique(terms).slice(0, 12), environments: environmentsIn(text) };
}
