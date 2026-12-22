# Third-Party Notices

`agent-soul` is built with zero runtime npm dependencies (Node.js 22+ built-in modules only).
Certain algorithms, compatibility designs, and optional bridge integrations draw inspiration from or remain compatible with the following open-source projects:

| Project | License | Role / Relation |
|---|---|---|
| [`Britneycode/dsh-fish-soul`](https://github.com/Britneycode/dsh-fish-soul) (v0.19.18) | MIT | Tokenization/BM25 retrieval semantics (`packages/core-memoryd/segment.js`, `recall.js`) and optional external channel bridge documented in `docs/FISH_SOUL_BRIDGE.md`. Not bundled into `agent-soul`. |
| `dsh-memewiki` | MIT | Optional local slang/meme wiki format supported by the P2 comprehension-layer importer (`knowledge_only`). Not bundled. |
| `dsh-tieba-dive` | MIT | Optional public forum style-library concept and external collector inspiration. Not bundled. |
| `envoy-dsh` | Apache-2.0 | Optional timestamped video/link transcription format supported by `normalizeEnvoySegments` (`knowledge_only`). Not bundled. |
| `hindsightai/hindsight` | MIT | Optional external memory engine for shadow-mode recall evaluation (not required to run `agent-soul`). |

If you redistribute modified versions of any upstream code or dataset, preserve its original license notice and respect platform terms of service and content licenses.
