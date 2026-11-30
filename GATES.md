# Chizu Full Implementation Gates

- [x] G1 TypeScript、TSX、Python、C#をTree-sitter WASMで解析できる
  CHECK: `bun test tests/chizu-ast.test.ts`
  RESULT: Chizu suite 59 pass, 2 skip, 0 fail
- [x] G2 ASTキャッシュは文書版、mtime、削除、保存で無効化される
  CHECK: `bun test tests/chizu-cache.test.ts`
  RESULT: Chizu suite 59 pass, 2 skip, 0 fail
- [x] G3 階層.gitignoreとデフォルト除外を適用し、主要シンボルを地図へ表示する
  CHECK: `bun test tests/chizu-project-tree.test.ts`
  RESULT: Chizu suite 59 pass, 2 skip, 0 fail
- [x] G4 呼び出し木は経路単位で循環を判定し、同一シンボルを別経路から再展開する
  CHECK: `bun test tests/chizu-callers.test.ts`
  RESULT: Chizu suite 59 pass, 2 skip, 0 fail
- [x] G5 Git diffから変更シンボルを特定し、呼び出し影響を返す
  CHECK: `bun test tests/chizu-diff.test.ts`
  RESULT: Chizu suite 59 pass, 2 skip, 0 fail
- [x] G6 依存グラフ、PageRank、循環、レイヤー違反を返す
  CHECK: `bun test tests/chizu-graph.test.ts`
  RESULT: Chizu suite 59 pass, 2 skip, 0 fail
- [x] G7 編集ツールはシンボル範囲を更新し、構文とDiagnosticsを返す
  CHECK: `bun test tests/chizu-edit.test.ts`
  RESULT: Chizu suite 59 pass, 2 skip, 0 fail
- [x] G8 型定義、Resources、PromptsがMCPから利用できる
  CHECK: `bun test tests/chizu-mcp.test.ts`
  RESULT: Chizu suite 59 pass, 2 skip, 0 fail
- [x] G9 全TypeScriptと全テストが成功する
  CHECK: `bun x tsc --noEmit && bun test tests`
  RESULT: diagnostics 0, 59 pass, 2 skip, 0 fail
- [x] G10 ChizuとPackをビルド・VSIX化し、必須JS/WASMが含まれる
  CHECK: `bun run build && node scripts/verify-chizu-vsix.mjs`
  RESULT: build completed, `CHIZU_VSIX_OK`, Chizu Extension Host smoke exit 0
