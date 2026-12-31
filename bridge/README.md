# jg-bridge

UI-agnostic async bridge over `jonggrang-sdk` for the native app
(`app/ext/jonggrang-native` wraps it). Its own cargo workspace; test with
`cargo test --manifest-path bridge/Cargo.toml` (mock transport only, never a
live host).

## SDK version

`jonggrang-sdk` comes from git, pinned to a public rev:

```toml
jonggrang-sdk = { git = "https://github.com/porcupine-md/jonggrang", rev = "625211c56950bf5e39168df143ed86881796b58f" } # v0.47.0
```

The same rev is used by `spikes/mobile-sdk/Cargo.toml`. To bump it, change
`rev` in both, then refresh the lockfiles:

```sh
cargo update -p jonggrang-sdk --manifest-path bridge/Cargo.toml
(cd app/ext/jonggrang-native && cargo update -p jonggrang-sdk)
(cd spikes/mobile-sdk && cargo update -p jonggrang-sdk)
```

## Local SDK override

To build against a local checkout of jonggrang (SDK development), add a
`[patch]` to a `.cargo/config.toml` at the repository root. That file is
gitignored, so the override never reaches a commit, CI or another machine:

```toml
# jonggrang-desktop/.cargo/config.toml
[patch."https://github.com/porcupine-md/jonggrang"]
jonggrang-sdk = { path = "/path/to/jonggrang/crates/jonggrang-sdk" }
jonggrang-sdk-core = { path = "/path/to/jonggrang/crates/jonggrang-sdk-core" }
```

Cargo reads config files from the current directory up, so the override
applies to `bridge/`, `app/ext/jonggrang-native` (also under `nsh`) and
`spikes/mobile-sdk`. Patching rewrites `Cargo.lock` sources: don't commit lock
changes made while the override is on. Remove the file to go back to the
pinned rev.
