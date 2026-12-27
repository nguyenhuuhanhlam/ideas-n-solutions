use serde::{Deserialize, Serialize};

fn default_true() -> bool {
    true
}

/// Global settings. This is the only thing that may be persisted to
/// disk, and it must never contain clipboard text. Unknown fields
/// from older config files (the removed text-module pipeline) are
/// ignored on load and dropped on the next save.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    /// Master switch: off means copied text and images are ignored.
    /// Tray Pause flips a runtime copy of this, not the file.
    #[serde(default = "default_true")]
    pub auto_run: bool,
    #[serde(default)]
    pub translator: TranslatorConfig,
    #[serde(default)]
    pub qr_scanner: QrConfig,
}

/// Translator settings: a notifier, never a transformer. It reads
/// copied text, looks it up offline, and shows the gloss in a pill;
/// the clipboard is never written by it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranslatorConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// Maximum words in a copied phrase to attempt a lookup.
    #[serde(default = "default_translator_max_words")]
    pub max_words: usize,
    /// Maximum chars in a copied phrase to attempt a lookup.
    #[serde(default = "default_translator_max_len")]
    pub max_len: usize,
}

fn default_translator_max_words() -> usize {
    3
}

fn default_translator_max_len() -> usize {
    40
}

impl Default for TranslatorConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            max_words: default_translator_max_words(),
            max_len: default_translator_max_len(),
        }
    }
}

/// QR scanner settings: a notifier for copied images. It never
/// overwrites the image; only a click on its pill copies the link.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QrConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    /// Images with a side longer than this are not scanned at all
    /// (a guard against gigantic screenshots stalling the worker).
    /// 0 means the default below.
    #[serde(default = "default_qr_max_side")]
    pub max_side: usize,
    /// Clicking the QR pill copies the suggested link/text to the
    /// clipboard (replacing the image). Off = informational only.
    #[serde(default = "default_true")]
    pub copy_on_click: bool,
}

fn default_qr_max_side() -> usize {
    4000
}

impl Default for QrConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            max_side: default_qr_max_side(),
            copy_on_click: true,
        }
    }
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            auto_run: true,
            translator: TranslatorConfig::default(),
            qr_scanner: QrConfig::default(),
        }
    }
}

impl AppConfig {
    /// Load `config.json` next to the executable / working directory
    /// if it exists, otherwise fall back to defaults. A malformed
    /// file is NOT silently ignored: this returns the error so the
    /// caller can report it instead of running with surprise settings.
    pub fn load_or_default(path: &std::path::Path) -> Result<Self, String> {
        match std::fs::read_to_string(path) {
            Ok(text) => serde_json::from_str(&text).map_err(|e| e.to_string()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_pipeline_config_still_loads() {
        // A config.json from before the restructure: pipeline fields
        // are ignored, translator/QR settings survive.
        let text = r#"{"auto_run":false,"overwrite_clipboard":true,"max_chars":1000,
            "modules":[{"enabled":true,"id":"link_detector","order":1,"params":{}}],
            "translator":{"enabled":true,"max_words":5,"max_len":60},
            "qr_scanner":{"enabled":false,"max_side":2000,"copy_on_click":false}}"#;
        let config: AppConfig = serde_json::from_str(text).unwrap();
        assert!(!config.auto_run);
        assert_eq!(config.translator.max_words, 5);
        assert_eq!(config.translator.max_len, 60);
        assert!(!config.qr_scanner.enabled);
        assert_eq!(config.qr_scanner.max_side, 2000);
        // Saving drops the removed fields for good.
        let saved = serde_json::to_string(&config).unwrap();
        assert!(!saved.contains("modules"));
        assert!(!saved.contains("overwrite"));
    }

    #[test]
    fn empty_config_gets_defaults() {
        let config: AppConfig = serde_json::from_str("{}").unwrap();
        assert!(config.auto_run);
        assert!(config.translator.enabled);
        assert_eq!(config.translator.max_words, 3);
        assert!(config.qr_scanner.enabled);
        assert!(config.qr_scanner.copy_on_click);
        assert_eq!(config.qr_scanner.max_side, 4000);
    }
}
