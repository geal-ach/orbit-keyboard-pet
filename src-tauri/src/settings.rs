use serde::{Deserialize, Serialize};
use std::path::Path;

// 처음 만들어지는 스킨 프리셋 이름
pub const DEFAULT_PRESET: &str = "샤오랑";
// 레포와 설치본에 동봉되는 공개 프리셋 (presets/)
pub const PUBLIC_PRESET: &str = "폴라리스";

// 저장 대상은 창 상태와 스킨 선택뿐이다. 입력 내용은 어떤 형태로도 포함하지 않는다.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct Settings {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub size: u32,
    pub opacity: u32,
    pub flip: bool,
    pub always_on_top: bool,
    pub click_through: bool,
    pub autostart: bool,
    pub skin_preset: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            x: None,
            y: None,
            size: 280,
            opacity: 100,
            flip: false,
            always_on_top: true,
            click_through: true,
            autostart: false,
            skin_preset: DEFAULT_PRESET.into(),
        }
    }
}

impl Settings {
    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|s| serde_json::from_str(s.trim_start_matches('\u{feff}')).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Ok(json) = serde_json::to_string_pretty(self) {
            let _ = std::fs::write(path, json);
        }
    }
}
