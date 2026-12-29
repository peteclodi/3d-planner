# Multi-stage distroless build for Cloud Run stateless room-vision-solver.
FROM rust:1-slim-bookworm AS builder

WORKDIR /build

COPY Cargo.toml Cargo.lock* ./
RUN mkdir -p src && printf 'fn main() {}\n' > src/main.rs && printf '' > src/lib.rs \
    && cargo build --release --locked 2>/dev/null || cargo build --release \
    && rm -rf src

COPY src ./src
RUN touch src/main.rs src/lib.rs && cargo build --release --bin room-vision-solver

FROM gcr.io/distroless/cc-debian12:nonroot

ENV PORT=8080
ENV HOST=0.0.0.0
ENV RUST_LOG=info

COPY --from=builder /build/target/release/room-vision-solver /usr/local/bin/room-vision-solver

USER nonroot:nonroot
EXPOSE 8080

ENTRYPOINT ["/usr/local/bin/room-vision-solver"]
