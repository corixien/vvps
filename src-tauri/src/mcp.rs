//! A small MCP server over HTTP on localhost, so Claude Code can drive the editor.

use std::io::Read;
use std::sync::Arc;

use serde_json::{json, Value};

/// What a tool hands back to Claude.
pub enum Content {
    Text(String),
    Jpeg(Vec<u8>),
}

pub type Handler = Arc<dyn Fn(&str, Value) -> Result<Vec<Content>, String> + Send + Sync>;

const INSTRUCTIONS: &str = "Werkzeuge des Videoeditors VVPS. Zuerst get_project aufrufen. \
Alle Änderungen über edit (Sekunden, ein Aufruf = ein Rückgängig-Schritt). \
Das Ergebnis mit view_frames ansehen. Die Projektdatei nie direkt bearbeiten.";

fn tool(name: &str, description: &str, properties: Value, required: &[&str]) -> Value {
    json!({
        "name": name,
        "description": description,
        "inputSchema": { "type": "object", "properties": properties, "required": required }
    })
}

pub fn tools() -> Value {
    let number = json!({"type":"number"});
    let times = json!({"type":"array","items":{"type":"number"},"maxItems":8});
    json!([
        tool("get_project",
            "Aktueller Stand: Format, Medien, Spuren mit Clips (Zeiten in Sekunden), Marker (Kommentare des Menschen), Abspielposition und ausgewählter Clip.",
            json!({}), &[]),
        tool("edit",
            "Schneidet die Timeline. commands ist eine Liste; alle zusammen oder keiner, ein Rückgängig-Schritt. Zeiten in Sekunden. Befehle:\n\
             {cmd:'add_clip', media, track?, at?, offset?, duration?, insert?, params?} – Quelle ab offset. Ohne at ans Ende der Spur. insert:true schiebt Folgendes nach hinten. Titel und Grafiken haben media 'g:…', Texte in params (siehe list_graphics); ohne track kommen sie in eine freie Spur darüber.\n\
             {cmd:'split', at, clip?}\n\
             {cmd:'trim', clip, start?, end?, ripple?} – neue Kanten auf der Timeline; ripple zieht Folgendes nach.\n\
             {cmd:'move', clip, at?, track?}\n\
             {cmd:'delete', clip, ripple?} – ripple schließt die Lücke.\n\
             {cmd:'cut_range', from, to} – Zeitbereich auf allen Spuren herausschneiden und Lücke schließen.\n\
             {cmd:'set_clip', clip, volume? (0-4), opacity? (0-1), scale?, x?, y? (Anteil des Bildes), rotation? (Grad), speed? (0.1-16), brightness? (-1..1), contrast?, saturation? (1 = normal), fit? ('cover'|'contain'), fade_in?, fade_out? (Sekunden), params? (Grafiken; null = Vorgabe)}\n\
             {cmd:'set_transition', clip, transition, duration?} – Übergang in diesen Clip hinein; transition:null entfernt.\n\
             {cmd:'add_track', kind:'video'|'audio'}  {cmd:'set_track', track, muted?, hidden?}\n\
             {cmd:'add_marker', at, text}  {cmd:'update_marker', id, text?, done?}  {cmd:'remove_marker', id}\n\
             {cmd:'set_project', name?, width?, height?, fps?} – z. B. 1080×1920 für Hochkant.",
            json!({"commands":{"type":"array","items":{"type":"object"},"minItems":1}}), &["commands"]),
        tool("import_media", "Dateien ins Projekt holen (absolute Pfade).",
            json!({"paths":{"type":"array","items":{"type":"string"}}}), &["paths"]),
        tool("view_media", "Standbilder aus einer Quelldatei, um das Material zu sehen.",
            json!({"media":{"type":"string"},"times":times}), &["media","times"]),
        tool("view_frames", "So sieht die fertige Timeline zu diesen Zeiten aus (mit Übergängen und Effekten).",
            json!({"times":times}), &["times"]),
        tool("list_graphics",
            "Alle Titel und Grafiken mit ihren params und Vorgaben. Vorlagen liegen als Code in grafiken/.",
            json!({}), &[]),
        tool("save_graphic",
            "Eigene Grafik schreiben oder ändern und als Bild prüfen. name: Kleinbuchstaben und -. code: JavaScript, das graphic({name, description, params, draw(ctx, t, params, info)}) aufruft; ctx ist ein Canvas2D-Kontext mit transparentem Grund, kurze Bildseite = 1080. Vorher den Skill grafiken lesen.",
            json!({"name":{"type":"string"},"code":{"type":"string"}}), &["name","code"]),
        tool("seek", "Abspielposition des Menschen setzen, um ihm eine Stelle zu zeigen.",
            json!({"time":number}), &["time"]),
        tool("list_transitions", "Alle Übergänge mit id, Gruppe (ruhig/edit) und üblicher Länge.", json!({}), &[]),
        tool("undo", "Letzte Änderungen zurücknehmen.", json!({"steps":number}), &[]),
        tool("redo", "Zurückgenommenes wiederherstellen.", json!({"steps":number}), &[]),
        tool("export", "Fertiges MP4 rendern (läuft im Hintergrund, Ergebnis über export_status).",
            json!({"name":{"type":"string","description":"Dateiname ohne Pfad"}}), &[]),
        tool("export_status", "Fortschritt und Pfad des letzten Exports.", json!({}), &[]),
    ])
}

/// Answers one JSON-RPC message; notifications get no answer.
pub fn answer(message: &Value, handler: &Handler) -> Option<Value> {
    let id = message.get("id")?.clone();
    let result = match message["method"].as_str().unwrap_or_default() {
        "initialize" => Ok(json!({
            "protocolVersion": message["params"]["protocolVersion"].as_str().unwrap_or("2025-06-18"),
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "vvps", "version": env!("CARGO_PKG_VERSION") },
            "instructions": INSTRUCTIONS,
        })),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tools() })),
        "tools/call" => {
            let name = message["params"]["name"].as_str().unwrap_or_default();
            let arguments = message["params"]["arguments"].clone();
            let (content, failed) = match handler(name, arguments) {
                Ok(content) => (content, false),
                Err(error) => (vec![Content::Text(error)], true),
            };
            let content: Vec<Value> = content
                .into_iter()
                .map(|c| match c {
                    Content::Text(text) => json!({"type":"text","text":text}),
                    Content::Jpeg(bytes) => {
                        use base64::Engine;
                        let data = base64::engine::general_purpose::STANDARD.encode(bytes);
                        json!({"type":"image","mimeType":"image/jpeg","data":data})
                    }
                })
                .collect();
            Ok(json!({ "content": content, "isError": failed }))
        }
        other => Err(format!("unbekannte Methode {other}")),
    };
    Some(match result {
        Ok(result) => json!({"jsonrpc":"2.0","id":id,"result":result}),
        Err(message) => json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":message}}),
    })
}

/// Only our own Claude process knows the token; browser pages send an Origin.
fn allowed(authorization: Option<&str>, origin: Option<&str>, token: &str) -> bool {
    origin.is_none() && authorization.and_then(|a| a.strip_prefix("Bearer ")) == Some(token)
}

fn handle(mut request: tiny_http::Request, token: &str, handler: &Handler) {
    let header = |name: &'static str| {
        request
            .headers()
            .iter()
            .find(|h| h.field.equiv(name))
            .map(|h| h.value.as_str().to_string())
    };
    let ok = allowed(header("Authorization").as_deref(), header("Origin").as_deref(), token);
    let empty = |code: u16| tiny_http::Response::empty(tiny_http::StatusCode(code));
    if !ok {
        let _ = request.respond(empty(401));
        return;
    }
    if *request.method() != tiny_http::Method::Post {
        let _ = request.respond(empty(405));
        return;
    }
    let mut body = String::new();
    if request.as_reader().take(4 << 20).read_to_string(&mut body).is_err() {
        let _ = request.respond(empty(400));
        return;
    }
    let Ok(message) = serde_json::from_str::<Value>(&body) else {
        let _ = request.respond(empty(400));
        return;
    };
    match answer(&message, handler) {
        Some(reply) => {
            let header = tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"application/json"[..])
                .expect("static header");
            let _ = request.respond(tiny_http::Response::from_string(reply.to_string()).with_header(header));
        }
        None => {
            let _ = request.respond(empty(202));
        }
    }
}

/// Starts the server on a free local port and returns the port.
pub fn serve(token: String, handler: Handler) -> Result<u16, String> {
    let server = tiny_http::Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = server.server_addr().to_ip().ok_or("keine Adresse")?.port();
    std::thread::spawn(move || {
        for request in server.incoming_requests() {
            let (token, handler) = (token.clone(), handler.clone());
            // Tools like export or frame rendering can take a while.
            std::thread::spawn(move || handle(request, &token, &handler));
        }
    });
    Ok(port)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn echo() -> Handler {
        Arc::new(|name, _| match name {
            "fail" => Err("nein".into()),
            _ => Ok(vec![Content::Text(name.into())]),
        })
    }

    #[test]
    fn answers_calls_and_reports_tool_errors() {
        let call = |name: &str| {
            answer(&json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":name}}), &echo()).unwrap()
        };
        assert_eq!(call("get_project")["result"]["content"][0]["text"], "get_project");
        assert_eq!(call("fail")["result"]["isError"], true);
    }

    #[test]
    fn notifications_get_no_reply() {
        let note = json!({"jsonrpc":"2.0","method":"notifications/initialized"});
        assert!(answer(&note, &echo()).is_none());
    }

    #[test]
    fn rejects_wrong_tokens_and_browsers() {
        assert!(allowed(Some("Bearer abc"), None, "abc"));
        assert!(!allowed(Some("Bearer abd"), None, "abc"));
        assert!(!allowed(None, None, "abc"));
        assert!(!allowed(Some("Bearer abc"), Some("https://example.com"), "abc"));
    }
}
