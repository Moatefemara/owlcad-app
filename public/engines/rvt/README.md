# Revit engine

`rvt_bg.wasm` and `rvt-worker.js` are a WebAssembly build of
[rvt-rs](https://github.com/DrunkOnJava/rvt-rs) 0.29 (Copyright 2026 Griffin Long),
licensed under the Apache License 2.0 (see `LICENSE` and `NOTICE` in this folder).

Changes made for OWLCAD: `rvt-worker.js` is the generated wasm-bindgen glue wrapped in a
Web Worker, with an added `savedParameters` call (family parameters and materials) and the
message protocol OWLCAD uses. OWLCAD does not change the wasm binary.
