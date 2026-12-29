# Builds the plugin: docker build -f ferrofin/Dockerfile --output dist/ferrofin .
FROM rust:1-bookworm AS build
WORKDIR /src/ferrofin
COPY ferrofin/rust-toolchain.toml ./
RUN rustup show active-toolchain || rustup toolchain install
COPY ferrofin/Cargo.toml ferrofin/Cargo.lock* ferrofin/build.rs ./
COPY ferrofin/wit ./wit
RUN mkdir src && touch src/lib.rs && cargo fetch
COPY ferrofin/src ./src
COPY web /src/web
RUN --mount=type=cache,target=/src/ferrofin/target touch src/lib.rs && cargo build --release --target wasm32-wasip2 && cp target/wasm32-wasip2/release/slayarr_requests.wasm /plugin.wasm
FROM scratch
COPY --from=build /plugin.wasm /5b0f6c1e-3d4a-4c57-9a52-7f1e2d9c8b30.wasm
COPY --from=build /src/ferrofin/Cargo.lock /Cargo.lock
