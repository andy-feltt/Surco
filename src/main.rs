//! Harness to exercise the real Android core from a terminal.
use std::{
    io::{self, BufRead},
    path::PathBuf,
};
fn main() {
    let root = PathBuf::from(
        std::env::args_os()
            .nth(1)
            .expect("Indica la carpeta de pruebas"),
    );
    let mut state = surco::Library::open(&root);
    for line in io::stdin().lock().lines().map_while(Result::ok) {
        println!("{}", state.send(&line));
    }
}
