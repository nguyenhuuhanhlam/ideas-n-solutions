use clipboard_tool::config::AppConfig;
use std::path::PathBuf;

fn config_path() -> PathBuf {
    // Argument 1, if given, is the settings file. Otherwise `config.json`
    // next to the working directory. This file holds settings only,
    // never clipboard text.
    std::env::args()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("config.json"))
}

fn main() {
    let path = config_path();
    let config = match AppConfig::load_or_default(&path) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("clipboard-tool: bad config {}: {}", path.display(), e);
            eprintln!("clipboard-tool: falling back to defaults.");
            AppConfig::default()
        }
    };

    #[cfg(windows)]
    {
        if let Err(e) = clipboard_tool::win::run(config, path) {
            eprintln!("clipboard-tool: {}", e);
            std::process::exit(1);
        }
    }

    #[cfg(not(windows))]
    {
        // Non-Windows build: the tray / clipboard listener is
        // Windows-only. This path exists so the translator and
        // config can be developed and tested on Linux.
        println!("clipboard-tool: Windows-only tray app.");
        println!(
            "Config: auto_run={}, translator={}, qr_scanner={}",
            config.auto_run, config.translator.enabled, config.qr_scanner.enabled
        );
        // Demo: read stdin lines, print the translation a pill
        // would show on Windows.
        use std::io::BufRead;
        let stdin = std::io::stdin();
        for line in stdin.lock().lines() {
            let Ok(line) = line else { break };
            let line = line.trim_end_matches(['\r', '\n']);
            if line.is_empty() {
                continue;
            }
            if config.translator.enabled {
                if let Some((word, gloss)) = clipboard_tool::translator::translate(
                    line,
                    config.translator.max_words,
                    config.translator.max_len,
                ) {
                    println!("pill: {} -> {}", word, gloss);
                }
            }
        }
    }
}
