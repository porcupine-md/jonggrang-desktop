//! The app's Rust, an nshm of its own (`nsh.json` `"dependencies"`): what
//! `App.tsx` imports from `jonggrang-native`. Their TypeScript declarations are
//! generated from these types into `.nsh/types/jonggrang-native.d.ts`.
//!
//! Placeholder for now: the jonggrang client (board, inbox, files, machines)
//! will live behind this module. It shows both call styles TSX gets:
//! a plain `fn` runs synchronously inside the TSX call, an `async fn`
//! returns a Promise.

use nsh_core::prelude::*;

/// What the nshm exports to TSX, imported from `jonggrang-native`.
#[native_module("jonggrang-native")]
fn native(registry: &mut Registry) {
    registry.module::<Core>();
}

/// The native core of the Jonggrang client.
#[module]
pub struct Core;

#[module]
impl Core {
    /// The version of the native core (the crate's).
    pub fn version() -> String {
        env!("CARGO_PKG_VERSION").to_owned()
    }

    /// Greets `name` from a task off the UI thread (a Promise in TSX).
    pub async fn hello(name: String) -> String {
        format!("hello, {name}")
    }
}

#[cfg(test)]
mod tests {
    use super::Core;

    #[test]
    fn version_is_the_crate_version() {
        assert_eq!(Core::version(), env!("CARGO_PKG_VERSION"));
    }
}
