ARG RUST_IMAGE=rust:bookworm
ARG DEBIAN_IMAGE=debian:bookworm
FROM ${RUST_IMAGE} AS builder
ARG CARGO_SOURCE_MIRROR=
WORKDIR /app/engine
ENV CARGO_REGISTRIES_CRATES_IO_PROTOCOL=sparse \
    CARGO_NET_RETRY=10

COPY engine/Cargo.toml engine/Cargo.lock ./
COPY engine/src ./src
COPY engine/openapi ./openapi
COPY engine/migrations ./migrations

# Keep only the runtime tools and drop build objects before Docker snapshots this layer.
RUN if [ -n "${CARGO_SOURCE_MIRROR}" ]; then \
      mkdir -p .cargo; \
      printf '[source.crates-io]\nreplace-with = "mirror"\n[source.mirror]\nregistry = "%s"\n' \
        "${CARGO_SOURCE_MIRROR}" > .cargo/config.toml; \
    fi \
    && cargo build --release --locked \
        --bin cyanrex-engine --bin cyanrex-runner-agent --bin cyanrex-release \
    && rm -rf target/release/deps target/release/build

FROM ${DEBIAN_IMAGE} AS runtime
ARG APT_MIRROR=deb.debian.org
WORKDIR /app

RUN sed -i "s|deb.debian.org|${APT_MIRROR}|g" /etc/apt/sources.list.d/debian.sources \
    && apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates wget clang bpftool linux-libc-dev libbpf-dev \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/engine/target/release/cyanrex-engine /usr/local/bin/cyanrex-engine
COPY --from=builder /app/engine/target/release/cyanrex-runner-agent /usr/local/bin/cyanrex-runner-agent
COPY --from=builder /app/engine/target/release/cyanrex-release /usr/local/bin/cyanrex-release
COPY modules ./modules

ENV ENGINE_HOST=0.0.0.0
ENV ENGINE_PORT=8080
ENV CYANREX_MODULES_DIR=/app/modules
EXPOSE 8080

CMD ["cyanrex-engine"]
