// Minerva — punto de entrada del proceso de escritorio.
// La lógica de la aplicación vive en `lib.rs` para poder reutilizarla en tests.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    minerva_lib::run();
}
