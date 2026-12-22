# 第三者ソフトウェアの権利表示

この文書は下記の第三者ソフトウェアに関するものです。grove 本体の [MIT ライセンス](LICENSE) は権利者が許諾できる範囲に適用されます。第三者のコードには元のライセンスが適用され、各商標の権利はそれぞれの権利者に帰属します。ソースには依存の指定とロックファイルを含みます。インストール済みパッケージやビルド出力は含みません。

## 実行時の依存

react 19.3.1、react-dom 19.3.1、間接依存 scheduler 0.28.0 は MIT です。各 npm パッケージの LICENSE に共通する表示を末尾に掲載します。これらを組み込んだ出力を配布するときも表示を保持してください。

## 開発・ビルド

版・取得先・完全性情報は [package-lock.json](package-lock.json) にあります。開発用の直接依存は @types/node、@types/react、@types/react-dom、@vitejs/plugin-react、vite（MIT）と typescript（Apache-2.0）です。間接依存には環境別の任意パッケージを含みます。

| 条件 | ロック済みの対象 |
| --- | --- |
| [MIT](https://opensource.org/license/mit) | 実行時3件、開発用33件 |
| [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) | TypeScript と環境別パッケージ、detect-libc |
| [MPL-2.0](https://www.mozilla.org/MPL/2.0/) | lightningcss と環境別パッケージ |
| [ISC](https://opensource.org/license/isc) | picocolors |
| [BSD-3-Clause](https://opensource.org/license/bsd-3-clause) | source-map-js |

## ビルド出力を再配布する前に

フロントエンドにはモジュールの事前読み込み処理などが加わります。[Vite 8.4.1](https://github.com/vitejs/vite/blob/v8.4.1/LICENSE) と [Rolldown 1.3.4](https://github.com/rolldown/rolldown/blob/v1.3.4/LICENSE) は MIT です。生成物に入る断片の出所を確認し、両者の著作権表示と許諾文、Vite パッケージの LICENSE と [Rolldown の第三者ライセンス](https://github.com/rolldown/rolldown/blob/v1.3.4/THIRD-PARTY-LICENSE) の該当部分をそろえてください。ローカル検証用の生成スクリプトはこれらを自動では収録しません。

ツールや依存自体も配布する場合は、実際に含める版の本文を確認してください。ISC・BSD の表示や免責、BSD の推奨表示制限、Apache の本文・変更表示・該当する NOTICE、MPL 対象ファイルのソース提供と入手方法の案内などを配布形態に合わせて確認します。

## CI

ワークフローは [actions/checkout](https://github.com/actions/checkout/blob/3d3c42e5aac5ba805825da76410c181273ba90b1/LICENSE) と [actions/setup-node](https://github.com/actions/setup-node/blob/8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce/LICENSE) を固定版で参照します。いずれも MIT、Copyright (c) 2018 GitHub, Inc. and contributors です。アクション本体は含みません。

## react / react-dom / scheduler

```text
MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
