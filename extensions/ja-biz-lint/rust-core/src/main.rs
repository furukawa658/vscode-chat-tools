use ja_biz_lint_core::analyze_text;
use std::env;
use std::fs;
use std::io::{self, Read};

fn main() {
    if let Err(error) = run() {
        eprintln!("ja-biz-lint: {error}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let mut args = env::args().skip(1);
    let input = if let Some(path) = args.next() {
        fs::read_to_string(path).map_err(|error| error.to_string())?
    } else {
        let mut value = String::new();
        io::stdin().read_to_string(&mut value).map_err(|error| error.to_string())?;
        value
    };
    let report = analyze_text(&input)?;
    println!("{}", serde_json::to_string_pretty(&report).map_err(|error| error.to_string())?);
    Ok(())
}
