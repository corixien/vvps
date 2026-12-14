#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod probe;

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            probe::probe_autotest,
            probe::probe_save,
            probe::probe_done
        ])
        .run(tauri::generate_context!())
        .expect("VVPS konnte nicht gestartet werden");
}
