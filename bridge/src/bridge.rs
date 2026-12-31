//! [`Bridge`]: the device key, the paired machines, pairing and connecting.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use jonggrang_sdk::{
    Client, Error, FileStore, LiteAddr, Machine, Mode, PairTarget, PairUri, Result, Ticket,
};
use serde::{Deserialize, Serialize};

use crate::conn::{ConnectOptions, Connection, Connector, SdkConnector};
use crate::remote::Remote;

/// The device and its paired hosts.
///
/// - The device key and iroh machines live in a [`FileStore`]: by default
///   jonggrang's own tunnel dir, so the app is the same device as
///   `jonggrang tunnel join` on this computer and sees its machines.
/// - Lite machines and lite fallback addresses live in a second directory
///   of the app's own (the jonggrang CLI cannot dial lite machines, so they
///   stay out of its `machines.json`).
#[derive(Debug, Clone)]
pub struct Bridge {
    client: Client,
    store: FileStore,
    lite: FileStore,
}

/// What a scanned `jonggrang://pair` URI says, to show before pairing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PairOffer {
    /// The host's name, if the URI gives one.
    pub name: Option<String>,
    /// The host id.
    pub host_id: String,
    /// `iroh` or `lite`.
    pub transport: &'static str,
    /// The lite addresses (TCP, then WebSocket).
    pub addrs: Vec<String>,
    /// The mode the host offers.
    pub mode: Option<Mode>,
    /// When the code expires (Unix seconds).
    pub expires: Option<u64>,
    /// True when `expires` is past: don't dial, ask for a new code.
    pub expired: bool,
}

/// A saved machine and how the bridge reaches it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MachineEntry {
    /// The machine (as the SDK stores it).
    #[serde(flatten)]
    pub machine: Machine,
    /// Where it is stored: `jonggrang` (the tunnel dir) or `app` (lite).
    pub store: &'static str,
    /// Lite addresses tried when iroh cannot reach it.
    pub lite_fallback: Vec<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Fallbacks {
    #[serde(default)]
    fallbacks: BTreeMap<String, Vec<String>>,
}

fn config_home() -> Result<PathBuf> {
    std::env::var_os("XDG_CONFIG_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("HOME")
                .filter(|v| !v.is_empty())
                .map(|h| PathBuf::from(h).join(".config"))
        })
        .ok_or_else(|| Error::Invalid("neither $XDG_CONFIG_HOME nor $HOME is set".into()))
}

impl Bridge {
    /// The default device: jonggrang's tunnel dir for the key and iroh
    /// machines, `$XDG_CONFIG_HOME/jonggrang-desktop` for lite ones.
    /// `client_name` is what the host logs for this app.
    pub fn open_default(client_name: &str) -> Result<Bridge> {
        let store = FileStore::jonggrang_default()?;
        let lite = config_home()?.join("jonggrang-desktop");
        Bridge::open(store.dir(), lite, client_name)
    }

    /// A device kept in `dir` (key, iroh machines) and `app_dir` (lite machines).
    pub fn open(dir: impl Into<PathBuf>, app_dir: impl Into<PathBuf>, client_name: &str) -> Result<Bridge> {
        let store = FileStore::new(dir);
        let key = store.load_or_create_key()?;
        Ok(Bridge {
            client: Client::new(key).with_client_name(client_name),
            store,
            lite: FileStore::new(app_dir),
        })
    }

    /// The SDK client (e.g. to change relays or mdns).
    pub fn client(&self) -> &Client {
        &self.client
    }

    /// Replaces the SDK client (same key expected).
    pub fn with_client(mut self, client: Client) -> Self {
        self.client = client;
        self
    }

    /// This device's id: what the host allowlists and shows.
    pub fn device_id(&self) -> String {
        self.client.device_id()
    }

    /// The directory of the key and iroh machines.
    pub fn store_dir(&self) -> &Path {
        self.store.dir()
    }

    fn fallbacks_path(&self) -> PathBuf {
        self.lite.dir().join("lite-fallbacks.json")
    }

    fn fallbacks(&self) -> Result<Fallbacks> {
        match std::fs::read_to_string(self.fallbacks_path()) {
            Ok(t) => serde_json::from_str(&t).map_err(|e| Error::Invalid(e.to_string())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Fallbacks::default()),
            Err(e) => Err(e.into()),
        }
    }

    /// Every paired machine, iroh ones first.
    pub fn machines(&self) -> Result<Vec<MachineEntry>> {
        let fb = self.fallbacks()?;
        let mut out = Vec::new();
        for (m, store) in self
            .store
            .machines()?
            .into_iter()
            .map(|m| (m, "jonggrang"))
            .chain(self.lite.machines()?.into_iter().map(|m| (m, "app")))
        {
            let lite_fallback = fb.fallbacks.get(&m.id).cloned().unwrap_or_default();
            out.push(MachineEntry {
                machine: m,
                store,
                lite_fallback,
            });
        }
        Ok(out)
    }

    /// One machine by name, id, id prefix or ticket.
    pub fn machine(&self, query: &str) -> Result<Machine> {
        self.store.machine(query).or_else(|_| self.lite.machine(query))
    }

    /// Forgets a machine here (the host still lists this device until it
    /// revokes it).
    pub fn forget(&self, query: &str) -> Result<Machine> {
        let m = match self.store.remove_machine(query) {
            Ok(m) => m,
            Err(_) => self.lite.remove_machine(query)?,
        };
        let mut fb = self.fallbacks()?;
        if fb.fallbacks.remove(&m.id).is_some() {
            self.write_fallbacks(&fb)?;
        }
        Ok(m)
    }

    /// Renames a saved machine.
    pub fn rename(&self, query: &str, name: &str) -> Result<Machine> {
        let mut m = self.machine(query)?;
        let old = m.name.clone();
        m.name = name.to_owned();
        let store = if m.is_lite() { &self.lite } else { &self.store };
        store.remove_machine(&old)?;
        store.save_machine(&m)?;
        Ok(m)
    }

    /// Sets the lite addresses tried when iroh cannot reach `query` (empty: none).
    pub fn set_lite_fallback(&self, query: &str, addrs: &[&str]) -> Result<()> {
        let m = self.machine(query)?;
        for a in addrs {
            a.parse::<LiteAddr>()?;
        }
        let mut fb = self.fallbacks()?;
        if addrs.is_empty() {
            fb.fallbacks.remove(&m.id);
        } else {
            fb.fallbacks
                .insert(m.id, addrs.iter().map(|s| s.to_string()).collect());
        }
        self.write_fallbacks(&fb)
    }

    fn write_fallbacks(&self, fb: &Fallbacks) -> Result<()> {
        std::fs::create_dir_all(self.lite.dir())?;
        let text = serde_json::to_vec_pretty(fb).map_err(|e| Error::Invalid(e.to_string()))?;
        let tmp = self.lite.dir().join(".lite-fallbacks.json.tmp");
        std::fs::write(&tmp, text)?;
        std::fs::rename(tmp, self.fallbacks_path())?;
        Ok(())
    }

    fn save(&self, mut m: Machine, label: Option<&str>) -> Result<Machine> {
        if let Some(l) = label.filter(|l| !l.trim().is_empty()) {
            m.name = l.trim().to_owned();
        }
        if m.is_lite() {
            self.lite.save_machine(&m)?;
        } else {
            self.store.save_machine(&m)?;
        }
        Ok(m)
    }

    // --- pairing ---

    /// Reads a scanned `jonggrang://pair?…` URI without dialling.
    pub fn inspect_uri(uri: &str) -> Result<PairOffer> {
        let u = PairUri::parse(uri).map_err(|e| Error::Invalid(e.to_string()))?;
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let expired = u.expires.is_some_and(|e| e <= now);
        let (host_id, transport, addrs) = match u.target {
            PairTarget::Iroh { ticket } => (ticket.parse::<Ticket>()?.host_id(), "iroh", Vec::new()),
            PairTarget::Lite { host, addrs, ws } => {
                (host, "lite", addrs.into_iter().chain(ws).collect())
            }
            #[allow(unreachable_patterns)]
            _ => return Err(Error::Invalid("unknown pairing target".into())),
        };
        Ok(PairOffer {
            name: u.name,
            host_id,
            transport,
            addrs,
            mode: u.mode,
            expires: u.expires,
            expired,
        })
    }

    /// Pairs with a ticket (`jgt1…`) and the one-time code `jonggrang
    /// tunnel pair` printed; waits for the host to approve. Saves the
    /// machine (named `label` when given).
    pub async fn pair_ticket(
        &self,
        ticket: &str,
        code: &str,
        device_name: &str,
        label: Option<&str>,
    ) -> Result<Machine> {
        let t: Ticket = ticket.trim().parse()?;
        let m = self.client.pair(&t, code, device_name).await?;
        self.save(m, label)
    }

    /// Pairs from a scanned `jonggrang://pair?…` URI (iroh or lite). Saves it.
    pub async fn pair_uri(&self, uri: &str, device_name: &str, label: Option<&str>) -> Result<Machine> {
        let offer = Bridge::inspect_uri(uri)?;
        if offer.expired {
            return Err(Error::Invalid(
                "this pairing code expired: run `jonggrang tunnel pair` again".into(),
            ));
        }
        let m = self.client.pair_from_uri(uri, device_name).await?;
        let label = label.or(offer.name.as_deref());
        self.save(m, label)
    }

    /// Pairs over the lite transport (`jonggrang tunnel pair --lite`). Saves it.
    pub async fn pair_lite(
        &self,
        addr: &str,
        host_id: &str,
        code: &str,
        device_name: &str,
        label: Option<&str>,
    ) -> Result<Machine> {
        let a: LiteAddr = addr.trim().parse()?;
        let m = self.client.pair_lite(&a, host_id, code, device_name).await?;
        self.save(m, label)
    }

    // --- connecting ---

    /// The connector for a saved machine (with its lite fallbacks).
    pub fn connector(&self, query: &str) -> Result<SdkConnector> {
        let machine = self.machine(query)?;
        let lite_fallback = self
            .fallbacks()?
            .fallbacks
            .get(&machine.id)
            .into_iter()
            .flatten()
            .filter_map(|a| a.parse().ok())
            .collect();
        Ok(SdkConnector {
            client: self.client.clone(),
            machine,
            lite_fallback,
        })
    }

    /// One connection, no reconnecting: for scripts and the probe.
    pub async fn connect_once(&self, query: &str, project: Option<&str>) -> Result<Remote> {
        let c = self.connector(query)?.connect().await?;
        let r = Remote::new(c.transport);
        Ok(match project {
            Some(p) => r.with_project(p),
            None => r,
        })
    }

    /// A reconnecting [`Connection`] to a saved machine.
    pub fn connection(&self, query: &str, opts: ConnectOptions) -> Result<Connection> {
        let c = self.connector(query)?;
        Ok(Connection::spawn(Arc::new(c), opts))
    }
}
