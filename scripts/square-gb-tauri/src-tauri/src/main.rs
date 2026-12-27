// SPDX-License-Identifier: BSD-3-Clause
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("Could not start Tetorica GB Sound Driver Synth");
}
