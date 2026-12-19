//! The second way into the editor: the same commands and events as the Tauri window, over HTTP on
//! 127.0.0.1. A browser tab (for example the browser pane of Claude Desktop) can be the editor
//! window with it. The window and Claude keep using the same core, so nothing here changes how
//! the standalone app works.
//!
//! Rules that stay: only 127.0.0.1, only with the token, no foreign `Origin`, and the MCP address
//! `/mcp` takes no browser requests at all.

use std::collections::{HashMap, VecDeque};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use serde::{de::DeserializeOwned, Serialize};
use serde_json::{json, Value};
use tauri::async_runtime::block_on;
use tauri::{AppHandle, Emitter, Manager};

use crate::editor::{editor, lock};
use crate::mcp::{self, Handler};
use crate::{api, editor as ed};

/// Events a page that was away for a while can still catch up on.
const KEPT: usize = 400;
/// A page that did not ask for this long is gone.
const LIVE: Duration = Duration::from_secs(35);
const LONG_POLL: Duration = Duration::from_secs(20);
/// Events of which only the newest matters.
const LATEST: [&str; 3] = ["state", "export", "job"];
/// Asks to render something: answered within a minute or never.
const REQUESTS: [&str; 4] = ["frame-request", "graphic-info", "graphic-check", "export-request"];
const MAX_BODY: u64 = 1 << 30;

struct Event {
    seq: u64,
    name: String,
    payload: Value,
    /// Only this page gets it.
    only: Option<String>,
    at: Instant,
}

struct Client {
    seen: Instant,
    since: Instant,
    visible: bool,
}

#[derive(Default)]
struct Inner {
    seq: u64,
    /// Events up to here were dropped, a page behind them has to start over.
    lost: u64,
    events: VecDeque<Event>,
    clients: HashMap<String, Client>,
}

/// What the core tells the pages in browsers. The Tauri window gets its events the Tauri way.
#[derive(Default)]
pub struct Hub {
    inner: Mutex<Inner>,
    wake: Condvar,
}

/// Names this run of the program, so a page that outlived a restart notices and starts over.
pub fn epoch() -> u64 {
    static EPOCH: std::sync::OnceLock<u64> = std::sync::OnceLock::new();
    *EPOCH.get_or_init(|| {
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |d| d.as_nanos() as u64);
        // Stays below 2^53: a page keeps it as a floating point number.
        ((nanos ^ (u64::from(std::process::id()) << 20)) & ((1 << 52) - 1)) | 1
    })
}

pub struct Polled {
    pub seq: u64,
    pub events: Vec<Value>,
    pub reset: bool,
}

impl Hub {
    pub fn push(&self, name: &str, payload: Value, only: Option<String>) {
        let mut inner = lock(&self.inner);
        inner.seq += 1;
        let seq = inner.seq;
        if LATEST.contains(&name) {
            inner.events.retain(|e| e.name != name);
        }
        inner.events.push_back(Event { seq, name: name.into(), payload, only, at: Instant::now() });
        while inner.events.len() > KEPT {
            if let Some(old) = inner.events.pop_front() {
                inner.lost = old.seq;
            }
        }
        drop(inner);
        self.wake.notify_all();
    }

    pub fn seq(&self) -> u64 {
        lock(&self.inner).seq
    }

    pub fn touch(&self, client: &str, visible: bool) {
        let mut inner = lock(&self.inner);
        let now = Instant::now();
        inner.clients.retain(|_, c| c.seen.elapsed() < Duration::from_secs(600));
        let entry = inner.clients.entry(client.into()).or_insert(Client { seen: now, since: now, visible });
        entry.seen = now;
        entry.visible = visible;
    }

    /// Waits for news after `since`; an empty answer after a while keeps the line alive.
    pub fn poll(&self, client: &str, visible: bool, since: u64, epoch: Option<u64>, wait: Duration) -> Polled {
        self.touch(client, visible);
        let deadline = Instant::now() + wait;
        let mut inner = lock(&self.inner);
        loop {
            if since < inner.lost || epoch.is_some_and(|e| e != self::epoch()) {
                return Polled { seq: inner.seq, events: Vec::new(), reset: true };
            }
            let fresh: Vec<Value> = inner
                .events
                .iter()
                .filter(|e| e.seq > since)
                .filter(|e| e.only.as_deref().is_none_or(|only| only == client))
                .filter(|e| !(REQUESTS.contains(&e.name.as_str()) && e.at.elapsed() > Duration::from_secs(60)))
                .map(|e| json!({ "name": e.name, "payload": e.payload }))
                .collect();
            let now = Instant::now();
            if !fresh.is_empty() || now >= deadline {
                let seq = inner.seq;
                if let Some(c) = inner.clients.get_mut(client) {
                    c.seen = now;
                }
                return Polled { seq, events: fresh, reset: false };
            }
            inner = self.wake.wait_timeout(inner, deadline - now).unwrap_or_else(|p| p.into_inner()).0;
        }
    }

    /// The page that renders pictures: a visible one first, the oldest of them.
    pub fn renderer(&self) -> Option<String> {
        let inner = lock(&self.inner);
        inner
            .clients
            .iter()
            .filter(|(_, c)| c.seen.elapsed() < LIVE)
            .min_by_key(|(_, c)| (!c.visible, c.since))
            .map(|(id, _)| id.clone())
    }

    pub fn alive(&self, client: &str) -> bool {
        lock(&self.inner).clients.get(client).is_some_and(|c| c.seen.elapsed() < LIVE)
    }
}

/// The Tauri window is open and has loaded the page.
fn window_present(app: &AppHandle) -> bool {
    editor(app).window_ready.load(std::sync::atomic::Ordering::SeqCst) && !app.webview_windows().is_empty()
}

/// Who can draw pictures now: "fenster" (the Tauri window), "browser" (a page) or "keine".
pub fn surface(app: &AppHandle) -> &'static str {
    if window_present(app) {
        "fenster"
    } else if editor(app).hub.renderer().is_some() {
        "browser"
    } else {
        "keine"
    }
}

/// Tells every window and page.
pub fn emit<S: Serialize + Clone>(app: &AppHandle, name: &str, payload: S) {
    let _ = app.emit(name, payload.clone());
    editor(app).hub.push(name, serde_json::to_value(payload).unwrap_or(Value::Null), None);
}

/// Asks for something only a page can do (drawing). Goes to the editor window if there is one,
/// else to one page in a browser. Returns who got it, "window" or the page's id.
pub fn request(app: &AppHandle, name: &str, payload: Value) -> Result<String, String> {
    // Without a window of its own the core draws in one nobody sees, so that the page in the
    // browser may lie in the background (the browser slows pages down that are not shown).
    let mut problem = None;
    if editor(app).headless {
        match render_window(app) {
            Ok(()) => *lock(&editor(app).render_used) = Instant::now(),
            Err(error) => problem = Some(error),
        }
    }
    if window_present(app) {
        app.emit(name, payload).map_err(|e| e.to_string())?;
        return Ok("window".into());
    }
    match editor(app).hub.renderer() {
        Some(page) => {
            editor(app).hub.push(name, payload, Some(page.clone()));
            Ok(page)
        }
        None => Err(format!(
            "Es ist keine Oberfläche offen, die das Bild zeichnen könnte.{} Das Editorfenster oder die Seite im Browser muss geöffnet sein (Adresse: Werkzeug ui_url).",
            problem.map_or(String::new(), |p| format!(" Das unsichtbare Zeichenfenster ging nicht auf: {p}."))
        )),
    }
}

/// The window that is open but out of sight: far outside the screen, not in the task bar, and told
/// not to slow itself down. It is the normal editor page, without the terminal.
fn render_window(app: &AppHandle) -> Result<(), String> {
    let editor = editor(app);
    let _one_at_a_time = lock(&editor.render_start);
    if app.get_webview_window("render").is_none() {
        editor.window_ready.store(false, std::sync::atomic::Ordering::SeqCst);
        let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("render");
        tauri::WebviewWindowBuilder::new(app, "render", tauri::WebviewUrl::default())
            .title("VVPS (Zeichenfenster)")
            .inner_size(1280.0, 720.0)
            .position(-32000.0, -32000.0)
            .decorations(false)
            .resizable(false)
            .skip_taskbar(true)
            .focused(false)
            .data_directory(data)
            .additional_browser_args(&format!(
                "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling {}",
                std::env::var("VVPS_RENDER_ARGS").unwrap_or_default()
            ))
            .build()
            .map_err(|e| e.to_string())?;
        watch_render_window(app.clone());
    }
    let started = Instant::now();
    while !editor.window_ready.load(std::sync::atomic::Ordering::SeqCst) {
        if started.elapsed() > Duration::from_secs(40) {
            return Err("die Seite hat sich nicht gemeldet".into());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Ok(())
}

/// Closes the drawing window when it was not needed for a while; it takes memory.
fn watch_render_window(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(20));
        let Some(window) = app.get_webview_window("render") else { return };
        let busy = ed::export_status(&app).state == "rendering";
        if !busy && lock(&editor(&app).render_used).elapsed() > Duration::from_secs(600) {
            let _ = window.destroy();
            return;
        }
    });
}

/// Is the one who got the request still there?
pub fn renderer_alive(app: &AppHandle, who: &str) -> bool {
    if who == "window" {
        !app.webview_windows().is_empty()
    } else {
        editor(app).hub.alive(who)
    }
}

pub struct Web {
    app: AppHandle,
    token: String,
    port: u16,
    handler: Handler,
}

/// Starts the server, on `preferred` if that is free. Returns the port.
pub fn serve(app: AppHandle, token: String, preferred: u16, handler: Handler) -> Result<u16, String> {
    let server = tiny_http::Server::http(("127.0.0.1", preferred))
        .or_else(|_| tiny_http::Server::http("127.0.0.1:0"))
        .map_err(|e| e.to_string())?;
    let port = server.server_addr().to_ip().ok_or("keine Adresse")?.port();
    let web = Arc::new(Web { app, token, port, handler });
    std::thread::spawn(move || {
        for request in server.incoming_requests() {
            let web = web.clone();
            std::thread::spawn(move || {
                // A fault in one request must not leave the others hanging.
                let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| web.handle(request)));
            });
        }
    });
    Ok(port)
}

struct Head {
    method: tiny_http::Method,
    path: String,
    query: HashMap<String, String>,
    headers: HashMap<String, String>,
}

impl Head {
    fn of(request: &tiny_http::Request) -> Head {
        let url = request.url();
        let (path, query) = url.split_once('?').unwrap_or((url, ""));
        let query = query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .map(|(k, v)| (decode(k), decode(v)))
            .collect();
        let headers = request
            .headers()
            .iter()
            .map(|h| (h.field.as_str().as_str().to_ascii_lowercase(), h.value.as_str().to_string()))
            .collect();
        Head { method: request.method().clone(), path: decode(path), query, headers }
    }

    fn header(&self, name: &str) -> Option<&str> {
        self.headers.get(name).map(String::as_str)
    }
}

fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Some(byte) = std::str::from_utf8(&bytes[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn reply(request: tiny_http::Request, code: u16, kind: &str, body: Vec<u8>) {
    let mut response = tiny_http::Response::from_data(body).with_status_code(code);
    for (name, value) in [("Content-Type", kind), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff")] {
        if let Ok(header) = tiny_http::Header::from_bytes(name.as_bytes(), value.as_bytes()) {
            response.add_header(header);
        }
    }
    let _ = request.respond(response);
}

fn fail(request: tiny_http::Request, code: u16, message: &str) {
    reply(request, code, "text/plain; charset=utf-8", message.as_bytes().to_vec());
}

fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() {
        Some("html") => "text/html; charset=utf-8",
        Some("js" | "mjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("avif") => "image/avif",
        Some("bmp") => "image/bmp",
        Some("mp4" | "m4v") => "video/mp4",
        Some("mov") => "video/quicktime",
        Some("webm") => "video/webm",
        Some("mkv") => "video/x-matroska",
        Some("wav") => "audio/wav",
        Some("mp3") => "audio/mpeg",
        Some("m4a" | "aac") => "audio/mp4",
        Some("ogg" | "oga" | "opus") => "audio/ogg",
        Some("flac") => "audio/flac",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        Some("otf") => "font/otf",
        Some("wasm") => "application/wasm",
        _ => "application/octet-stream",
    }
}

/// `bytes=a-b`, `bytes=a-` or `bytes=-n` against a file of `length` bytes.
fn parse_range(text: &str, length: u64) -> Option<(u64, u64)> {
    let spec = text.strip_prefix("bytes=")?;
    let (from, to) = spec.split_once('-')?;
    if length == 0 {
        return None;
    }
    let (start, end) = match (from.trim().parse::<u64>().ok(), to.trim().parse::<u64>().ok()) {
        (Some(start), Some(end)) => (start, end.min(length - 1)),
        (Some(start), None) => (start, length - 1),
        (None, Some(suffix)) if suffix > 0 => (length.saturating_sub(suffix), length - 1),
        _ => return None,
    };
    (start <= end && start < length).then_some((start, end))
}

const PAGE_POLICY: &str = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; \
img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; \
connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

impl Web {
    fn host_ok(&self, head: &Head) -> bool {
        head.header("host").is_some_and(|h| h == format!("127.0.0.1:{}", self.port) || h == format!("localhost:{}", self.port))
    }

    /// Only the editor's own pages may ask, pages of other sites never.
    fn origin_ok(&self, head: &Head) -> bool {
        head.header("origin").is_none_or(|o| o == format!("http://127.0.0.1:{}", self.port) || o == format!("http://localhost:{}", self.port))
    }

    fn token_ok(&self, given: Option<&str>) -> bool {
        given.is_some_and(|t| !t.is_empty() && t == self.token)
    }

    fn handle(&self, request: tiny_http::Request) {
        let head = Head::of(&request);
        if !self.host_ok(&head) {
            return fail(request, 403, "falscher Host");
        }
        if head.path == "/mcp" {
            return self.mcp(request, &head);
        }
        if !self.origin_ok(&head) {
            return fail(request, 403, "fremde Seite");
        }
        let header_token = head.header("x-vvps-token").map(str::to_string);
        if let Some(command) = head.path.strip_prefix("/api/") {
            if !self.token_ok(header_token.as_deref()) {
                return fail(request, 401, "Token fehlt");
            }
            if head.method != tiny_http::Method::Post {
                return fail(request, 405, "nur POST");
            }
            let command = command.to_string();
            return self.api(request, &head, &command);
        }
        if head.path == "/poll" {
            if !self.token_ok(header_token.as_deref()) {
                return fail(request, 401, "Token fehlt");
            }
            return self.poll(request, &head);
        }
        if head.path == "/file" {
            if !self.token_ok(head.query.get("t").map(String::as_str)) {
                return fail(request, 401, "Token fehlt");
            }
            return self.file(request, &head);
        }
        self.page(request, &head);
    }

    fn mcp(&self, mut request: tiny_http::Request, head: &Head) {
        let bearer = head.header("authorization").and_then(|a| a.strip_prefix("Bearer "));
        if head.header("origin").is_some() || !self.token_ok(bearer) {
            return fail(request, 401, "nicht erlaubt");
        }
        if head.method != tiny_http::Method::Post {
            return fail(request, 405, "nur POST");
        }
        let mut body = String::new();
        if request.as_reader().take(4 << 20).read_to_string(&mut body).is_err() {
            return fail(request, 400, "Anfrage unlesbar");
        }
        let Ok(message) = serde_json::from_str::<Value>(&body) else { return fail(request, 400, "kein JSON") };
        match mcp::answer(&message, &self.handler) {
            Some(answer) => reply(request, 200, "application/json", answer.to_string().into_bytes()),
            None => {
                let _ = request.respond(tiny_http::Response::empty(tiny_http::StatusCode(202)));
            }
        }
    }

    /// The built page of the editor.
    fn page(&self, request: tiny_http::Request, head: &Head) {
        if head.method != tiny_http::Method::Get && head.method != tiny_http::Method::Head {
            return fail(request, 405, "nur GET");
        }
        let path = head.path.trim_start_matches('/');
        let path = if path.is_empty() { "index.html" } else { path };
        if Path::new(path).components().any(|c| !matches!(c, Component::Normal(_))) {
            return fail(request, 404, "gibt es nicht");
        }
        let found = match std::env::var_os("VVPS_UI_DIR") {
            Some(dir) => std::fs::read(Path::new(&dir).join(path)).ok().map(|bytes| (bytes, mime(Path::new(path)).to_string())),
            None => self.app.asset_resolver().get(path.to_string()).map(|a| (a.bytes, a.mime_type)),
        };
        let Some((bytes, kind)) = found else { return fail(request, 404, "gibt es nicht") };
        let mut response = tiny_http::Response::from_data(bytes);
        for (name, value) in [("Content-Type", kind.as_str()), ("Cache-Control", "no-cache"), ("Content-Security-Policy", PAGE_POLICY), ("X-Content-Type-Options", "nosniff"), ("Referrer-Policy", "no-referrer")] {
            if let Ok(header) = tiny_http::Header::from_bytes(name.as_bytes(), value.as_bytes()) {
                response.add_header(header);
            }
        }
        let _ = request.respond(response);
    }

    fn poll(&self, request: tiny_http::Request, head: &Head) {
        let client = head.query.get("client").cloned().unwrap_or_default();
        if client.is_empty() {
            return fail(request, 400, "client fehlt");
        }
        let visible = head.query.get("visible").is_some_and(|v| v == "1");
        let since = head.query.get("since").and_then(|s| s.parse().ok()).unwrap_or(0);
        let epoch = head.query.get("epoch").and_then(|s| s.parse().ok());
        let polled = editor(&self.app).hub.poll(&client, visible, since, epoch, LONG_POLL);
        let body = json!({ "seq": polled.seq, "events": polled.events, "reset": polled.reset });
        reply(request, 200, "application/json", body.to_string().into_bytes());
    }

    /// Files the editor may show: what the Tauri window may load, too.
    fn file(&self, request: tiny_http::Request, head: &Head) {
        let Some(wanted) = head.query.get("p") else { return fail(request, 400, "p fehlt") };
        let path = PathBuf::from(wanted);
        if !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
            return fail(request, 403, "kein erlaubter Pfad");
        }
        if !self.app.asset_protocol_scope().is_allowed(&path) {
            return fail(request, 403, "Datei ist nicht freigegeben");
        }
        let Ok(mut file) = std::fs::File::open(&path) else { return fail(request, 404, "gibt es nicht") };
        let Ok(length) = file.metadata().map(|m| m.len()) else { return fail(request, 404, "gibt es nicht") };
        let wanted_range = head.header("range");
        let range = wanted_range.and_then(|r| parse_range(r, length));
        if wanted_range.is_some() && range.is_none() && length > 0 {
            let mut response = tiny_http::Response::empty(tiny_http::StatusCode(416));
            if let Ok(h) = tiny_http::Header::from_bytes(&b"Content-Range"[..], format!("bytes */{length}").as_bytes()) {
                response.add_header(h);
            }
            let _ = request.respond(response);
            return;
        }
        let (code, start, end) = match range {
            Some((start, end)) => (206, start, end),
            None => (200, 0, length.saturating_sub(1)),
        };
        let size = if length == 0 { 0 } else { end - start + 1 };
        if start > 0 && file.seek(SeekFrom::Start(start)).is_err() {
            return fail(request, 500, "Datei nicht lesbar");
        }
        let mut headers = vec![
            ("Content-Type", mime(&path).to_string()),
            ("Accept-Ranges", "bytes".to_string()),
            ("Cache-Control", "no-cache".to_string()),
            ("X-Content-Type-Options", "nosniff".to_string()),
        ];
        if code == 206 {
            headers.push(("Content-Range", format!("bytes {start}-{end}/{length}")));
        }
        let headers = headers
            .into_iter()
            .filter_map(|(n, v)| tiny_http::Header::from_bytes(n.as_bytes(), v.as_bytes()).ok())
            .collect();
        let response = tiny_http::Response::new(tiny_http::StatusCode(code), headers, file.take(size), Some(size as usize), None);
        let _ = request.respond(response);
    }

    fn api(&self, mut request: tiny_http::Request, head: &Head, command: &str) {
        let mut body = Vec::new();
        if request.as_reader().take(MAX_BODY).read_to_end(&mut body).is_err() {
            return fail(request, 400, "Anfrage unlesbar");
        }
        let json_body = head.header("content-type").is_some_and(|t| t.contains("json"));
        let (args, raw) = if json_body {
            match if body.is_empty() { Ok(json!({})) } else { serde_json::from_slice::<Value>(&body) } {
                Ok(args) => (args, Vec::new()),
                Err(e) => return fail(request, 400, &format!("kein JSON: {e}")),
            }
        } else {
            (Value::Null, body)
        };
        let client = head.header("x-vvps-client").unwrap_or("page").to_string();
        let visible = head.header("x-vvps-visible").is_some_and(|v| v == "1");
        editor(&self.app).hub.touch(&client, visible);
        match call(&self.app, command, &args, &raw, head, &client) {
            Ok(value) => reply(request, 200, "application/json", serde_json::to_vec(&value).unwrap_or_default()),
            Err(message) => fail(request, 400, &message),
        }
    }
}

fn get<T: DeserializeOwned>(args: &Value, key: &str) -> Result<T, String> {
    serde_json::from_value(args.get(key).cloned().unwrap_or(Value::Null)).map_err(|e| format!("{key}: {e}"))
}

fn json_of<T: Serialize>(result: Result<T, String>) -> Result<Value, String> {
    result.map(|v| serde_json::to_value(v).unwrap_or(Value::Null))
}

fn header_number(head: &Head, name: &str) -> Result<u64, String> {
    head.header(name).and_then(|v| v.parse().ok()).ok_or_else(|| format!("{name} fehlt"))
}

/// One command of the window. The list is the one of `main.rs`.
fn call(app: &AppHandle, command: &str, a: &Value, raw: &[u8], head: &Head, client: &str) -> Result<Value, String> {
    let app_handle = || app.clone();
    match command {
        "ping" => Ok(json!({
            "app": "vvps",
            "pid": std::process::id(),
            "windows": app.webview_windows().len(),
            "headless": editor(app).headless,
            "project": lock(&editor(app).store).dir.display().to_string(),
        })),
        "init" => Ok(api::init_for(app, client, true)),
        "quit" => {
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(300));
                app.exit(0);
            });
            Ok(Value::Null)
        }
        "pick" => pick(app, a),
        "run" => json_of(api::run(app_handle(), get(a, "commands")?)),
        "undo" => json_of(api::undo(app_handle(), get(a, "steps")?)),
        "redo" => json_of(api::redo(app_handle(), get(a, "steps")?)),
        "import" => json_of(block_on(api::import(app_handle(), get(a, "paths")?, get(a, "mode")?))),
        "open_project" => json_of(block_on(api::open_project(app_handle(), get(a, "dir")?))),
        "new_project" => json_of(block_on(api::new_project(app_handle(), get(a, "name")?, get(a, "brief")?, get(a, "files")?, get(a, "mode")?))),
        "rename_project" => json_of(block_on(api::rename_project(app_handle(), get(a, "name")?))),
        "recent_projects" => Ok(api::recent_projects(app_handle())),
        "forget_project" => {
            api::forget_project(app_handle(), get(a, "dir")?);
            Ok(Value::Null)
        }
        "delete_graphic" => json_of(api::delete_graphic(app_handle(), get(a, "name")?)),
        "reveal" => json_of(api::reveal(get(a, "path")?)),
        "set_ui" => {
            api::set_ui(app_handle(), get(a, "playhead")?, get(a, "selected")?);
            Ok(Value::Null)
        }
        "answer_frame" => {
            let id = header_number(head, "x-id")?;
            api::answer_frame_bytes(app, id, head.header("x-error").is_some(), raw);
            Ok(Value::Null)
        }
        "graphic_source" => json_of(api::graphic_source(app_handle(), get(a, "id")?)),
        "save_thumbnail" => json_of(ed::save_thumbnail(app, raw)),
        "export" => json_of(block_on(api::export(app_handle(), get(a, "options")?))),
        "export_chunk" => json_of(ed::export_chunk(app, header_number(head, "x-position")?, raw)),
        "export_progress" => json_of(ed::export_progress(app, get(a, "progress")?)),
        "export_finish" => {
            ed::export_finish(app, get(a, "error")?);
            Ok(Value::Null)
        }
        "export_cancel" => {
            ed::export_cancel(app);
            Ok(Value::Null)
        }
        "speech_status" => Ok(api::speech_status()),
        "speech_install" => json_of(api::speech_install(app_handle(), get(a, "items")?)),
        "transcribe" => json_of(block_on(api::transcribe(app_handle(), get(a, "track")?, get(a, "model")?, get(a, "language")?, get(a, "vocabulary")?))),
        "find_pauses" => block_on(api::find_pauses(app_handle(), get(a, "track")?, get(a, "min")?, get(a, "pad")?, get(a, "threshold")?)),
        "duck" => json_of(block_on(api::duck(app_handle(), get(a, "music")?, get(a, "voice")?, get(a, "level")?))),
        "cancel_transcribe" => {
            api::cancel_transcribe();
            Ok(Value::Null)
        }
        "detect_beats" => block_on(api::detect_beats(app_handle(), get(a, "media")?)),
        "library_status" => block_on(api::library_status(app_handle())),
        "library_search" => block_on(api::library_search(get(a, "query")?)),
        "library_rate" => json_of(block_on(api::library_rate(get(a, "id")?, get(a, "rating")?))),
        "library_online" => block_on(api::library_online(get(a, "query")?, get(a, "kind")?, get(a, "onlyCc0")?)),
        "library_fetch" => block_on(api::library_fetch(get(a, "id")?, get(a, "kind")?)),
        "library_install" => json_of(block_on(api::library_install(app_handle()))),
        "library_use" => json_of(block_on(api::library_use(
            app_handle(),
            get(a, "id")?,
            get(a, "at")?,
            get(a, "track")?,
            get(a, "volume")?,
            get(a, "duration")?,
            get(a, "fadeIn")?,
            get(a, "fadeOut")?,
        ))),
        "library_open" => json_of(api::library_open()),
        "credits" => Ok(json!(api::credits(app_handle()))),
        "freeze_frame" => json_of(block_on(api::freeze_frame(app_handle(), get(a, "clip")?, get(a, "at")?, get(a, "seconds")?))),
        "track_motion" => json_of(block_on(api::track_motion(
            app_handle(),
            get(a, "clip")?,
            get(a, "mask")?,
            get(a, "area")?,
            get(a, "at")?,
            get(a, "scale")?,
            get(a, "follow")?,
            get(a, "stabilize")?,
        ))),
        "reverse_clip" => json_of(block_on(api::reverse_clip(app_handle(), get(a, "clip")?))),
        "measure_loudness" => block_on(api::measure_loudness(app_handle(), get(a, "from")?, get(a, "to")?)),
        "sync_audio" => json_of(block_on(api::sync_audio(app_handle(), get(a, "clip")?, get(a, "to")?, get::<Option<bool>>(a, "muteCamera")?.unwrap_or(false)))),
        "relink_media" => json_of(block_on(api::relink_media(app_handle(), get(a, "media")?, get(a, "path")?))),
        "remove_media" => json_of(api::remove_media(app_handle(), get(a, "media")?)),
        "import_lut" => json_of(api::import_lut(app_handle(), get(a, "path")?)),
        "read_lut" => json_of(api::read_lut(app_handle(), get(a, "name")?)),
        "save_picture" => json_of(block_on(api::save_picture(app_handle(), get(a, "data")?, get(a, "kind")?))),
        "pty_start" | "pty_write" | "pty_resize" => Err("Das Terminal gibt es nur im VVPS-Fenster.".into()),
        other => Err(format!("unbekannter Befehl {other}")),
    }
}

/// The file dialog of Windows, for pages that cannot open one themselves.
fn pick(app: &AppHandle, a: &Value) -> Result<Value, String> {
    use tauri_plugin_dialog::DialogExt;
    let mut dialog = app.dialog().file();
    if let Some(title) = a["title"].as_str() {
        dialog = dialog.set_title(title);
    }
    if let Some(start) = a["defaultPath"].as_str() {
        let start = Path::new(start);
        if start.is_dir() {
            dialog = dialog.set_directory(start);
        } else if let Some(parent) = start.parent().filter(|p| p.is_dir()) {
            dialog = dialog.set_directory(parent);
        }
    }
    for filter in a["filters"].as_array().into_iter().flatten() {
        let name = filter["name"].as_str().unwrap_or("Dateien");
        let extensions: Vec<&str> = filter["extensions"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
        dialog = dialog.add_filter(name, &extensions);
    }
    let path = |p: tauri_plugin_dialog::FilePath| p.into_path().map(|p| p.display().to_string()).map_err(|e| e.to_string());
    if a["directory"].as_bool() == Some(true) {
        return dialog.blocking_pick_folder().map(path).transpose().map(|p| json!(p));
    }
    if a["multiple"].as_bool() == Some(true) {
        let picked = dialog.blocking_pick_files().map(|list| list.into_iter().map(path).collect::<Result<Vec<_>, _>>()).transpose()?;
        return Ok(json!(picked));
    }
    dialog.blocking_pick_file().map(path).transpose().map(|p| json!(p))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SHORT: Duration = Duration::from_millis(20);

    #[test]
    fn ranges_are_cut_to_the_file() {
        assert_eq!(parse_range("bytes=0-", 100), Some((0, 99)));
        assert_eq!(parse_range("bytes=10-19", 100), Some((10, 19)));
        assert_eq!(parse_range("bytes=90-500", 100), Some((90, 99)));
        assert_eq!(parse_range("bytes=-10", 100), Some((90, 99)));
        assert_eq!(parse_range("bytes=100-", 100), None);
        assert_eq!(parse_range("bytes=5-2", 100), None);
        assert_eq!(parse_range("items=0-1", 100), None);
    }

    #[test]
    fn addresses_are_decoded() {
        assert_eq!(decode("C%3A%5CVideos%5CM%C3%BCll%20Film.mp4"), "C:\\Videos\\Müll Film.mp4");
        assert_eq!(decode("100%"), "100%");
    }

    #[test]
    fn the_hub_gives_news_once_and_keeps_only_the_newest_state() {
        let hub = Hub::default();
        hub.push("state", json!(1), None);
        hub.push("state", json!(2), None);
        hub.push("seek", json!(3), None);
        let polled = hub.poll("a", true, 0, None, SHORT);
        assert_eq!(polled.events.len(), 2);
        assert_eq!(polled.events[0]["payload"], 2);
        assert_eq!(hub.poll("a", true, polled.seq, None, SHORT).events.len(), 0);
    }

    #[test]
    fn a_page_from_an_earlier_run_is_told_to_start_over() {
        let hub = Hub::default();
        assert!(!hub.poll("a", true, 0, Some(epoch()), SHORT).reset);
        assert!(hub.poll("a", true, 7, Some(epoch() + 2), SHORT).reset);
        // JavaScript reads numbers as doubles: the epoch must survive that.
        assert_eq!(epoch() as f64 as u64, epoch());
    }

    #[test]
    fn requests_go_to_one_page_only() {
        let hub = Hub::default();
        hub.touch("a", true);
        hub.touch("b", true);
        hub.push("frame-request", json!({"id": 1}), Some("a".into()));
        assert_eq!(hub.poll("a", true, 0, None, SHORT).events.len(), 1);
        assert_eq!(hub.poll("b", true, 0, None, SHORT).events.len(), 0);
        assert_eq!(hub.renderer().as_deref(), Some("a"));
    }
}
