//! `vvps.exe --mcp`: VVPS as an MCP server that Claude starts itself (stdin/stdout, one JSON message per
//! line). It answers the tool list at once and starts the editor without a window only when a tool is
//! really called, so it costs nothing in sessions that never touch a video, and the tools are there in
//! every chat, also when VVPS was not running at the start of it. Calls go to the running editor over
//! the same HTTP address as every other client (`server.json`).

use std::io::{BufRead, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

#[derive(Clone)]
struct Core {
    port: u16,
    token: String,
}

/// Why a request to the editor failed. A failed connection means nothing was sent, so it is safe to try again.
struct Fail {
    connect: bool,
    message: String,
}

fn announced() -> Option<Core> {
    let file = crate::home_folder()?.join("server.json");
    let info: Value = serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok()?;
    Some(Core { port: u16::try_from(info["port"].as_u64()?).ok()?, token: info["token"].as_str()?.to_string() })
}

/// Splits a raw HTTP response into status and body; understands `Transfer-Encoding: chunked`.
fn parse_response(raw: &[u8]) -> Result<(u16, Vec<u8>), String> {
    let split = raw.windows(4).position(|w| w == b"\r\n\r\n").ok_or("unvollständige Antwort")?;
    let head = String::from_utf8_lossy(&raw[..split]).to_string();
    let body = &raw[split + 4..];
    let status = head.lines().next().and_then(|l| l.split_whitespace().nth(1)).and_then(|s| s.parse::<u16>().ok()).ok_or("keine Statuszeile")?;
    let chunked = head.lines().any(|l| l.to_ascii_lowercase().replace(' ', "") == "transfer-encoding:chunked");
    if !chunked {
        return Ok((status, body.to_vec()));
    }
    let mut out = Vec::new();
    let mut rest = body;
    loop {
        let end = rest.windows(2).position(|w| w == b"\r\n").ok_or("Chunk ohne Länge")?;
        let size = usize::from_str_radix(String::from_utf8_lossy(&rest[..end]).split(';').next().unwrap_or("").trim(), 16).map_err(|_| "Chunk-Länge")?;
        rest = &rest[end + 2..];
        if size == 0 {
            break;
        }
        if rest.len() < size {
            return Err("Chunk abgeschnitten".into());
        }
        out.extend_from_slice(&rest[..size]);
        rest = rest.get(size + 2..).unwrap_or_default();
    }
    Ok((status, out))
}

fn post(core: &Core, path: &str, body: &str, timeout: Duration) -> Result<(u16, Vec<u8>), Fail> {
    let address = SocketAddr::from(([127, 0, 0, 1], core.port));
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(3)).map_err(|e| Fail { connect: true, message: e.to_string() })?;
    let other = |e: std::io::Error| Fail { connect: false, message: e.to_string() };
    stream.set_read_timeout(Some(timeout)).map_err(other)?;
    let request = format!(
        "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {token}\r\nx-vvps-token: {token}\r\nContent-Type: application/json\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n{body}",
        port = core.port,
        token = core.token,
        length = body.len(),
    );
    stream.write_all(request.as_bytes()).map_err(other)?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).map_err(other)?;
    parse_response(&raw).map_err(|message| Fail { connect: false, message })
}

fn alive(core: &Core) -> bool {
    matches!(post(core, "/api/ping", "{}", Duration::from_secs(5)), Ok((200, _)))
}

/// Starts the editor without a window, detached so that it outlives this session (it is ended on request).
/// With a project it opens that one, otherwise it starts empty.
fn spawn_core(project: Option<&str>) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let make = |flags: u32| {
        let mut command = std::process::Command::new(&exe);
        command.arg("--headless");
        if let Some(project) = project {
            command.arg(project);
        }
        command.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(flags);
        }
        #[cfg(not(windows))]
        let _ = flags;
        command
    };
    // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP, first also leaving the job of the caller (which may end its children).
    match make(0x0000_0008 | 0x0000_0200 | 0x0100_0000).spawn() {
        Ok(_) => Ok(()),
        Err(_) => make(0x0000_0008 | 0x0000_0200).spawn().map(|_| ()).map_err(|e| format!("VVPS lässt sich nicht starten ({}): {e}", exe.display())),
    }
}

static START: Mutex<()> = Mutex::new(());

/// The project this session works on (not the empty one). If the editor is ended in between (update,
/// "VVPS beenden", crash), the next call opens it again instead of a project the chat knows nothing about.
static WORKING_ON: Mutex<Option<String>> = Mutex::new(None);

fn wait_for_core(seconds: u64) -> Option<Core> {
    let until = Instant::now() + Duration::from_secs(seconds);
    while Instant::now() < until {
        std::thread::sleep(Duration::from_millis(300));
        if let Some(core) = announced().filter(alive) {
            return Some(core);
        }
    }
    None
}

/// The editor that runs, or a freshly started one; says which project it opened again, if any.
fn find_or_start() -> Result<(Core, Option<String>), String> {
    let _only_one = START.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(core) = announced().filter(alive) {
        return Ok((core, None));
    }
    let project = WORKING_ON.lock().unwrap_or_else(|e| e.into_inner()).clone().filter(|p| std::path::Path::new(p).is_dir());
    spawn_core(project.as_deref())?;
    if let Some(core) = wait_for_core(if project.is_some() { 15 } else { 40 }) {
        return Ok((core, project));
    }
    // The project would not open (held by another editor?): start empty rather than not at all.
    if project.is_some() {
        spawn_core(None)?;
        if let Some(core) = wait_for_core(30) {
            return Ok((core, None));
        }
    }
    Err("VVPS wurde gestartet, antwortet aber nicht. Ist es installiert (scripts\\install.ps1)?".into())
}

/// After a call that can change the open project: asks the editor which one is open and keeps it.
fn note_project(core: &Core) {
    let Ok((200, bytes)) = post(core, "/api/ping", "{}", Duration::from_secs(5)) else { return };
    let Ok(info) = serde_json::from_slice::<Value>(&bytes) else { return };
    let value = info.get("value").unwrap_or(&info);
    let Some(dir) = value["project"].as_str() else { return };
    let blank = dir.replace('/', "\\").contains("\\.vvps\\leer\\");
    *WORKING_ON.lock().unwrap_or_else(|e| e.into_inner()) = if blank { None } else { Some(dir.to_string()) };
}

fn text_result(id: &Value, text: &str, failed: bool) -> Value {
    json!({"jsonrpc":"2.0","id":id,"result":{"content":[{"type":"text","text":text}],"isError":failed}})
}

/// A tool call: to the editor, which is started if needed.
fn call_core(message: &Value) -> Value {
    let id = &message["id"];
    let body = message.to_string();
    let mut last = String::new();
    for _ in 0..2 {
        let (core, reopened) = match find_or_start() {
            Ok(started) => started,
            Err(error) => return text_result(id, &error, true),
        };
        match post(&core, "/mcp", &body, Duration::from_secs(1800)) {
            Ok((200, bytes)) => {
                let mut answer: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| text_result(id, "unlesbare Antwort von VVPS", true));
                if matches!(message["params"]["name"].as_str(), Some("new_project" | "open_project" | "rename_project" | "blank_project")) {
                    note_project(&core);
                }
                if let (Some(project), Some(content)) = (reopened, answer["result"]["content"].as_array_mut()) {
                    content.push(json!({"type":"text","text":format!("Hinweis: VVPS war beendet worden und ist neu gestartet. Das Projekt {project} ist wieder offen; der Rückgängig-Verlauf davor ist weg.")}));
                }
                return answer;
            }
            Ok((code, bytes)) => return text_result(id, &format!("VVPS antwortet mit {code}: {}", String::from_utf8_lossy(&bytes)), true),
            Err(fail) if fail.connect => last = fail.message, // the editor ended in between: start it again
            Err(fail) => return text_result(id, &format!("Verbindung zu VVPS abgebrochen: {}", fail.message), true),
        }
    }
    text_result(id, &format!("VVPS ist nicht erreichbar: {last}"), true)
}

fn serve(message: Value) -> Option<Value> {
    if message["method"] == "tools/call" && message.get("id").is_some() {
        return Some(call_core(&message));
    }
    // Everything else (start, tool list, ping, notifications) is answered here without the editor.
    let local: crate::mcp::Handler = Arc::new(|_, _| Err("nicht erreichbar".into()));
    crate::mcp::answer(&message, &local)
}

/// The editor that is started from here must not inherit the pipes to Claude: it outlives this process,
/// and a pipe that stays open would keep Claude waiting for the end of the conversation.
#[cfg(windows)]
fn keep_pipes_to_ourselves() {
    use std::os::windows::io::AsRawHandle;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn SetHandleInformation(handle: *mut std::ffi::c_void, mask: u32, flags: u32) -> i32;
    }
    const HANDLE_FLAG_INHERIT: u32 = 1;
    for handle in [std::io::stdin().as_raw_handle(), std::io::stdout().as_raw_handle(), std::io::stderr().as_raw_handle()] {
        if !handle.is_null() {
            // SAFETY: the handles belong to this process; only their inheritance flag is cleared.
            unsafe { SetHandleInformation(handle, HANDLE_FLAG_INHERIT, 0) };
        }
    }
}

pub fn run() {
    #[cfg(windows)]
    keep_pipes_to_ourselves();
    let out = Arc::new(Mutex::new(std::io::stdout()));
    let mut running: Vec<std::thread::JoinHandle<()>> = Vec::new();
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        let Ok(message) = serde_json::from_str::<Value>(line.trim()) else { continue };
        let out = out.clone();
        // One thread per message: a long call must not hold back the others.
        running.push(std::thread::spawn(move || {
            if let Some(answer) = serve(message) {
                let mut out = out.lock().unwrap_or_else(|e| e.into_inner());
                let _ = writeln!(out, "{answer}");
                let _ = out.flush();
            }
        }));
        running.retain(|h| !h.is_finished());
    }
    for handle in running {
        let _ = handle.join();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_plain_and_chunked_responses() {
        let plain = b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}";
        assert_eq!(parse_response(plain).unwrap(), (200, b"{}".to_vec()));
        let chunked = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n";
        assert_eq!(parse_response(chunked).unwrap(), (200, b"abcde".to_vec()));
        assert_eq!(parse_response(b"HTTP/1.1 202 Accepted\r\n\r\n").unwrap().0, 202);
        assert!(parse_response(b"HTTP/1.1 200").is_err());
    }

    #[test]
    fn sends_the_token_both_ways_and_reads_the_answer() {
        let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
        let port = server.server_addr().to_ip().unwrap().port();
        let thread = std::thread::spawn(move || {
            let mut request = server.recv().unwrap();
            let bearer = request.headers().iter().any(|h| h.field.equiv("Authorization") && h.value.as_str() == "Bearer abc");
            let own = request.headers().iter().any(|h| h.field.equiv("x-vvps-token") && h.value.as_str() == "abc");
            let mut body = String::new();
            request.as_reader().read_to_string(&mut body).unwrap();
            let answer = json!({"bearer": bearer, "own": own, "body": body}).to_string();
            request.respond(tiny_http::Response::from_string(answer)).unwrap();
        });
        let core = Core { port, token: "abc".into() };
        let (status, bytes) = post(&core, "/mcp", "{\"x\":1}", Duration::from_secs(5)).ok().unwrap();
        thread.join().unwrap();
        let answer: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(status, 200);
        assert_eq!((answer["bearer"].as_bool(), answer["own"].as_bool(), answer["body"].as_str()), (Some(true), Some(true), Some("{\"x\":1}")));
    }

    #[test]
    fn a_closed_port_counts_as_a_failed_connection() {
        let port = {
            let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            l.local_addr().unwrap().port()
        };
        let fail = post(&Core { port, token: "t".into() }, "/mcp", "{}", Duration::from_secs(1)).err().unwrap();
        assert!(fail.connect);
    }

    #[test]
    fn the_tool_list_needs_no_editor() {
        let list = serve(json!({"jsonrpc":"2.0","id":1,"method":"tools/list"})).unwrap();
        let tools = list["result"]["tools"].as_array().unwrap();
        assert!(tools.len() >= 30 && tools.iter().any(|t| t["name"] == "get_project"));
        assert!(serve(json!({"jsonrpc":"2.0","method":"notifications/initialized"})).is_none());
        let start = serve(json!({"jsonrpc":"2.0","id":2,"method":"initialize","params":{"protocolVersion":"2025-06-18"}})).unwrap();
        assert_eq!(start["result"]["serverInfo"]["name"], "vvps");
    }
}
