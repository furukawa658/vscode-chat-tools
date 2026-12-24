# Mempressor launch copy

Use this draft after the 0.1.9 Marketplace package and README image URLs are publicly available. Replace no measurement values with estimates.

## Japanese article title

VS Codeを再起動せずにworking setを返したMempressorの実測と限界

## Japanese article body

VS Codeを長時間使うと、TypeScript、C#、Pythonなどの言語サーバーとExtension Hostのworking setが大きくなる。作業中のデバッグ、ターミナル、タブを残したままWindowsへ非アクティブなページの返却を試すため、Mempressorを作った。

Windows 11 Pro、VS Code 1.151.1、x64の実測セッションでは、69プロセスを選択し、63プロセスの操作に成功した。操作直後の合計working setは6.88 GiBから0.46 GiBへ変化し、Windows APIの計測上は6.42 GiBが返却された。直後の再計測では0.66 GiBだったため、値は固定されず、実際の再利用に応じて増減する。

Mempressorは`EmptyWorkingSet`を呼ぶだけである。JavaScriptヒープを圧縮せず、プロセスを終了せず、タブ、デバッグ状態、ターミナルを閉じない。返却したページは必要になれば再び読み込まれる。頻繁な実行はページフォールトを増やし、一時停止を招く可能性があるため、既定では自動実行を無効にしている。

手動実行から試し、エディターが途切れる場合は自動モードを使わない。小さなRust helper、対象プロセス、読み取る情報、送信しない情報はREADMEとソースで確認できる。

- Marketplace: https://marketplace.visualstudio.com/items?itemName=ShunsukeF.mem-presser
- Source: https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/mem-presser
- Issues: https://github.com/furukawa658/vscode-chat-tools/issues

## English post title

I measured one-click working-set trimming for VS Code on Windows

## English post body

I built Mempressor for the point where VS Code has accumulated several GB of working-set memory but reloading would interrupt a debug or terminal session. It invokes `EmptyWorkingSet` on the selected VS Code process tree, reports measured before/after values, and does not terminate processes or close tabs.

In one Windows 11 Pro / VS Code 1.151.1 / x64 session, 69 processes were selected and 63 trims succeeded. The native helper reported 6.88 GiB before, 0.46 GiB immediately after, and 6.42 GiB returned. A follow-up status scan measured 0.66 GiB, so the result is workload-dependent and pages can be brought back.

The trade-off is intentional: returning pages can increase page faults and short pauses. Mempressor keeps automation disabled by default and exposes cooldowns for optional modes. The README includes the exact one-session measurement rather than promising a fixed reduction.

Marketplace: https://marketplace.visualstudio.com/items?itemName=ShunsukeF.mem-presser
Source: https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/mem-presser

## Publication checklist

- Confirm that version 0.1.9 is live in the Marketplace.
- Confirm that the GIF and measurement JSON return anonymous `image/*` and `application/json` responses from raw GitHub URLs.
- Keep the measurement as one session, not an average or guarantee.
- Ask readers to report hardware, VS Code version, workload, and whether automatic modes were enabled.
