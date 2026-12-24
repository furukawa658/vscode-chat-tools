[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.block-move.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.block-move) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.block-move.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.block-move) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Block Move: YAMLとJSONCの構造ブロックを移動する

YAMLの配列要素やJSON/JSONCの配列要素を、付随コメントと書式を保ったまま並べ替えたい開発者向けである。Block Moveは個別の行ではなく、解析した構造単位を通常のテキストエディターで移動する。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/block-move/README.md)

> デモ素材: Block MoveのワークフローGIFは未公開である。

## Quick start

1. `ext install ShunsukeF.block-move`でインストールし、必要ならVS Codeを再読み込みする。
2. JSON、JSONC、YAML、YMLを通常のテキストエディターまたは構造エディターで開く。
3. 構造エディターを使う場合、エディター右上のBlock Moveアイコン、Explorerの右クリックメニュー、または`Open With...`から`Block Move`を選ぶ。
4. 対象要素を選び、`Alt+Up`または`Alt+Down`で移動する。原文の直接編集も構造エディターで行える。
5. 通常のテキストエディターへ戻るには、`Open Source`を選ぶ。

## 構造エディター

- 左側の構造一覧からJSON配列要素またはYAMLシーケンス要素を選べる。
- 右側のSource欄で、通常のテキストと同様に文書を直接編集できる。
- 文書の保存、構文エラー表示、VS CodeのUndo/Redo、外部変更の同期に対応する。
- 無効な入力中は原文を保持し、構造一覧だけを停止する。構文を戻すと再解析する。

## 保持する内容

- 区切り空行がない場合、YAMLの先頭コメントとインラインコメントを要素と一緒に移動する。
- 空行で区切ったセクションコメントは元の位置に残す。
- 空行、インデント、引用符、改行、関係しない本文を維持する。
- JSON/JSONCのカンマを移動先へ再配置する。
- 無効な入力は変更せず、適用前に変換後を再解析する。
- 1回のWorkspace Editを適用するため、Undo1回で元の順序へ戻せる。

## 要件、プライバシー、制限

- VS Code 1.105.0以降が必要である。UI拡張として動作し、未信頼ワークスペースでは利用できない。
- コマンドは上移動と下移動の2つ、既定ショートカットは`Alt+Up`と`Alt+Down`である。設定キーはない。
- 解析と編集はVS Code内でローカル処理し、文書内容をリモートへ送らない。
- カーソルが対応する構造ブロック外なら、VS Code標準の行移動へフォールバックする。
- 対応範囲はYAMLシーケンス項目、JSON配列要素、JSONC配列要素である。別の文書モデルやWebviewへ変換しない。

## サポート

[GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。
