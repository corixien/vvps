//! The catalogue of effects, shared with the window as `src/engine/effects.json`.

use std::sync::LazyLock;

use serde::Deserialize;
use serde_json::{Map, Value};

#[derive(Debug, Deserialize)]
pub struct ParamInfo {
    pub key: String,
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub default: Value,
    pub choices: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
pub struct EffectInfo {
    pub kind: String,
    pub name: String,
    pub group: String,
    pub params: Vec<ParamInfo>,
}

pub static EFFECTS: LazyLock<Vec<EffectInfo>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../src/engine/effects.json")).expect("effects.json")
});

pub fn info(kind: &str) -> Result<&'static EffectInfo, String> {
    EFFECTS
        .iter()
        .find(|e| e.kind == kind)
        .ok_or_else(|| format!("Effekt {kind} gibt es nicht (siehe list_effects)"))
}

impl EffectInfo {
    pub fn param(&self, key: &str) -> Result<&ParamInfo, String> {
        self.params.iter().find(|p| p.key == key).ok_or_else(|| {
            let known: Vec<&str> = self.params.iter().map(|p| p.key.as_str()).collect();
            format!("{} kennt {key} nicht, nur: {}", self.kind, known.join(", "))
        })
    }
}

impl ParamInfo {
    pub fn number(&self, value: f64) -> f64 {
        if let Some(choices) = &self.choices {
            return value.round().clamp(0.0, choices.len().saturating_sub(1) as f64);
        }
        value.clamp(self.min.unwrap_or(f64::MIN), self.max.unwrap_or(f64::MAX))
    }

    /// A value as it may be stored.
    pub fn check(&self, value: Value) -> Result<Value, String> {
        match (&self.default, value) {
            (Value::Number(_), Value::Number(n)) => Ok(self.number(n.as_f64().unwrap_or(0.0)).into()),
            (Value::String(default), Value::String(text)) => {
                let colour = default.starts_with('#');
                let valid = text.len() == 7 && text.starts_with('#') && text[1..].chars().all(|c| c.is_ascii_hexdigit());
                if colour && !valid {
                    return Err(format!("{}: Farbe als #rrggbb", self.key));
                }
                Ok(text.into())
            }
            _ => Err(format!("{}: falsche Art von Wert", self.key)),
        }
    }
}

/// The stored values with the defaults filled in.
pub fn values(kind: &str, params: &Map<String, Value>) -> Map<String, Value> {
    let Ok(info) = info(kind) else { return params.clone() };
    info.params
        .iter()
        .map(|p| (p.key.clone(), params.get(&p.key).unwrap_or(&p.default).clone()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_default_is_valid() {
        for effect in EFFECTS.iter() {
            for param in &effect.params {
                assert_eq!(
                    param.check(param.default.clone()).unwrap().as_f64(),
                    param.default.as_f64(),
                    "{}.{}",
                    effect.kind,
                    param.key
                );
            }
        }
    }
}
