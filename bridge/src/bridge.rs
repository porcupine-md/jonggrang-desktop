//! [`Bridge`]: the device key, the paired machines, pairing and connecting.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use jonggrang_sdk::{
    Client, Error, FileStore, LiteAddr, Machine, Mode, PairCancel, PairProgress, PairTarget,
    PairUri, Result, Ticket,
};
use serde::{Deserialize, Serialize};

use crate::conn::{ConnState, ConnectOptions, Connected, Connection, Connector, SdkConnector};
use crate::remote::Remote;
use crate::stdio::{check_session, find_jonggrang, SavedSshMachine, StdioCommand, StdioConnector};
use crate::transport::BoxFut;

/// The device and its paired hosts.
///
/// - The device key and iroh machines live in a [`FileStore`]: by default
///   jonggrang's own tunnel dir, so the app is the same device as
///   `jonggrang tunnel join` on this computer and sees its machines.
/// - Lite machines live in a second directory of the app's own (they were
///   kept out of the CLI's `machines.json` before 0.48; existing ones stay
///   there).
/// - SSH and local machines (`jonggrang mcp --operator` over stdio) live in
///   `stdio-machines.json` in the app's directory, as [`Machine`]s with
///   `transport` `ssh` (`ticket`: the ssh target, `id`: `ssh:<target>`) or
///   `local` (`id`: `local`), each with an optional candi `session`
///   (`jonggrang mcp --operator --session S`; unset: the host's default,
///   `$CANDI_SESSION` else `default`). A built-in "This computer" entry is
///   listed when a local jonggrang is found and none is saved.
/// - An iroh machine's lite fallback addresses are its `Machine::lite`
///   list in `machines.json` (SDK 0.48). The bridge's old
///   `lite-fallbacks.json` is migrated into it once, on open, and renamed
///   to `lite-fallbacks.json.migrated`.
#[derive(Debug, Clone)]
pub struct Bridge {
    client: Client,
    store: FileStore,
    lite: FileStore,
    client_name: String,
    jonggrang: Option<PathBuf>,
    ssh: Option<PathBuf>,
    /// Sessions followed for this app run, by machine id
    /// ([`Bridge::follow_session`]): never saved, cleared by an explicit
    /// [`Bridge::set_machine_session`] and by a new [`Bridge::connection`].
    follow: Arc<std::sync::Mutex<BTreeMap<String, Option<String>>>>,
}

/// The id of the built-in / saved "This computer" machine.
pub const LOCAL_MACHINE_ID: &str = "local";
/// The name of the built-in local machine.
pub const LOCAL_MACHINE_NAME: &str = "This computer";

#[derive(Debug, Default, Serialize, Deserialize)]
struct StdioFile {
    #[serde(default)]
    machines: Vec<StdioEntry>,
}

/// One saved ssh/local machine: the SDK's [`Machine`] plus the candi
/// session it targets. Stores written before `session` existed load with
/// none.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct StdioEntry {
    #[serde(flatten)]
    machine: Machine,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    session: Option<String>,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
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
    /// The lite addresses (TCP, then WebSocket); for an iroh URI, its lite
    /// fallbacks.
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
    /// Where it is stored: `jonggrang` (the tunnel dir), `app` (lite, ssh,
    /// local) or `builtin` (the unsaved "This computer" entry).
    pub store: &'static str,
    /// Lite addresses tried when iroh cannot reach it (`machine.lite`).
    pub lite_fallback: Vec<String>,
    /// How it is reached: `iroh`, `lite`, `ssh` or `local`.
    pub kind: &'static str,
    /// The ssh target (`user@host[:port]` or an alias); `null` otherwise.
    pub target: Option<String>,
    /// The candi session an ssh/local machine targets (`--session S`);
    /// `null`: the host's default (`$CANDI_SESSION`, else `default`), and
    /// always `null` for iroh/lite machines.
    pub session: Option<String>,
}

fn kind_of(m: &Machine) -> &'static str {
    match m.transport.as_str() {
        "lite" => "lite",
        "ssh" => "ssh",
        "local" => "local",
        _ => "iroh",
    }
}

/// What a pairing is doing ([`Bridge::pair_uri_with`]); the SDK's
/// [`PairProgress`] in a form the UI can serialize.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "step", rename_all = "snake_case")]
pub enum PairStep {
    /// Dialling the host.
    Connecting,
    /// The host user must approve the request.
    WaitingForApproval,
    /// Approved: the machine is being saved.
    Approved,
    /// Refused (wrong or used code, denied).
    Denied { reason: String },
    /// The code or the approval wait timed out.
    Expired { reason: String },
}

impl From<PairProgress> for PairStep {
    fn from(p: PairProgress) -> Self {
        match p {
            PairProgress::Connecting => PairStep::Connecting,
            PairProgress::WaitingForApproval => PairStep::WaitingForApproval,
            PairProgress::Approved => PairStep::Approved,
            PairProgress::Denied(reason) => PairStep::Denied { reason },
            PairProgress::Expired(reason) => PairStep::Expired { reason },
            #[allow(unreachable_patterns)]
            _ => PairStep::Connecting,
        }
    }
}

#[derive(Debug, Default, Deserialize)]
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
        let b = Bridge {
            client: Client::new(key).with_client_name(client_name),
            store,
            lite: FileStore::new(app_dir),
            client_name: client_name.to_owned(),
            jonggrang: None,
            ssh: None,
            follow: Arc::default(),
        };
        b.migrate_fallbacks()?;
        Ok(b)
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

    /// Moves the pre-0.48 `lite-fallbacks.json` (machine id -> lite addrs)
    /// into each machine's `lite` list, then renames the file so it runs once.
    fn migrate_fallbacks(&self) -> Result<()> {
        let path = self.lite.dir().join("lite-fallbacks.json");
        let text = match std::fs::read_to_string(&path) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(e.into()),
        };
        let fb: Fallbacks = serde_json::from_str(&text).map_err(|e| Error::Invalid(e.to_string()))?;
        for (id, addrs) in fb.fallbacks {
            let Ok(mut m) = self.store.machine(&id) else { continue };
            if m.is_lite() {
                continue;
            }
            for a in addrs {
                if !m.lite.contains(&a) {
                    m.lite.push(a);
                }
            }
            self.store.save_machine(&m)?;
        }
        std::fs::rename(&path, path.with_extension("json.migrated"))?;
        Ok(())
    }

    /// Every paired machine, iroh ones first.
    pub fn machines(&self) -> Result<Vec<MachineEntry>> {
        let mut out = Vec::new();
        for (m, store) in self
            .store
            .machines()?
            .into_iter()
            .map(|m| (m, "jonggrang"))
            .chain(self.lite.machines()?.into_iter().map(|m| (m, "app")))
        {
            let lite_fallback = if m.is_lite() { Vec::new() } else { m.lite.clone() };
            out.push(MachineEntry {
                kind: kind_of(&m),
                target: None,
                session: None,
                machine: m,
                store,
                lite_fallback,
            });
        }
        let saved = self.stdio_load()?;
        let has_local = saved.iter().any(|e| e.machine.transport == "local");
        for e in saved {
            out.push(stdio_view(e, "app"));
        }
        if !has_local && self.local_jonggrang().is_some() {
            out.push(stdio_view(Self::builtin_local_entry(), "builtin"));
        }
        Ok(out)
    }

    /// One machine by name, id, id prefix or ticket.
    pub fn machine(&self, query: &str) -> Result<Machine> {
        if let Some(m) = self.stdio_machine(query)? {
            return Ok(m);
        }
        self.store.machine(query).or_else(|_| self.lite.machine(query))
    }

    /// Forgets a machine here (the host still lists this device until it
    /// revokes it). The built-in "This computer" cannot be forgotten.
    pub fn forget(&self, query: &str) -> Result<Machine> {
        let mut saved = self.stdio_load()?;
        if let Some(i) = saved.iter().position(|e| stdio_matches(&e.machine, query)) {
            let e = saved.remove(i);
            self.stdio_save(&saved)?;
            return Ok(e.machine);
        }
        if self.stdio_machine(query)?.is_some() {
            return Err(Error::Invalid(format!("{LOCAL_MACHINE_NAME} is built in")));
        }
        match self.store.remove_machine(query) {
            Ok(m) => Ok(m),
            Err(_) => self.lite.remove_machine(query),
        }
    }

    /// Renames a saved machine.
    pub fn rename(&self, query: &str, name: &str) -> Result<Machine> {
        if let Some(mut e) = self.stdio_entry(query)? {
            let name = name.trim();
            if name.is_empty() {
                return Err(Error::Invalid("empty name".into()));
            }
            e.machine.name = name.to_owned();
            return Ok(self.stdio_put(e)?.machine);
        }
        let mut m = self.machine(query)?;
        let old = m.name.clone();
        m.name = name.to_owned();
        let store = if m.is_lite() { &self.lite } else { &self.store };
        store.remove_machine(&old)?;
        store.save_machine(&m)?;
        Ok(m)
    }

    /// Sets the lite addresses tried when iroh cannot reach `query` (empty:
    /// none). Stored as the machine's `lite` list in `machines.json`.
    pub fn set_lite_fallback(&self, query: &str, addrs: &[&str]) -> Result<()> {
        let mut m = self.machine(query)?;
        if m.is_lite() {
            return Err(Error::Invalid(format!("{} is a lite machine already", m.name)));
        }
        for a in addrs {
            a.parse::<LiteAddr>()?;
        }
        m.lite = addrs.iter().map(|s| s.to_string()).collect();
        self.store.save_machine(&m)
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

    // --- ssh and local (stdio) machines ---

    /// Uses this jonggrang binary for local machines and
    /// [`Bridge::saved_ssh_machines`] (`None`: search `PATH`, then
    /// `~/.local/bin`).
    pub fn with_jonggrang_path(mut self, path: Option<PathBuf>) -> Self {
        self.jonggrang = path;
        self
    }

    /// Uses this ssh binary (`None`: `ssh` on `PATH`).
    pub fn with_ssh_path(mut self, path: Option<PathBuf>) -> Self {
        self.ssh = path;
        self
    }

    /// The local jonggrang binary, if one is found.
    pub fn local_jonggrang(&self) -> Option<PathBuf> {
        if cfg!(any(target_os = "ios", target_os = "android")) {
            return None;
        }
        find_jonggrang(self.jonggrang.as_deref())
    }

    /// Saves an SSH machine (`user@host[:port]` or a `~/.ssh/config`
    /// alias), named `label` or the target, scoped to candi session
    /// `session` when given (`… jonggrang mcp --operator --session S`, like
    /// `jonggrang attach --remote <target> -s S`; `None` or blank: the
    /// host's default). Adding the same target again updates it. Nothing is
    /// dialled.
    pub fn add_ssh_machine(
        &self,
        target: &str,
        label: Option<&str>,
        session: Option<&str>,
    ) -> Result<Machine> {
        if cfg!(any(target_os = "ios", target_os = "android")) {
            return Err(crate::stdio::unsupported());
        }
        crate::stdio::SshTarget::parse(target)?;
        let session = check_session(session)?;
        let target = target.trim();
        let id = format!("ssh:{target}");
        let name = label
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .unwrap_or(target)
            .to_owned();
        let machine = Machine {
            name,
            id,
            ticket: target.to_owned(),
            mode: Mode::Control,
            added: now_secs(),
            expires: None,
            transport: "ssh".into(),
            lite: Vec::new(),
        };
        Ok(self.stdio_put(StdioEntry { machine, session })?.machine)
    }

    /// Saves "This computer" (the local `jonggrang mcp --operator`), named
    /// `label` or "This computer", scoped to candi session `session` when
    /// given (`jonggrang mcp --operator --session S`). Fails when no local
    /// jonggrang is found.
    pub fn add_local_machine(&self, label: Option<&str>, session: Option<&str>) -> Result<Machine> {
        if cfg!(any(target_os = "ios", target_os = "android")) {
            return Err(crate::stdio::unsupported());
        }
        let session = check_session(session)?;
        if self.local_jonggrang().is_none() {
            return Err(Error::Refused(
                "[jonggrang_missing] jonggrang is not installed on this computer (not on PATH, nor ~/.local/bin/jonggrang)".into(),
            ));
        }
        let mut m = Self::builtin_local();
        if let Some(l) = label.map(str::trim).filter(|l| !l.is_empty()) {
            m.name = l.to_owned();
        }
        Ok(self.stdio_put(StdioEntry { machine: m, session })?.machine)
    }

    /// Sets the candi session an ssh/local machine targets (`None` or
    /// blank: the host's default, `$CANDI_SESSION` else `default`) and
    /// saves it; the built-in "This computer" is saved by this. When `live`
    /// is a connection to this machine (see [`Connection::machine`]) and
    /// not stopped, it reconnects through its state machine, so the new
    /// operator server runs in the new session. Returns the updated entry.
    ///
    /// The bridge never picks a session itself: an operator machine is not
    /// tied to one project, so it cannot know the session `up` recorded
    /// for one. Unset leaves the choice to the host.
    pub fn set_machine_session(
        &self,
        query: &str,
        session: Option<&str>,
        live: Option<&Connection>,
    ) -> Result<MachineEntry> {
        let session = check_session(session)?;
        let Some(mut e) = self.stdio_entry(query)? else {
            let m = self.machine(query)?;
            return Err(Error::Invalid(format!(
                "{} is reached over {}: a candi session applies to ssh and local machines only",
                m.name,
                kind_of(&m)
            )));
        };
        e.session = session;
        let e = self.stdio_put(e)?;
        self.follows().remove(&e.machine.id);
        if let Some(c) = live {
            if c.machine() == Some(e.machine.id.as_str()) && c.state() != ConnState::Stopped {
                c.reconnect();
            }
        }
        Ok(stdio_view(e, "app"))
    }

    /// Moves a live connection to an ssh/local machine into candi session
    /// `session` (`None` or blank: the host's default) for this app run
    /// only: the saved entry (`stdio-machines.json`) is left as it is. The
    /// app follows the open project's session with this; only the user's
    /// own choice ([`Bridge::set_machine_session`]) saves one. Reconnects
    /// `live` when it is a connection to this machine and not stopped.
    /// Returns the entry as the connection now dials it.
    pub fn follow_session(
        &self,
        query: &str,
        session: Option<&str>,
        live: Option<&Connection>,
    ) -> Result<MachineEntry> {
        let session = check_session(session)?;
        let Some(mut e) = self.stdio_entry(query)? else {
            let m = self.machine(query)?;
            return Err(Error::Invalid(format!(
                "{} is reached over {}: a candi session applies to ssh and local machines only",
                m.name,
                kind_of(&m)
            )));
        };
        self.follows().insert(e.machine.id.clone(), session.clone());
        e.session = session;
        if let Some(c) = live {
            if c.machine() == Some(e.machine.id.as_str()) && c.state() != ConnState::Stopped {
                c.reconnect();
            }
        }
        Ok(stdio_view(e, "app"))
    }

    /// The session [`Bridge::follow_session`] set for machine `id`, if any
    /// (`Some(None)`: the host's default).
    pub fn followed_session(&self, id: &str) -> Option<Option<String>> {
        self.follows().get(id).cloned()
    }

    fn follows(&self) -> std::sync::MutexGuard<'_, BTreeMap<String, Option<String>>> {
        self.follow.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// The SSH machines saved in jonggrang on this computer (`jonggrang
    /// machine list --json`), to suggest; empty when jonggrang is missing.
    pub async fn saved_ssh_machines(&self) -> Vec<SavedSshMachine> {
        match self.local_jonggrang() {
            Some(bin) => crate::stdio::saved_ssh_machines(Some(&bin)).await,
            None => Vec::new(),
        }
    }

    /// Installs or updates jonggrang on the ssh host `target` with this
    /// computer's jonggrang (`jonggrang machine install <target> --json`,
    /// 0.53): what the app offers where a connection failed with
    /// `[jonggrang_missing]` / `[jonggrang_old]`. Fails with
    /// `[jonggrang_missing]` without a local jonggrang.
    pub async fn machine_install(&self, target: &str) -> Result<crate::stdio::MachineInstall> {
        let bin = self.local_jonggrang().ok_or_else(|| {
            Error::Refused("[jonggrang_missing] jonggrang is not installed on this computer (not on PATH, nor ~/.local/bin/jonggrang)".into())
        })?;
        crate::stdio::machine_install(&bin, target).await
    }

    fn builtin_local_entry() -> StdioEntry {
        StdioEntry {
            machine: Self::builtin_local(),
            session: None,
        }
    }

    fn builtin_local() -> Machine {
        Machine {
            name: LOCAL_MACHINE_NAME.into(),
            id: LOCAL_MACHINE_ID.into(),
            ticket: String::new(),
            mode: Mode::Control,
            added: 0,
            expires: None,
            transport: "local".into(),
            lite: Vec::new(),
        }
    }

    fn stdio_path(&self) -> PathBuf {
        self.lite.dir().join("stdio-machines.json")
    }

    fn stdio_load(&self) -> Result<Vec<StdioEntry>> {
        match std::fs::read_to_string(self.stdio_path()) {
            Ok(t) => Ok(serde_json::from_str::<StdioFile>(&t)
                .map_err(|e| Error::Invalid(format!("stdio-machines.json: {e}")))?
                .machines),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(e) => Err(e.into()),
        }
    }

    fn stdio_save(&self, machines: &[StdioEntry]) -> Result<()> {
        let dir = self.lite.dir();
        std::fs::create_dir_all(dir)?;
        let text = serde_json::to_string_pretty(&serde_json::json!({ "machines": machines }))
            .map_err(|e| Error::Invalid(e.to_string()))?;
        let tmp = dir.join("stdio-machines.json.tmp");
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, self.stdio_path())?;
        Ok(())
    }

    /// Saves `e`, replacing the one with its id.
    fn stdio_put(&self, e: StdioEntry) -> Result<StdioEntry> {
        let mut saved = self.stdio_load()?;
        match saved.iter_mut().find(|x| x.machine.id == e.machine.id) {
            Some(x) => *x = e.clone(),
            None => saved.push(e.clone()),
        }
        self.stdio_save(&saved)?;
        Ok(e)
    }

    /// A saved ssh/local machine by name or id, or the built-in local one.
    fn stdio_entry(&self, query: &str) -> Result<Option<StdioEntry>> {
        if let Some(e) = self
            .stdio_load()?
            .into_iter()
            .find(|e| stdio_matches(&e.machine, query))
        {
            return Ok(Some(e));
        }
        let b = Self::builtin_local_entry();
        Ok((stdio_matches(&b.machine, query) && self.local_jonggrang().is_some()).then_some(b))
    }

    fn stdio_machine(&self, query: &str) -> Result<Option<Machine>> {
        Ok(self.stdio_entry(query)?.map(|e| e.machine))
    }

    /// The command a saved ssh/local machine runs now (its session
    /// included): what [`Bridge::connector_for`] dials. `None` for an
    /// iroh/lite machine.
    pub fn stdio_command_for(&self, query: &str) -> Result<Option<StdioCommand>> {
        match self.stdio_entry(query)? {
            Some(e) => self.stdio_command(&e).map(Some),
            None => Ok(None),
        }
    }

    /// How to run a stdio machine.
    fn stdio_command(&self, e: &StdioEntry) -> Result<StdioCommand> {
        if cfg!(any(target_os = "ios", target_os = "android")) {
            return Err(crate::stdio::unsupported());
        }
        let m = &e.machine;
        let cmd = match m.transport.as_str() {
            "ssh" => StdioCommand::ssh(&m.ticket, self.ssh.as_deref())?,
            _ => {
                let bin = self.local_jonggrang().ok_or_else(|| {
                    Error::Refused("[jonggrang_missing] jonggrang is not installed on this computer (not on PATH, nor ~/.local/bin/jonggrang)".into())
                })?;
                StdioCommand::local(&bin)
            }
        };
        let followed = self.followed_session(&m.id);
        let session = match &followed {
            Some(s) => s.as_deref(),
            None => e.session.as_deref(),
        };
        Ok(cmd.with_session(session))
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
            PairTarget::Iroh { ticket, addrs, ws } => (
                ticket.parse::<Ticket>()?.host_id(),
                "iroh",
                addrs.into_iter().chain(ws).collect(),
            ),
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
        self.pair_uri_with(uri, device_name, label, &|_| {}, &PairCancel::new())
            .await
    }

    /// As [`Bridge::pair_uri`], reporting each [`PairStep`] to `progress`
    /// and giving up with [`Error::Cancelled`] when `cancel` fires.
    pub async fn pair_uri_with(
        &self,
        uri: &str,
        device_name: &str,
        label: Option<&str>,
        progress: &(dyn Fn(PairStep) + Send + Sync),
        cancel: &PairCancel,
    ) -> Result<Machine> {
        let offer = Bridge::inspect_uri(uri)?;
        if offer.expired {
            return Err(Error::Invalid(
                "this pairing code expired: run `jonggrang tunnel pair` again".into(),
            ));
        }
        let on = |p: PairProgress| progress(p.into());
        let m = self
            .client
            .pair_from_uri_with(uri, device_name, &on, cancel)
            .await?;
        let label = label.or(offer.name.as_deref());
        self.save(m, label)
    }

    /// As [`Bridge::pair_ticket`], with progress and cancel.
    pub async fn pair_ticket_with(
        &self,
        ticket: &str,
        code: &str,
        device_name: &str,
        label: Option<&str>,
        progress: &(dyn Fn(PairStep) + Send + Sync),
        cancel: &PairCancel,
    ) -> Result<Machine> {
        let t: Ticket = ticket.trim().parse()?;
        let on = |p: PairProgress| progress(p.into());
        let m = self.client.pair_with(&t, code, device_name, &on, cancel).await?;
        self.save(m, label)
    }

    /// As [`Bridge::pair_lite`], with progress and cancel.
    #[allow(clippy::too_many_arguments)]
    pub async fn pair_lite_with(
        &self,
        addr: &str,
        host_id: &str,
        code: &str,
        device_name: &str,
        label: Option<&str>,
        progress: &(dyn Fn(PairStep) + Send + Sync),
        cancel: &PairCancel,
    ) -> Result<Machine> {
        let a: LiteAddr = addr.trim().parse()?;
        let on = |p: PairProgress| progress(p.into());
        let m = self
            .client
            .pair_lite_with(&a, host_id, code, device_name, &on, cancel)
            .await?;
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

    /// The connector for a saved machine (its lite fallbacks ride along in
    /// `Machine::lite`).
    /// (Not for ssh/local machines: see [`Bridge::connector_for`].)
    pub fn connector(&self, query: &str) -> Result<SdkConnector> {
        Ok(SdkConnector {
            client: self.client.clone(),
            machine: self.machine(query)?,
        })
    }

    /// The connector for any saved machine: iroh/lite through the SDK,
    /// ssh/local through [`StdioConnector`]. An ssh/local machine's command
    /// is read from the store on every dial, so a reconnect after
    /// [`Bridge::set_machine_session`] uses the new session.
    pub fn connector_for(&self, query: &str) -> Result<Arc<dyn Connector>> {
        let m = self.machine(query)?;
        if matches!(m.transport.as_str(), "ssh" | "local") {
            // Fail now (missing jonggrang, bad target) rather than on dial.
            self.stdio_command_for(&m.id)?;
            return Ok(Arc::new(SavedStdioConnector {
                bridge: self.clone(),
                id: m.id,
            }));
        }
        Ok(Arc::new(SdkConnector {
            client: self.client.clone(),
            machine: m,
        }))
    }

    /// One connection, no reconnecting: for scripts and the probe.
    pub async fn connect_once(&self, query: &str, project: Option<&str>) -> Result<Remote> {
        let c = self.connector_for(query)?.connect().await?;
        let r = Remote::new(c.transport);
        Ok(match project {
            Some(p) => r.with_project(p),
            None => r,
        })
    }

    /// A reconnecting [`Connection`] to a saved machine
    /// ([`Connection::machine`] is its id).
    pub fn connection(&self, query: &str, opts: ConnectOptions) -> Result<Connection> {
        let id = self.machine(query)?.id;
        // A followed session lasts one connection.
        self.follows().remove(&id);
        Ok(Connection::spawn(self.connector_for(query)?, opts).with_machine(id))
    }
}

/// Dials a saved ssh/local machine, reading its command (target, session)
/// from the store on every dial.
struct SavedStdioConnector {
    bridge: Bridge,
    id: String,
}

impl Connector for SavedStdioConnector {
    fn connect(&self) -> BoxFut<'_, Result<Connected>> {
        Box::pin(async move {
            let cmd = self.bridge.stdio_command_for(&self.id)?.ok_or_else(|| {
                Error::NotPaired(format!("machine {} is no longer saved", self.id))
            })?;
            StdioConnector {
                cmd,
                client_name: self.bridge.client_name.clone(),
            }
            .connect()
            .await
        })
    }
}

fn stdio_view(e: StdioEntry, store: &'static str) -> MachineEntry {
    let m = e.machine;
    MachineEntry {
        kind: kind_of(&m),
        target: (m.transport == "ssh").then(|| m.ticket.clone()),
        session: e.session,
        machine: m,
        store,
        lite_fallback: Vec::new(),
    }
}

fn stdio_matches(m: &Machine, query: &str) -> bool {
    let q = query.trim();
    m.name == q || m.id == q || (m.transport == "ssh" && m.ticket == q)
}
