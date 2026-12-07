# MichaelNest: quick map for contributors

- Electron desktop app for laser/CNC nesting. Read only the entry point and files for the change at hand; avoid rereading the large HTML templates, worker, or vendored geometry code for unrelated edits.
- Keep testing light by default: run targeted syntax/type checks and `git diff --check`, then give Michael a short manual verification path. Skip the full Playwright suite unless requested.
- Use [BUILD.md](BUILD.md) for prerequisites and build commands. The renderer loads compiled TypeScript from `build/`; edit `main/ui/` or `main/util/`, not generated output. Run the TypeScript build after editing TS. Renderer modules use relative `.js` specifiers; access Node/Electron modules through the renderer's existing `require` pattern.

| Change | Start here |
| --- | --- |
| Electron windows, settings persistence, IPC | [main.js](main.js) |
| Menu, layout, styles | [main/index.html](main/index.html), [main/style.css](main/style.css), [navigation](main/ui/components/navigation.ts) |
| Renderer wiring, settings form and preset application | [main/ui/index.ts](main/ui/index.ts), [config service](main/ui/services/config.service.ts), [preset service](main/ui/services/preset.service.ts) |
| Imports, outlines, sheet editing | [import service](main/ui/services/import.service.ts), [SVG parser](main/svgparser.js), [Parts view](main/ui/components/parts-view.ts), [sheet dialog](main/ui/components/sheet-dialog.ts) |
| Run controls, preview, exports | [nesting service](main/ui/services/nesting.service.ts), [Nest view](main/ui/components/nest-view.ts), [export service](main/ui/services/export.service.ts) |
| Search, polygon prep, placement | [main/michaelnest.js](main/michaelnest.js) (renderer GA), [main/background.js](main/background.js) (worker NFP and placement), [NFP cache](main/nfpDb.ts) |

## Nesting invariants

- Sidebar navigation changes visibility only. Start takes a snapshot of Parts so edits do not invalidate result source indices; Parts edits enter the next explicit run. Nest rendering and geometry export use that same snapshot.
- Config changes are stored immediately. Search/placement settings are applied at the next worker boundary, with no extra Start click. Settings that can invalidate layouts or change fitness clear the old rankings; population size and mutation rate reset the search but keep comparable results. Geometry is rebuilt from unoffset input, and the worker cache epoch prevents reuse of NFPs from a previous geometry snapshot. Import settings are not retroactive.
- The worker response must match the active job ID; population indices repeat. Results are ranked by ascending fitness. Stop selects rank one and writes `exports.json` in the configured nest directory (`SAVE_PLACEMENTS_PATH`, otherwise the OS temp directory's `nest` folder). Export menu commands still use the selected preview.
