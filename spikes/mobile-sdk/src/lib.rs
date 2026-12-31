//! Spike: link jonggrang-sdk into a mobile library and call `Client::new`
//! and `connect`. One C entry point so the cdylib/staticlib keeps the
//! whole iroh stack (nothing is dead-stripped before the link).

use std::ffi::{c_char, CStr};

use jonggrang_sdk::{Client, DeviceKey, Ticket};

/// Connect to a host by ticket and close again.
/// Returns 0 on success, 1 on a bad argument, 2 on a connect error.
///
/// # Safety
/// `ticket` must be a valid NUL-terminated string.
#[no_mangle]
pub unsafe extern "C" fn jg_spike_connect(ticket: *const c_char) -> i32 {
    let Ok(text) = (unsafe { CStr::from_ptr(ticket) }).to_str() else {
        return 1;
    };
    let Ok(ticket) = text.parse::<Ticket>() else {
        return 1;
    };
    let rt = match tokio::runtime::Builder::new_multi_thread().enable_all().build() {
        Ok(rt) => rt,
        Err(_) => return 2,
    };
    rt.block_on(async {
        let client = Client::new(DeviceKey::generate()).with_client_name("mobile-spike");
        match client.connect_ticket(&ticket).await {
            Ok(session) => {
                session.close().await;
                0
            }
            Err(_) => 2,
        }
    })
}
