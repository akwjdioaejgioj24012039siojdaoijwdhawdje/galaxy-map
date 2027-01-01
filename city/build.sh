# Makes src/live/city.wasm. Needs Rust: rustup target add wasm32-unknown-unknown
cd "$(dirname "$0")" && RUSTFLAGS="-C target-feature=+bulk-memory,+simd128 --remap-path-prefix=$HOME=." cargo build --release --target wasm32-unknown-unknown && cp target/wasm32-unknown-unknown/release/city.wasm ../src/live/city.wasm && ls -l ../src/live/city.wasm
