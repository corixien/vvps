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
Das Ergebnis mit view_frames ansehen. Animationen (Zoom, Fahrten, Ein- und Ausblenden) mit Keyframes über set_keys, Aussehen mit add_effect. Alles Gezeichnete (Titel, Grafiken, Formen, Untertitel-Akzent, eigene Motion Graphics) im Video-Design des Projekts halten: get_project → design, Skill video-design; steht dort design_geaendert, zuerst den Menschen fragen. Die .vvps-Projektdatei nie direkt bearbeiten. Arbeitest du nicht im Projektordner, lies mit read_guide die Projektanleitung und die passenden Skills.";

fn tool(name: &str, description: &str, properties: Value, required: &[&str]) -> Value {
    json!({
        "name": name,
        "description": description,
        "inputSchema": { "type": "object", "properties": properties, "required": required }
    })
}

pub fn tools() -> Value {
    let number = json!({"type":"number"});
    let text = json!({"type":"string"});
    let times = json!({"type":"array","items":{"type":"number"},"maxItems":8});
    let pauses = json!({"track":text,"min":number,"pad":number,"threshold":number});
    json!([
        tool("get_project",
            "Aktueller Stand: Format, Medien, Spuren mit Clips (Zeiten in Sekunden, inklusive Keyframes und Effekten), Marker (Kommentare des Menschen), Abspielposition und ausgewählter Clip.",
            json!({}), &[]),
        tool("edit",
            "Schneidet die Timeline. commands ist eine Liste; alle zusammen oder keiner, ein Rückgängig-Schritt. Zeiten in Sekunden. Befehle:\n\
             {cmd:\x27add_clip\x27, media, track?, at?, offset?, duration?, insert?, params?} – Quelle ab offset. Ohne at ans Ende der Spur. insert:true schiebt Folgendes nach hinten. Grafiken haben media \x27g:…\x27, Texte in params.\n\
             {cmd:\x27split\x27, at, clip?|clips?}  (Einstellungsebene: add_clip mit media \x27adjust\x27, at, duration; danach add_effect oder set_clip brightness/contrast/saturation/opacity auf diesen Clip – gilt für alles darunter, für einen Look über den ganzen Film)  {cmd:\x27trim\x27, clip, start?, end?, ripple?, ripple_all?} (ripple_all: Clip behält seinen Platz, verknüpfte Clips gleicher Länge werden mitgekürzt, alles dahinter auf allen Spuren samt Markern und Untertiteln rückt nach)  {cmd:\x27shift_all\x27, at, by} (alles, was ab at beginnt, auf allen Spuren um by Sekunden verschieben; negativ nur in freien Platz)  {cmd:\x27move\x27, clip, at?, track?}  {cmd:\x27move_many\x27, moves:[{clip,at,track?}]}\n\
             {cmd:\x27delete\x27, clip, ripple?, ripple_all?} (ripple_all: Lücke auf allen Spuren schließen, nur wenn dort sonst nichts liegt){cmd:\x27cut_range\x27, from, to, keep_gap?} (alle nicht gesperrten Spuren; Lücke schließt, außer keep_gap)  {cmd:\x27close_gap\x27, track, at}\n\
             {cmd:\x27slip\x27, clip, offset}  {cmd:\x27roll\x27, clip, at}  {cmd:\x27detach_audio\x27, clip} (Bild und Ton bleiben als Gruppe verknüpft; für J-/L-Cut eine Seite allein mit trim)\n\
             {cmd:\x27set_clip\x27, clip, volume? (0-4), opacity? (0-1), scale?, x?, y? (Anteil des Bildes, 0 = Mitte), rotation? (Grad), speed? (0.1-16), brightness? (-1..1), contrast?, saturation? (1 = normal), cropLeft…: crop_left?, crop_top?, crop_right?, crop_bottom? (0..0.95), pan? (-1..1), blend? (normal|multiply|screen|add|overlay|darken|lighten|difference|softlight), fit? (cover|contain), fade_in?, fade_out?, params?}\n\
             KEYFRAMES (Animation, z. B. Zoom): {cmd:\x27set_keys\x27, clip, prop, keys:[{at, value, ease?}]} – at = Sekunden ab Clipanfang. prop: x, y, scale, rotation, opacity, volume, speed, brightness, contrast, saturation, cropLeft, cropTop, cropRight, cropBottom, pan oder fx:<effektId>.<name>. ease (zum nächsten Keyframe): smooth (Standard), linear, in, out, hold, back, elastic, bounce oder bezier mit bezier:[x1,y1,x2,y2] (wie CSS cubic-bezier, x 0 bis 1, y darf darüber hinaus). Leere keys entfernt die Animation. Zoom-In: prop scale, keys [{at:0,value:1},{at:<Cliplänge>,value:1.25}].\n\
             {cmd:\x27set_key\x27, clip, prop, at, value?, ease?}  {cmd:\x27remove_key\x27, clip, prop, at}\n\
             EFFEKTE (siehe list_effects): {cmd:\x27add_effect\x27, clip, kind, params?}  {cmd:\x27set_effect\x27, clip, effect, on?, params?}  {cmd:\x27remove_effect\x27, clip, effect}  {cmd:\x27move_effect\x27, clip, effect, up}  {cmd:\x27copy_effects\x27, from, to:[…], replace?, only?:[effektIds]} (ganze Effektkette mit Keyframes auf andere Clips, z. B. Stimmkette auf alle Zeilen eines Sprechers; Toneffekte nur auf Clips mit Ton)\n\
             {cmd:\x27set_transition\x27, clip, transition, duration?, offset?, side?:\x27in\x27|\x27out\x27} – Übergang am Anfang (in) oder Ende (out) eines Clips; an einem Schnitt ist es derselbe für beide Clips. offset -1 (ganz vor dem Schnitt) bis 1 (ganz danach), 0 = mittig. Passender Sound dazu: list_transitions nennt die Kategorie, dann search_library + use_library (Spitze kurz vor dem Schnitt). Schiebt man Clips auseinander, behält jeder seine Hälfte und blendet gegen Schwarz bzw. das Bild darunter. transition:null entfernt. Grafiken bringen ihre eigene Ein- und Ausblendung mit: ein Übergang ersetzt sie, transition:null bringt sie zurück, set_clip params {_ein:0} / {_aus:0} schaltet sie ganz ab.\n\
             {cmd:\x27set_label\x27, clips:[…], color?:\x27#rrggbb\x27, label?} – Farbe und eigener Name des Clips in der Timeline (leer = entfernen).\n\
             SPUREN: {cmd:\x27add_track\x27, kind:\x27video\x27|\x27audio\x27, name?}  {cmd:\x27remove_track\x27, track}  {cmd:\x27set_track\x27, track, muted?, hidden?, locked?, solo?, name?, volume?, height?}  {cmd:\x27move_track\x27, track, up}\n\
             {cmd:\x27add_marker\x27, at, text}  {cmd:\x27update_marker\x27, id, text?, done?, at?}  {cmd:\x27remove_marker\x27, id}  {cmd:\x27set_range\x27, mark_in?, mark_out?, clear?, clear_in?, clear_out?}\n\
             GRUPPEN: {cmd:\x27group\x27, clips:[…]} (mindestens 2; Gruppen wandern, trennen und kopieren zusammen)  {cmd:\x27ungroup\x27, clips:[…]}\n\
             VIDEO-DESIGN (einheitliches Aussehen aller Vorlagen-Grafiken): {cmd:\x27set_design\x27, preset:\x27klar\x27|\x27zeitung\x27|\x27neon\x27|\x27mango\x27|\x27terminal\x27|\x27kino\x27|\x27trailer\x27|\x27sport\x27|\x27magazin\x27|\x27handschrift\x27|\x27pastell\x27} oder {cmd:\x27set_design\x27, design:null|{id, name, style:\x27balken\x27|\x27karte\x27|\x27kasten\x27|\x27linie\x27|\x27minimal\x27, colors:{bg, panel, text, muted, accent, accent2, onPanel, onAccent}, fonts:{heading, body}, radius, weight, upper, motion:{style:\x27weich\x27|\x27schnell\x27|\x27federnd\x27|\x27linear\x27, speed, anims?:{\x27titel.titel\x27:{anim:{kind,delay,dur}, spacing?, reveal?:\x27none\x27|\x27words\x27|\x27chars\x27}}}}} (anims: eigene Animationen dieses Designs je \x27Vorlage.Element\x27; kind: fade|up|down|left|right|scale|pop|wipe|growX|growY|focus|spread|flicker|rise|swing) – null = Standarddesign. Schriften: Inter, Montserrat, Space Grotesk, Oswald, Bebas Neue, Playfair Display, DM Serif Display, Lora, JetBrains Mono, Caveat oder Segoe UI Variable Display. Der Mensch bearbeitet Teile der Grafiken im Menü Video Design; get_project zeigt das Design.\n\
             UNTERTITEL: {cmd:\x27set_caption\x27, id, text?, start?, end? (Verschiebung in s)}  {cmd:\x27add_caption\x27, at, end, text}  {cmd:\x27remove_caption\x27, id}  {cmd:\x27set_beats\x27, media, bpm?, first?, remove?} (Beat-Raster; first = Sekunde eines Schlags in der Quelle)  {cmd:\x27replace_captions\x27, find, replace} (Name oder Fachwort in allen Untertiteln, Groß/Klein egal)  {cmd:\x27clear_captions\x27, media?}  {cmd:\x27set_caption_style\x27, look? (ruhig|box|wort), size?, y? (0 oben..1 unten), accent?, visible?}\n\
             {cmd:\x27set_project\x27, name?, width?, height?, fps?} – z. B. 1080×1920 für Hochkant.",
            json!({"commands":{"type":"array","items":{"type":"object"},"minItems":1}}), &["commands"]),
        tool("import_media", "Dateien ins Projekt holen (absolute Pfade). copy:true kopiert sie in den Projektordner; war eine Datei schon als Verweis importiert (z. B. durch new_project), wird sie so nachträglich kopiert und das Projekt zeigt danach auf die Kopie.",
            json!({"paths":{"type":"array","items":{"type":"string"}},"copy":{"type":"boolean"}}), &["paths"]),
        tool("view_media", "Standbilder aus einer Quelldatei, um das Material zu sehen.",
            json!({"media":text,"times":times}), &["media","times"]),
        tool("view_frames", "So sieht die fertige Timeline zu diesen Zeiten aus (mit Effekten, Übergängen und Untertiteln).",
            json!({"times":times}), &["times"]),
        tool("list_effects", "Alle Bild-, Farb-, Masken- und Toneffekte mit ihren Werten.", json!({}), &[]),
        tool("list_transitions", "Alle Übergänge mit id, Gruppe (ruhig = Doku/Erklärvideo, edit = Kurzvideo/Reels, kino = Trailer/Cinematic, form = Formen und Blenden), üblicher Länge und der Sound-Kategorie der Bibliothek, die dazu passt (search_library category).", json!({}), &[]),
        tool("list_graphics",
            "Alle Titel und Grafiken mit ihren params und Vorgaben. Vorlagen liegen als Code in grafiken/.",
            json!({}), &[]),
        tool("save_graphic",
            "Eigene Grafik schreiben oder ändern und als Bild prüfen. name: Kleinbuchstaben und -. code: JavaScript, das graphic({name, description, params, draw(ctx, t, params, info)}) aufruft; ctx ist ein Canvas2D-Kontext mit transparentem Grund, kurze Bildseite = 1080. Vorher den Skill grafiken lesen.",
            json!({"name":text,"code":text}), &["name","code"]),
        tool("transcribe",
            "Sprache erkennen (Whisper) und als Untertitel anlegen. Dauert etwa so lang wie das Material. track: Spur mit Sprache (sonst alle). language: de, en … (sonst automatisch). vocabulary: Fachbegriffe und Namen für die Schreibweise. model: small oder turbo.",
            json!({"track":text,"language":text,"vocabulary":text,"model":text}), &[]),
        tool("get_transcript", "Die Untertitel mit Zeiten auf der Timeline.", json!({}), &[]),
        tool("find_pauses", "Sprechpausen suchen und dem Menschen markieren, ohne zu schneiden. min: Mindestlänge in s (0.6), pad: Rest Stille je Seite (0.12), threshold: dB (sonst automatisch).",
            pauses.clone(), &[]),
        tool("cut_pauses", "Sprechpausen suchen und sofort herausschneiden (ein Rückgängig-Schritt).", pauses, &[]),
        tool("duck_music", "Musik leiser, solange gesprochen wird (schreibt Lautstärke-Keyframes). music: Spur mit Musik, voice: Spur mit Sprache oder Liste von Spuren, level: Anteil während der Sprache (0.25).",
            json!({"music":text,"voice":{"type":["string","array"],"items":{"type":"string"}},"level":number}), &["music"]),
        tool("search_library", "In der Bibliothek aus Sounds und Musik suchen. query (deutsch oder englisch: wusch, einschlag, aufbau, klick, ruhig, episch …), kind (sfx|musik), category (whoosh, impact, riser, uebergang, klick, pop, ding, kamera, glitch, fehler, atmo / bei Musik die Stimmung: ruhig, froehlich, energisch, episch, duester, spannend, groovig, humorvoll, melancholisch), mood, min_seconds, max_seconds, bpm_min, bpm_max, only_cc0, limit. Jede Zeile beginnt mit der Kennung für use_library. Qualität 0-100 ist gemessen (übersteuert, Stille, Länge), nicht gehört; der Mensch bewertet nach.",
            json!({"query":text,"kind":text,"category":text,"mood":text,"min_seconds":number,"max_seconds":number,"bpm_min":number,"bpm_max":number,"only_cc0":{"type":"boolean"},"limit":number}), &[]),
        tool("use_library", "Sound oder Musik aus der Bibliothek auf die Timeline legen: id (aus search_library), at (Sekunden), track (sonst freie Tonspur), volume (Faktor auf die vorgeschlagene Lautstärke), duration, fade_in, fade_out. Musik: unter Sprache ca. 0.25 insgesamt, am Ende ausblenden. Lizenzpflichtige Stücke merken sich ihre Quellenangabe (get_credits).",
            json!({"id":text,"at":number,"track":text,"volume":number,"duration":number,"fade_in":number,"fade_out":number}), &["id"]),
        tool("find_online_sounds", "Im Netz (Openverse = Freesound, Wikimedia Commons und Jamendo; nur CC0 und CC BY) nach Sounds oder Musik suchen, wenn die Bibliothek nichts Passendes hat. Hilft das nicht, weitere Quellen: Skill sound-musik, dann add_sound_from_url. query bevorzugt englisch, kind sfx|musik, only_cc0. Danach fetch_online_sound.",
            json!({"query":text,"kind":text,"only_cc0":{"type":"boolean"}}), &["query"]),
        tool("fetch_online_sound", "Ein Ergebnis von find_online_sounds in die Bibliothek laden (wird gemessen und benannt; zu schlechte Qualität wird abgelehnt). Danach use_library.",
            json!({"id":text,"kind":text,"category":text}), &["id"]),
        tool("add_sound_from_url", "Eine frei nutzbare Audiodatei von irgendeiner Seite (gefunden per Websuche, Quellenliste im Skill sound-musik) in die Bibliothek laden: nur CC0 und CC BY, nur Direktlinks auf mp3/wav/flac/ogg/m4a/aac/opus über https. url = Datei, page = Seite, auf der die Lizenz steht (vorher dort prüfen!), license = cc0 | cc-by-4.0 | cc-by-3.0, title, creator (bei CC BY Pflicht), kind sfx|musik, category (Art oder Stimmung, sonst geraten), credit (fertige Quellenzeile, sonst gebaut). Wird gemessen und benannt, zu schlechte Qualität wird abgelehnt. Danach use_library. Lade nur, was du wirklich einsetzt.",
            json!({"url":text,"page":text,"license":text,"title":text,"creator":text,"kind":text,"category":text,"credit":text}), &["url","page","license","title"]),
        tool("get_credits", "Die Quellenangaben, die zu den benutzten Sounds und Musikstücken genannt werden müssen (CC BY). Sie landen beim Export auch in einer Textdatei neben dem Video; für die Videobeschreibung hier abholen.", json!({}), &[]),
        tool("detect_beats", "Takt einer Musik erkennen (clip oder media). Nennt BPM und die Schlagzeiten auf der Timeline, zum Schneiden auf den Beat; die Marken erscheinen am Clip. Raster verschieben: set_beats in edit.",
            json!({"clip":text,"media":text}), &[]),
        tool("cancel_transcribe", "Laufende Spracherkennung abbrechen.", json!({}), &[]),
        tool("freeze_frame", "Standbild: hält das Bild bei at (Sekunden) für duration an.",
            json!({"clip":text,"at":number,"duration":number}), &["clip","at"]),
        tool("measure_loudness", "Lautheit der fertigen Tonmischung (alle Spuren wie beim Export) nach EBU R128: integriert in LUFS, Umfang, True Peak, lauteste 3 s. Ohne from/to der ganze Film oder der markierte Bereich. Ziel: YouTube -14 bis -16, Shorts -14, Peak unter -1.",
            json!({"from":number,"to":number}), &[]),
        tool("sync_audio", "Gesondert aufgenommenen Ton (Mikro, Recorder) per Wellenvergleich an den Kameraton anlegen: clip = Tonclip auf der Timeline, to = Videoclip mit Kameraton. Der Tonclip liegt danach unter dem Video und deckt es ab. mute_camera schaltet den Kameraton stumm. Meldet, wie sicher der Treffer ist.",
            json!({"clip":text,"to":text,"mute_camera":{"type":"boolean"}}), &["clip","to"]),
        tool("track_motion", "Bewegung verfolgen: folgt einem Bildbereich eines Videoclips Bild für Bild (vorwärts und rückwärts ab at) und schreibt Keyframes. Ohne follow/stabilize bewegt sich die Maske mit (mask = Effekt-id, sonst die erste Maske; mit area und ohne Maske wird eine neue angelegt), z. B. Gesicht verpixeln: Clip duplizieren, Weichzeichner und Maske drauf, verfolgen. follow = Clip-ids (Titel, Grafik, Bild), die am Punkt kleben (ihr Abstand zum Punkt bei at bleibt). stabilize = Clip ruhig stellen: 0 hält den Punkt fest, z. B. 1 glättet nur das Wackeln über 1 s (zoomt so weit wie nötig, ersetzt Position/Größe-Keyframes des Clips). area = Mitte x, y, Breite, Höhe relativ zum Quellbild (0 bis 1), at = Sekunde auf der Timeline, an der Maske/area stimmen. scale = auch die Größe verfolgen. Bereich mit Kanten oder Muster wählen, keine glatten Flächen. Höchstens 2 Minuten am Stück.",
            json!({"clip":text,"mask":text,"area":{"type":"object","properties":{"x":number,"y":number,"width":number,"height":number}},"at":number,"scale":{"type":"boolean"},"follow":{"type":"array","items":text},"stabilize":number}), &["clip"]),
        tool("reverse_clip", "Clip rückwärts abspielen (höchstens 90 s).", json!({"clip":text}), &["clip"]),
        tool("import_lut", "Eine .cube-Datei (Farb-Look) ins Projekt holen.", json!({"path":text}), &["path"]),
        tool("seek", "Abspielposition des Menschen setzen, um ihm eine Stelle zu zeigen.",
            json!({"time":number}), &["time"]),
        tool("undo", "Letzte Änderungen zurücknehmen.", json!({"steps":number}), &[]),
        tool("redo", "Zurückgenommenes wiederherstellen.", json!({"steps":number}), &[]),
        tool("export", "Fertiges Video rendern (läuft im Hintergrund, Ergebnis über export_status).",
            json!({"name":{"type":"string","description":"Dateiname ohne Pfad"},"format":{"type":"string","enum":["mp4","hevc","webm","prores","gif","mp3","wav"]},"width":number,"height":number,"fps":number,"quality":{"type":"string","enum":["small","good","best"]},"framing":{"type":"string","enum":["crop","bars","blur"]},"from":number,"to":number,"mute":{"type":"boolean"},"burnCaptions":{"type":"boolean"},"srt":{"type":"boolean"}}), &[]),
        tool("export_status", "Fortschritt und Pfad des letzten Exports.", json!({}), &[]),
        tool("read_guide", "Anleitung des offenen Projekts: ohne name die Projektanleitung (CLAUDE.md) und die Liste der Skills (planung, schnitt, trailer, doku, vlog, shorts, sound-musik, grafiken, video-design …), mit name den Skill. Zuerst aufrufen, wenn du nicht im Projektordner arbeitest.",
            json!({"name":text}), &[]),
        tool("list_projects", "Das offene Projekt und die zuletzt benutzten Projekte (Name | Ordner).", json!({}), &[]),
        tool("open_project", "Ein Projekt öffnen: Name aus list_projects, Ordner oder .vvps-Datei. Das Fenster wechselt mit. Nicht möglich während eines Exports oder einer Spracherkennung.",
            json!({"project":text}), &["project"]),
        tool("new_project", "Neues Projekt anlegen und öffnen: Ordner unter Videos\\VVPS mit medien, exports, grafiken, CLAUDE.md und Skills. Ohne name ein vorläufiger Name aus brief (später rename_project). brief = was der Mensch bisher über das Video gesagt hat (wird AUFTRAG.md), files = absolute Pfade, die gleich importiert werden (copy: true kopiert sie in den Ordner). Die Antwort nennt den Ordner: im Chat das Arbeitsverzeichnis dorthin wechseln, dann Skill planung.",
            json!({"name":text,"brief":text,"files":{"type":"array","items":text},"copy":{"type":"boolean"}}), &[]),
        tool("blank_project", "Ein leeres, namenloses Startprojekt zeigen, damit im Editor nichts Altes zu sehen ist, solange der Mensch sein Video beschreibt. Wird nicht gespeichert; das echte Projekt kommt danach mit new_project.", json!({}), &[]),
        tool("rename_project", "Das offene Projekt umbenennen, samt Projektdatei und Ordner (wenn der Ordner wie das Projekt heißt). Klappt nicht, solange ein Programm im Ordner arbeitet: im Chat das Arbeitsverzeichnis erst danach in den Ordner wechseln. Die Antwort nennt den neuen Ordner.",
            json!({"name":text}), &["name"]),
        tool("ui_url", "Adresse der Editor-Oberfläche für den Browser. Die Seite zum Zuschauen und Eingreifen; view_frames und Exporte laufen auch ohne sie (der Kern zeichnet dann in einem unsichtbaren Fenster).", json!({}), &[]),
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
