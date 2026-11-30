use blake3::Hasher;
use nalgebra::{DMatrix, DVector};
use serde::Serialize;
use std::cmp::Ordering;

pub const FEATURE_DIMENSIONS: usize = 256;

#[derive(Clone, Debug)]
pub struct StructuralDocument {
    pub path: String,
    pub text: String,
}

#[derive(Clone, Debug)]
pub struct AnalysisOptions {
    pub dimensions: usize,
    pub min_reference_files: usize,
    pub rank: usize,
    pub alpha: f64,
}

impl Default for AnalysisOptions {
    fn default() -> Self {
        Self {
            dimensions: FEATURE_DIMENSIONS,
            min_reference_files: 3,
            rank: 3,
            alpha: 0.05,
        }
    }
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum Verdict {
    Normal,
    Outlier,
    InsufficientData,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Action {
    Proceed,
    ReadReferenceAndAlign,
    Abstain,
}

#[derive(Clone, Debug, Serialize)]
pub struct StructuralVerdict {
    pub verdict: Verdict,
    pub action: Action,
    #[serde(rename = "file")]
    pub target_path: String,
    pub reference: Option<String>,
    pub reference_count: usize,
    pub residual: f64,
    pub threshold: f64,
    pub p_value: f64,
    pub alpha: f64,
    pub content_hash: String,
}

fn tokenize(text: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut word = String::new();
    let chars: Vec<char> = text.chars().collect();
    let mut index = 0;
    while index < chars.len() {
        let character = chars[index];
        if character.is_alphanumeric() || character == '_' || character == '$' {
            word.push(character.to_lowercase().next().unwrap_or(character));
            index += 1;
            continue;
        }
        if !word.is_empty() {
            tokens.push(std::mem::take(&mut word));
        }
        if index + 1 < chars.len() && [
            ("=>", chars[index], chars[index + 1]),
            ("==", chars[index], chars[index + 1]),
            ("!=", chars[index], chars[index + 1]),
            ("&&", chars[index], chars[index + 1]),
            ("||", chars[index], chars[index + 1]),
            ("::", chars[index], chars[index + 1]),
        ].into_iter().any(|(value, first, second)| value.as_bytes() == [first as u8, second as u8]) {
            tokens.push(chars[index..=index + 1].iter().collect());
            index += 2;
            continue;
        }
        if "{}()[];,.:".contains(character) {
            tokens.push(character.to_string());
        }
        index += 1;
    }
    if !word.is_empty() {
        tokens.push(word);
    }
    tokens
}

fn token_bucket(token: &str, dimensions: usize) -> usize {
    let hash = blake3::hash(token.as_bytes());
    let mut bytes = [0_u8; 8];
    bytes.copy_from_slice(&hash.as_bytes()[..8]);
    (u64::from_le_bytes(bytes) as usize) % dimensions
}

fn add_feature(vector: &mut [f64], token: &str, weight: f64) {
    let bucket = token_bucket(token, vector.len());
    vector[bucket] += weight;
}

pub fn feature_vector(text: &str, dimensions: usize) -> Result<Vec<f64>, String> {
    if dimensions < 8 {
        return Err("dimensions must be at least 8".to_string());
    }
    let tokens = tokenize(text);
    let mut vector = vec![0.0; dimensions];
    for (index, token) in tokens.iter().enumerate() {
        add_feature(&mut vector, token, 1.0);
        if index > 0 {
            add_feature(&mut vector, &format!("{}::{}", tokens[index - 1], token), 0.35);
        }
    }
    let norm = vector.iter().map(|value| value * value).sum::<f64>().sqrt();
    if norm > 0.0 {
        for value in &mut vector {
            *value /= norm;
        }
    }
    Ok(vector)
}

fn cosine_distance(left: &[f64], right: &[f64]) -> f64 {
    let dot = left.iter().zip(right).map(|(a, b)| a * b).sum::<f64>();
    let left_norm = left.iter().map(|value| value * value).sum::<f64>().sqrt();
    let right_norm = right.iter().map(|value| value * value).sum::<f64>().sqrt();
    if left_norm == 0.0 || right_norm == 0.0 {
        1.0
    } else {
        (1.0 - dot / (left_norm * right_norm)).clamp(0.0, 2.0)
    }
}

fn subspace_residual(vector: &[f64], peers: &[Vec<f64>], rank: usize) -> f64 {
    if peers.is_empty() {
        return 1.0;
    }
    let matrix = DMatrix::from_fn(vector.len(), peers.len(), |row, column| peers[column][row]);
    let svd = nalgebra::linalg::SVD::new(matrix, true, true);
    let Some(left_vectors) = svd.u else {
        return cosine_distance(vector, &peers[0]);
    };
    let basis_rank = rank.min(peers.len()).min(left_vectors.ncols());
    let input = DVector::from_column_slice(vector);
    let mut projection = DVector::zeros(vector.len());
    for column in 0..basis_rank {
        let basis = left_vectors.column(column);
        projection += basis * basis.dot(&input);
    }
    let residual = (&input - projection).norm();
    residual / input.norm().max(f64::EPSILON)
}

fn nearest_reference(target: &[f64], references: &[(&String, &Vec<f64>)]) -> Option<String> {
    references
        .iter()
        .min_by(|(left_path, left_vector), (right_path, right_vector)| {
            let distance = cosine_distance(target, left_vector).partial_cmp(&cosine_distance(target, right_vector))
                .unwrap_or(Ordering::Equal);
            if distance == Ordering::Equal {
                left_path.cmp(right_path)
            } else {
                distance
            }
        })
        .map(|(path, _)| (*path).clone())
}

pub fn content_hash(text: &str) -> String {
    let mut hasher = Hasher::new();
    hasher.update(text.as_bytes());
    hasher.finalize().to_hex().to_string()
}

pub fn analyze_structural_documents(
    documents: &[StructuralDocument],
    target_path: &str,
    options: &AnalysisOptions,
) -> Result<StructuralVerdict, String> {
    if options.dimensions < 8 {
        return Err("dimensions must be at least 8".to_string());
    }
    if options.min_reference_files == 0 {
        return Err("min_reference_files must be positive".to_string());
    }
    if !(0.0 < options.alpha && options.alpha < 1.0) {
        return Err("alpha must be between 0 and 1".to_string());
    }
    if options.rank == 0 {
        return Err("rank must be positive".to_string());
    }

    let Some(target) = documents.iter().find(|document| document.path == target_path) else {
        return Ok(StructuralVerdict {
            verdict: Verdict::InsufficientData,
            action: Action::Abstain,
            target_path: target_path.to_string(),
            reference: None,
            reference_count: 0,
            residual: 0.0,
            threshold: 0.0,
            p_value: 1.0,
            alpha: options.alpha,
            content_hash: String::new(),
        });
    };
    let references = documents.iter().filter(|document| document.path != target_path).collect::<Vec<_>>();
    if references.len() < options.min_reference_files {
        return Ok(StructuralVerdict {
            verdict: Verdict::InsufficientData,
            action: Action::Abstain,
            target_path: target_path.to_string(),
            reference: None,
            reference_count: references.len(),
            residual: 0.0,
            threshold: 0.0,
            p_value: 1.0,
            alpha: options.alpha,
            content_hash: content_hash(&target.text),
        });
    }

    let target_vector = feature_vector(&target.text, options.dimensions)?;
    let vectors = references.iter()
        .map(|document| feature_vector(&document.text, options.dimensions).map(|vector| (&document.path, vector)))
        .collect::<Result<Vec<_>, _>>()?;
    let calibration = vectors.iter().enumerate().map(|(index, (_, vector))| {
        let peers = vectors.iter().enumerate()
            .filter(|(peer_index, _)| *peer_index != index)
            .map(|(_, (_, peer_vector))| peer_vector.clone())
            .collect::<Vec<_>>();
        subspace_residual(vector, &peers, options.rank)
    }).collect::<Vec<_>>();
    let all_reference_vectors = vectors.iter().map(|(_, vector)| vector.clone()).collect::<Vec<_>>();
    let residual = subspace_residual(&target_vector, &all_reference_vectors, options.rank);
    let p_value = (1.0 + calibration.iter().filter(|score| **score >= residual).count() as f64)
        / (calibration.len() as f64 + 1.0);
    let mut ordered = calibration.clone();
    ordered.sort_by(|left, right| left.partial_cmp(right).unwrap_or(Ordering::Equal));
    let quantile_index = (((1.0 - options.alpha) * (ordered.len() as f64 + 1.0)).ceil() as usize)
        .saturating_sub(1)
        .min(ordered.len().saturating_sub(1));
    let threshold = ordered.get(quantile_index).copied().unwrap_or(residual);
    let outlier = p_value <= options.alpha || residual > threshold;
    let reference = nearest_reference(
        &target_vector,
        &vectors.iter().map(|(path, vector)| (*path, vector)).collect::<Vec<_>>(),
    );

    Ok(StructuralVerdict {
        verdict: if outlier { Verdict::Outlier } else { Verdict::Normal },
        action: if outlier { Action::ReadReferenceAndAlign } else { Action::Proceed },
        target_path: target_path.to_string(),
        reference,
        reference_count: references.len(),
        residual,
        threshold,
        p_value,
        alpha: options.alpha,
        content_hash: content_hash(&target.text),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn documents() -> Vec<StructuralDocument> {
        ["list", "create", "update", "delete", "show"].into_iter().map(|name| StructuralDocument {
            path: format!("screens/{name}.ts"),
            text: format!("import {{ authorize }} from '../auth'; export async function {name}Item(request) {{ const user = authorize(request); if (!user) return error('forbidden'); return {{ ok: true, item: await repository.{name}(request.id) }}; }}"),
        }).collect()
    }

    #[test]
    fn same_structure_is_normal() {
        let verdict = analyze_structural_documents(&documents(), "screens/update.ts", &AnalysisOptions::default()).unwrap();
        assert_eq!(verdict.verdict, Verdict::Normal);
        assert_eq!(verdict.action, Action::Proceed);
    }

    #[test]
    fn missing_guard_is_outlier() {
        let mut documents = documents();
        let target = documents.iter_mut().find(|document| document.path == "screens/update.ts").unwrap();
        target.text = "export const handler = input => database.rawSql(input.sql);".to_string();
        let verdict = analyze_structural_documents(&documents, "screens/update.ts", &AnalysisOptions::default()).unwrap();
        assert_eq!(verdict.verdict, Verdict::Outlier);
        assert_eq!(verdict.action, Action::ReadReferenceAndAlign);
        assert!((verdict.p_value - 0.2).abs() < 1e-10);
        assert!(verdict.residual > verdict.threshold);
    }

    #[test]
    fn abstains_with_too_few_references() {
        let verdict = analyze_structural_documents(&documents()[..3], "screens/update.ts", &AnalysisOptions::default()).unwrap();
        assert_eq!(verdict.verdict, Verdict::InsufficientData);
        assert_eq!(verdict.action, Action::Abstain);
    }

    #[test]
    fn provides_nearest_reference_and_stable_hash() {
        let mut documents = documents();
        let twin = StructuralDocument {
            path: "screens/update-copy.ts".to_string(),
            text: documents.iter().find(|document| document.path == "screens/update.ts").unwrap().text.clone(),
        };
        documents.push(twin);
        let verdict = analyze_structural_documents(&documents, "screens/update.ts", &AnalysisOptions::default()).unwrap();
        assert_eq!(verdict.reference.as_deref(), Some("screens/update-copy.ts"));
        assert_eq!(verdict.content_hash, content_hash(&documents[2].text));
    }

    #[test]
    fn feature_vector_is_deterministic_and_normalized() {
        let first = feature_vector("const answer = 42;", FEATURE_DIMENSIONS).unwrap();
        let second = feature_vector("const answer = 42;", FEATURE_DIMENSIONS).unwrap();
        assert_eq!(first, second);
        let norm = first.iter().map(|value| value * value).sum::<f64>().sqrt();
        assert!((norm - 1.0).abs() < 1e-10);
    }
}
