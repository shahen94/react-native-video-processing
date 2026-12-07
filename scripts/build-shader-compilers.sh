#!/bin/bash
# Builds glslang and SPIRV-Cross to WebAssembly in shader-compiler/wasm. Needs Docker.
# Run it only to change their versions, then run `pnpm shaders` and commit both results.
set -euo pipefail

image="emscripten/emsdk:7.0.3@sha256:703408bd4840c3e2be1a774b7887bd2f70371e4be59c797a3de04e5e09144a11"
glslang_commit="d1af4663be4afac702c852479b233a93272165b9" # 16.7.0
spirv_cross_commit="f11ba9f0b21ba8fc15153d50a2a1ae31ab1cf8f7" # vulkan-sdk-1.4.363.0
out="$(cd "$(dirname "$0")/.." && pwd)/shader-compiler/wasm"

mkdir -p "$out"
docker run --rm -i -v "$out:/out" \
  -e GLSLANG_COMMIT="$glslang_commit" -e SPIRV_CROSS_COMMIT="$spirv_cross_commit" \
  "$image" bash -s <<'CONTAINER'
set -euo pipefail

# SPIRV-Cross embeds its build time; a fixed one makes the output reproducible.
export SOURCE_DATE_EPOCH=0

fetch() {
  git init -q "$2"
  git -C "$2" fetch -q --depth 1 "https://github.com/KhronosGroup/$1.git" "$3"
  git -C "$2" -c advice.detachedHead=false checkout -q FETCH_HEAD
}
fetch glslang /tmp/glslang "$GLSLANG_COMMIT"
fetch SPIRV-Cross /tmp/spirv-cross "$SPIRV_CROSS_COMMIT"

link="-sMODULARIZE=1 -sINVOKE_RUN=0 -sEXIT_RUNTIME=1 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=1MB \
  -sENVIRONMENT=node -sFORCE_FILESYSTEM=1 -sEXPORTED_RUNTIME_METHODS=FS,callMain \
  -sINCOMING_MODULE_JS_API=print,printErr,instantiateWasm"

emcmake cmake -S /tmp/glslang -B /tmp/glslang-build -DCMAKE_BUILD_TYPE=MinSizeRel \
  -DENABLE_OPT=OFF -DENABLE_HLSL=OFF -DGLSLANG_TESTS=OFF -DBUILD_EXTERNAL=OFF -DENABLE_PCH=OFF \
  -DGLSLANG_ENABLE_INSTALL=OFF -DCMAKE_EXE_LINKER_FLAGS="$link"
cmake --build /tmp/glslang-build --target glslang-standalone -j"$(nproc)"

emcmake cmake -S /tmp/spirv-cross -B /tmp/spirv-cross-build -DCMAKE_BUILD_TYPE=MinSizeRel \
  -DSPIRV_CROSS_ENABLE_TESTS=OFF -DSPIRV_CROSS_SKIP_INSTALL=ON -DSPIRV_CROSS_ENABLE_C_API=OFF \
  -DCMAKE_CXX_FLAGS="-fwasm-exceptions" -DCMAKE_EXE_LINKER_FLAGS="$link"
cmake --build /tmp/spirv-cross-build --target spirv-cross -j"$(nproc)"

install -m 644 /tmp/glslang-build/StandAlone/glslang.{js,wasm} /tmp/spirv-cross-build/spirv-cross.{js,wasm} /out/
install -m 644 /tmp/glslang/LICENSE.txt /out/LICENSE-glslang.txt
install -m 644 /tmp/spirv-cross/LICENSE /out/LICENSE-spirv-cross.txt
install -m 644 "$EMSDK/upstream/emscripten/LICENSE" /out/LICENSE-emscripten.txt
CONTAINER
