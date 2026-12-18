// Minerva — comandos IPC expuestos al frontend.
//
// Los comandos son la única superficie con la que el frontend interactúa con
// el sistema de archivos. Se mantienen deliberadamente pequeños y sin estado:
// la lógica de negocio vive en el frontend, el acceso privilegiado en Rust.

pub mod backup;
pub mod books;
pub mod clipboard;
pub mod export;
pub mod lookup;
pub mod storage;

pub use storage::{ensure_storage_layout, storage_paths};
