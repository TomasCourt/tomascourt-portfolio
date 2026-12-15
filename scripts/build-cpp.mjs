// Compile C++20 geometry/world engine to WebAssembly + run native C++ unit suite.
import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(".");
const sources = [
  "cpp/src/mesh_builder.cpp",
  "cpp/src/world_math.cpp",
  "cpp/src/botany.cpp",
  "cpp/src/landmarks.cpp",
  "cpp/src/wasm_api.cpp",
];

mkdirSync(resolve(root, "public/wasm"), { recursive: true });
mkdirSync(resolve(root, ".cache"), { recursive: true });

const wasmOut = resolve(root, "public/wasm/river_assets.wasm");
const testExe = resolve(root, `.cache/river_assets_test${process.platform === "win32" ? ".exe" : ""}`);

const zig = "zig";

console.log("[cpp] Compiling public/wasm/river_assets.wasm...");
execFileSync(
  zig,
  [
    "c++",
    "-target", "wasm32-wasi",
    "-mexec-model=reactor",
    "-std=c++20",
    "-Oz",
    "-flto",
    "-ffunction-sections",
    "-fdata-sections",
    "-fno-exceptions",
    "-fno-rtti",
    "-Wl,--gc-sections",
    "-Wl,--strip-all",
    "-Icpp/include",
    ...sources,
    "-o", wasmOut,
  ],
  { cwd: root, stdio: "inherit" },
);

const wasmBytes = statSync(wasmOut).size;
console.log(`[cpp] Built river_assets.wasm: ${wasmBytes} bytes (${(wasmBytes / 1024).toFixed(1)} KB)`);
if (wasmBytes > 250000) {
  throw new Error(`river_assets.wasm unexpectedly large: ${wasmBytes} bytes`);
}

console.log("[cpp] Compiling and running native C++ unit tests...");
execFileSync(
  zig,
  [
    "c++",
    "-std=c++20",
    "-O2",
    "-fno-exceptions",
    "-fno-rtti",
    "-Icpp/include",
    "cpp/tests/test_native.cpp",
    ...sources,
    "-o", testExe,
  ],
  { cwd: root, stdio: "inherit" },
);

execFileSync(testExe, [], { cwd: root, stdio: "inherit" });
