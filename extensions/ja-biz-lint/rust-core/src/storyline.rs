use crate::{LintOptions, analyze_text_with_options};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

const DOC_TYPES: &[&str] = &["plan", "proposal", "approval", "report", "explanation"];
const SECTIONS: &[&str] = &[
    "purpose",
    "relationship",
    "current-issues",
    "requirements",
    "alternatives",
    "schedule",
    "team",
    "financials",
    "risks",
    "roadmap",
    "agreement",
    "next-steps",
];
const PLACEMENTS: &[&str] = &["main", "appendix", "decision"];
const KINDS: &[&str] = &["fact", "calc", "hypothesis", "unconfirmed"];
const REVIEW_TITLE: &str = "推測した内容のレビュー依頼";
const DECISION_TITLE: &str = "判断事項";

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct StorylineInput {
    meta: StoryMeta,
    claims: Vec<Claim>,
    #[serde(default)]
    calculations: Vec<Calculation>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct StoryMeta {
    title: String,
    doc_type: String,
    internal: bool,
    audience: String,
    purpose: String,
    #[serde(default)]
    approved: bool,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Claim {
    id: String,
    section: String,
    placement: String,
    #[serde(default)]
    title: Option<String>,
    lead: String,
    #[serde(default)]
    logic: Option<String>,
    #[serde(default)]
    evidence: Vec<String>,
    #[serde(default)]
    sources: Vec<String>,
    kind: String,
    #[serde(default)]
    calc: Option<String>,
    #[serde(default)]
    decider: Option<String>,
    #[serde(default)]
    due: Option<String>,
    #[serde(default)]
    benefit: Option<Benefit>,
    #[serde(default)]
    questions: Vec<String>,
    #[serde(default)]
    answers: Vec<String>,
    #[serde(default)]
    addresses: Vec<String>,
    #[serde(default)]
    roles: Option<Vec<Role>>,
    #[serde(default)]
    escalation: Option<String>,
    #[serde(default)]
    customer_inputs: Option<Vec<String>>,
    #[serde(default)]
    backup: Option<String>,
    #[serde(default)]
    phases: Option<Vec<Phase>>,
    #[serde(default)]
    stop_criteria: Option<String>,
    #[serde(default)]
    risks: Option<Vec<Risk>>,
    #[serde(default)]
    options: Option<Vec<OptionClaim>>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Benefit {
    text: String,
    reason: String,
    kind: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Role {
    role: String,
    tasks: Vec<String>,
    skills: Vec<String>,
    #[serde(default)]
    record: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Phase {
    name: String,
    #[serde(default)]
    depends_on: Vec<String>,
    done: String,
    deliverables: Vec<String>,
    #[serde(default)]
    critical: bool,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Risk {
    risk: String,
    probability: String,
    impact: String,
    trigger: String,
    response: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct OptionClaim {
    option: String,
    adopted: bool,
    reason: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Calculation {
    id: String,
    label: String,
    formula: String,
    inputs: HashMap<String, CalculationInput>,
    unit: String,
    #[serde(default)]
    digits: usize,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct CalculationInput {
    value: f64,
    source: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct CalculationResult {
    pub id: String,
    pub label: String,
    pub formula: String,
    pub unit: String,
    pub result: f64,
    pub accepted_text: Vec<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct StoryItem {
    pub id: String,
    pub section: String,
    pub kind: String,
    pub lead: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct AppendixItem {
    pub id: String,
    pub lead: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct DecisionItem {
    pub id: String,
    pub kind: String,
    pub lead: String,
    pub decider: Option<String>,
    pub due: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct ReviewItem {
    pub id: String,
    pub lead: String,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
pub struct DesignCheck {
    pub traced: Vec<String>,
    pub untraced_numbers: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct StorylineReport {
    pub status: String,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
    pub calculations: Vec<CalculationResult>,
    pub story: Vec<StoryItem>,
    pub appendix: Vec<AppendixItem>,
    pub decision_items: Vec<DecisionItem>,
    pub review_items: Vec<ReviewItem>,
    pub design_check: Option<DesignCheck>,
    pub limitations: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Token {
    Number(String),
    Name(String),
    Add,
    Subtract,
    Multiply,
    Divide,
    LeftParen,
    RightParen,
}

struct FormulaParser<'a> {
    tokens: &'a [Token],
    inputs: &'a HashMap<String, CalculationInput>,
    index: usize,
}

impl<'a> FormulaParser<'a> {
    fn new(tokens: &'a [Token], inputs: &'a HashMap<String, CalculationInput>) -> Self {
        Self {
            tokens,
            inputs,
            index: 0,
        }
    }

    fn parse(mut self) -> Result<f64, String> {
        let value = self.expression()?;
        if let Some(token) = self.tokens.get(self.index) {
            return Err(format!("unexpected token {token:?}"));
        }
        if !value.is_finite() {
            return Err("formula result is not finite".to_string());
        }
        Ok(value)
    }

    fn expression(&mut self) -> Result<f64, String> {
        let mut value = self.term()?;
        loop {
            let operator = self.tokens.get(self.index).cloned();
            match operator {
                Some(Token::Add) => {
                    self.index += 1;
                    value += self.term()?;
                }
                Some(Token::Subtract) => {
                    self.index += 1;
                    value -= self.term()?;
                }
                _ => break,
            }
        }
        Ok(value)
    }

    fn term(&mut self) -> Result<f64, String> {
        let mut value = self.factor()?;
        loop {
            let operator = self.tokens.get(self.index).cloned();
            match operator {
                Some(Token::Multiply) => {
                    self.index += 1;
                    value *= self.factor()?;
                }
                Some(Token::Divide) => {
                    self.index += 1;
                    let divisor = self.factor()?;
                    if divisor == 0.0 {
                        return Err("division by zero".to_string());
                    }
                    value /= divisor;
                }
                _ => break,
            }
        }
        Ok(value)
    }

    fn factor(&mut self) -> Result<f64, String> {
        let token = self
            .tokens
            .get(self.index)
            .cloned()
            .ok_or_else(|| "formula ended early".to_string())?;
        self.index += 1;
        match token {
            Token::Number(number) => number
                .parse::<f64>()
                .map_err(|error| format!("invalid number {number}: {error}")),
            Token::Name(name) => self
                .inputs
                .get(&name)
                .map(|input| input.value)
                .ok_or_else(|| format!("unknown input '{name}' in formula")),
            Token::LeftParen => {
                let value = self.expression()?;
                if self.tokens.get(self.index) != Some(&Token::RightParen) {
                    return Err("missing ')'".to_string());
                }
                self.index += 1;
                Ok(value)
            }
            Token::Subtract => Ok(-self.factor()?),
            other => Err(format!("unexpected factor {other:?}")),
        }
    }
}

fn tokenize_formula(formula: &str) -> Result<Vec<Token>, String> {
    let mut tokens = Vec::new();
    let characters: Vec<char> = formula.chars().collect();
    let mut index = 0;
    while index < characters.len() {
        let character = characters[index];
        if character.is_whitespace() {
            index += 1;
            continue;
        }
        let token = match character {
            '+' => Token::Add,
            '-' => Token::Subtract,
            '*' => Token::Multiply,
            '/' => Token::Divide,
            '(' => Token::LeftParen,
            ')' => Token::RightParen,
            _ => {
                let start = index;
                if character.is_ascii_digit() {
                    while index < characters.len()
                        && (characters[index].is_ascii_digit() || characters[index] == '.')
                    {
                        index += 1;
                    }
                    Token::Number(characters[start..index].iter().collect())
                } else {
                    while index < characters.len()
                        && !characters[index].is_whitespace()
                        && !matches!(characters[index], '+' | '-' | '*' | '/' | '(' | ')')
                    {
                        index += 1;
                    }
                    let name: String = characters[start..index].iter().collect();
                    if name.is_empty() {
                        return Err(format!("unsupported token '{character}'"));
                    }
                    Token::Name(name)
                }
            }
        };
        if !matches!(token, Token::Number(_) | Token::Name(_)) {
            index += 1;
        }
        tokens.push(token);
    }
    Ok(tokens)
}

pub fn evaluate_storyline_formula(
    formula: &str,
    inputs: &HashMap<String, CalculationInput>,
) -> Result<f64, String> {
    let tokens = tokenize_formula(formula)?;
    FormulaParser::new(&tokens, inputs).parse()
}

fn required_sections(doc_type: &str) -> Option<&'static [&'static str]> {
    match doc_type {
        "plan" => Some(&[
            "purpose",
            "current-issues",
            "requirements",
            "alternatives",
            "schedule",
            "team",
            "risks",
            "next-steps",
        ]),
        "proposal" => Some(&[
            "purpose",
            "relationship",
            "current-issues",
            "requirements",
            "alternatives",
            "schedule",
            "team",
            "risks",
            "roadmap",
            "next-steps",
        ]),
        "approval" => Some(&[
            "purpose",
            "current-issues",
            "alternatives",
            "financials",
            "risks",
            "agreement",
            "next-steps",
        ]),
        "report" => Some(&["purpose", "current-issues", "risks", "next-steps"]),
        "explanation" => Some(&["purpose"]),
        _ => None,
    }
}

fn nonempty(value: &str) -> bool {
    !value.trim().is_empty()
}

fn valid_id(id: &str) -> bool {
    let mut characters = id.chars();
    characters
        .next()
        .is_some_and(|value| value.is_ascii_uppercase())
        && characters.all(|value| value.is_ascii_alphanumeric() || value == '-')
}

fn ends_with_predicate(value: &str) -> bool {
    let trimmed = value.trim_end_matches(|character: char| {
        character.is_whitespace()
            || matches!(character, '。' | '．' | '.' | '」' | '』' | '）' | ')')
    });
    trimmed.chars().last().is_some_and(|value| {
        matches!(
            value,
            'る' | 'す' | 'た' | 'い' | 'だ' | 'う' | 'く' | 'ぐ' | 'ぶ' | 'む' | 'つ' | 'ぬ'
        )
    })
}

fn normalize(value: &str) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .collect::<String>()
        .replace('\n', " ")
}

fn formatted_values(value: f64, digits: usize) -> Vec<String> {
    let fixed = format!("{value:.digits$}");
    let (whole, fraction) = fixed.split_once('.').unwrap_or((&fixed, ""));
    let sign = if whole.starts_with('-') { "-" } else { "" };
    let unsigned = whole.trim_start_matches('-');
    let mut grouped = String::new();
    for (index, character) in unsigned.chars().rev().enumerate() {
        if index > 0 && index % 3 == 0 {
            grouped.push(',');
        }
        grouped.push(character);
    }
    grouped = grouped.chars().rev().collect();
    let grouped = if fraction.is_empty() {
        format!("{sign}{grouped}")
    } else {
        format!("{sign}{grouped}.{fraction}")
    };
    if fixed == grouped {
        vec![fixed]
    } else {
        vec![fixed, grouped]
    }
}

fn check_text_claim(claim: &Claim, errors: &mut Vec<String>) {
    let at = format!("claims.{}", claim.id);
    if claim
        .title
        .as_ref()
        .is_some_and(|title| title.chars().count() > 26)
    {
        errors.push(format!("{at}.title: keep at most 26 characters"));
    }
    if !nonempty(&claim.lead) {
        errors.push(format!("{at}.lead: text is required"));
    } else if !ends_with_predicate(&claim.lead) {
        errors.push(format!(
            "{at}.lead: end with a predicate (verb, adjective or copula), not a noun or particle"
        ));
    }
    if !SECTIONS.contains(&claim.section.as_str()) {
        errors.push(format!(
            "{at}.section: unsupported section {}",
            claim.section
        ));
    }
    if !PLACEMENTS.contains(&claim.placement.as_str()) {
        errors.push(format!(
            "{at}.placement: expected main, appendix or decision"
        ));
    }
    if !KINDS.contains(&claim.kind.as_str()) {
        errors.push(format!(
            "{at}.kind: expected fact, calc, hypothesis or unconfirmed"
        ));
    }
    if let Some(title) = &claim.title {
        if !nonempty(title) {
            errors.push(format!("{at}.title: text is required"));
        }
    }
    if let Some(logic) = &claim.logic {
        if !nonempty(logic) {
            errors.push(format!("{at}.logic: text is required"));
        }
    }
    if claim.placement == "main" && claim.logic.is_none() && claim.kind != "unconfirmed" {
        errors.push(format!("{at}.logic: main claims need supporting logic"));
    }
}

fn collect_design_text(value: &Value, key: &str, inside: bool, output: &mut Vec<String>) {
    let text_keys: HashSet<&str> = [
        "text",
        "title",
        "body",
        "emphasis",
        "notes",
        "note",
        "label",
        "speaker_notes",
    ]
    .into_iter()
    .collect();
    let text_containers: HashSet<&str> = ["headers", "rows", "placeholders"].into_iter().collect();
    match value {
        Value::String(text) if text_keys.contains(key) || inside => output.push(normalize(text)),
        Value::Array(items) => {
            for item in items {
                collect_design_text(item, key, inside, output);
            }
        }
        Value::Object(object) => {
            for (child, item) in object {
                collect_design_text(
                    item,
                    child,
                    text_containers.contains(child.as_str()) || key == "placeholders",
                    output,
                );
            }
        }
        _ => {}
    }
}

fn design_slides(design: &Value) -> Result<Vec<(String, Vec<String>)>, String> {
    let slides = design
        .get("slides")
        .and_then(Value::as_array)
        .ok_or_else(|| "design.slides: array is required".to_string())?;
    Ok(slides
        .iter()
        .map(|slide| {
            let title = slide
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string();
            let mut texts = Vec::new();
            collect_design_text(slide, "", false, &mut texts);
            (title, texts)
        })
        .collect())
}

fn number_tokens(value: &str) -> Vec<String> {
    let characters: Vec<char> = value.chars().collect();
    let mut output = Vec::new();
    let mut index = 0;
    while index < characters.len() {
        if !characters[index].is_ascii_digit() {
            index += 1;
            continue;
        }
        let start = index;
        while index < characters.len()
            && (characters[index].is_ascii_digit() || matches!(characters[index], '.' | ','))
        {
            index += 1;
        }
        if index < characters.len() && characters[index] == '%' {
            index += 1;
        }
        let token: String = characters[start..index].iter().collect();
        let token = token.trim_end_matches([',', '.']);
        if !token.is_empty() {
            output.push(token.to_string());
        }
    }
    output
}

fn check_design(
    story: &StorylineInput,
    report: &mut StorylineReport,
    calculations: &[CalculationResult],
    design: &Value,
) {
    let slides = match design_slides(design) {
        Ok(slides) => slides,
        Err(error) => {
            report.errors.push(error);
            return;
        }
    };
    let calc_by_id: HashMap<&str, &CalculationResult> = calculations
        .iter()
        .map(|calc| (calc.id.as_str(), calc))
        .collect();
    let mut traced = Vec::new();
    for claim in story
        .claims
        .iter()
        .filter(|claim| claim.placement != "decision")
    {
        let lead = normalize(&claim.lead);
        let Some((_, texts)) = slides
            .iter()
            .find(|(_, texts)| texts.iter().any(|value| value.contains(&lead)))
        else {
            report.errors.push(format!(
                "design: lead of {} is missing or changed",
                claim.id
            ));
            continue;
        };
        traced.push(claim.id.clone());
        let all = texts.join(" ");
        if claim.kind == "hypothesis" && !all.contains("推測") {
            report.errors.push(format!(
                "design: slide with {} lacks the 推測 marker",
                claim.id
            ));
        }
        if claim.kind == "unconfirmed" && !all.contains("未確認") {
            report.errors.push(format!(
                "design: slide with {} lacks the 未確認 marker",
                claim.id
            ));
        }
        if let Some(calc_id) = &claim.calc {
            if let Some(calc) = calc_by_id.get(calc_id.as_str()) {
                if !calc.accepted_text.iter().any(|value| all.contains(value)) {
                    report.errors.push(format!(
                        "design: slide with {} lacks calculated value {}",
                        claim.id, calc.accepted_text[0]
                    ));
                }
            }
        }
    }
    let decisions = report.decision_items.clone();
    let decision_slide = slides.iter().find(|(title, texts)| {
        title.contains(DECISION_TITLE) || texts.iter().any(|text| text.contains(DECISION_TITLE))
    });
    if !decisions.is_empty() && decision_slide.is_none() {
        report
            .errors
            .push("design: add the 判断事項・採用見送り候補 slide".to_string());
    }
    if let Some((_, texts)) = decision_slide {
        for item in decisions {
            if !texts
                .iter()
                .any(|value| value.contains(&normalize(&item.lead)))
            {
                report
                    .errors
                    .push(format!("design: decision slide lacks {}", item.id));
            }
        }
    }
    let review_slide = slides.iter().find(|(title, texts)| {
        title.contains(REVIEW_TITLE) || texts.iter().any(|text| text.contains(REVIEW_TITLE))
    });
    if !report.review_items.is_empty() && review_slide.is_none() {
        report
            .errors
            .push(format!("design: add the {REVIEW_TITLE} slide"));
    }
    if let Some((_, texts)) = review_slide {
        for item in &report.review_items {
            if !texts
                .iter()
                .any(|value| value.contains(&normalize(&item.lead)))
            {
                report
                    .errors
                    .push(format!("design: review slide lacks {}", item.id));
            }
        }
    }
    let story_text = serde_json::to_string(story).unwrap_or_default();
    let mut untraced = HashSet::new();
    for (_, texts) in &slides {
        for text in texts {
            for token in number_tokens(text) {
                if !story_text.contains(&token)
                    && !calculations
                        .iter()
                        .any(|calc| calc.accepted_text.contains(&token))
                {
                    untraced.insert(token);
                }
            }
        }
    }
    let mut untraced_numbers: Vec<String> = untraced.into_iter().collect();
    untraced_numbers.sort();
    for token in &untraced_numbers {
        report.warnings.push(format!(
            "design: number {token} does not appear in the storyline"
        ));
    }
    report.design_check = Some(DesignCheck {
        traced,
        untraced_numbers,
    });
}

pub fn lint_storyline_text(
    source: &str,
    design: Option<&Value>,
) -> Result<StorylineReport, String> {
    let story: StorylineInput = serde_yaml::from_str(source)
        .map_err(|error| format!("storyline YAMLを解析できない: {error}"))?;
    let mut errors = Vec::new();
    let mut warnings = Vec::new();

    if !DOC_TYPES.contains(&story.meta.doc_type.as_str()) {
        errors.push(format!(
            "meta.doc_type: unsupported type {}",
            story.meta.doc_type
        ));
    }
    if !nonempty(&story.meta.title)
        || !nonempty(&story.meta.audience)
        || !nonempty(&story.meta.purpose)
    {
        errors.push("meta: title, audience and purpose require non-empty text".to_string());
    }
    if story.claims.is_empty() {
        errors.push("claims: at least one claim is required".to_string());
    }
    if story.meta.approved == false {
        warnings.push(
            "meta.approved: the storyline is not approved; do not start the layout phase"
                .to_string(),
        );
    }

    let mut claim_ids = HashSet::new();
    for claim in &story.claims {
        if !valid_id(&claim.id) {
            errors.push(format!(
                "claims.{}: id must start with an uppercase letter and use letters, digits or '-'",
                claim.id
            ));
        }
        if !claim_ids.insert(claim.id.clone()) {
            errors.push(format!("claims.{}: duplicate id", claim.id));
        }
        check_text_claim(claim, &mut errors);
    }
    if let Some(required) = required_sections(&story.meta.doc_type) {
        for section in required {
            if story.meta.internal
                && matches!(story.meta.doc_type.as_str(), "plan" | "proposal")
                && section.is_empty()
            {
                continue;
            }
            if !story
                .claims
                .iter()
                .any(|claim| claim.section == *section && claim.placement == "main")
            {
                errors.push(format!("sections.{section}: required for {}; add a main claim, or an unconfirmed claim with decider and due", story.meta.doc_type));
            }
        }
    }
    if story.meta.internal
        && matches!(story.meta.doc_type.as_str(), "plan" | "proposal")
        && !story
            .claims
            .iter()
            .any(|claim| claim.section == "financials" && claim.placement == "main")
    {
        errors.push(format!("sections.financials: required for internal {}; add a main claim, or an unconfirmed claim with decider and due", story.meta.doc_type));
    }

    let mut calculations = Vec::new();
    let mut calculation_ids = HashSet::new();
    for calculation in &story.calculations {
        if !valid_id(&calculation.id) {
            errors.push(format!("calculations.{}: invalid id", calculation.id));
        }
        if !calculation_ids.insert(calculation.id.clone()) {
            errors.push(format!("calculations.{}: duplicate id", calculation.id));
        }
        if calculation.digits > 4 {
            errors.push(format!(
                "calculations.{}.digits: expected 0 through 4",
                calculation.id
            ));
        }
        if calculation
            .inputs
            .values()
            .any(|input| !nonempty(&input.source))
        {
            errors.push(format!(
                "calculations.{}.inputs: every value needs a source",
                calculation.id
            ));
        }
        match evaluate_storyline_formula(&calculation.formula, &calculation.inputs) {
            Ok(value) => {
                let digits = calculation.digits.min(4);
                let result = format!("{value:.digits$}").parse::<f64>().unwrap_or(value);
                calculations.push(CalculationResult {
                    id: calculation.id.clone(),
                    label: calculation.label.clone(),
                    formula: calculation.formula.clone(),
                    unit: calculation.unit.clone(),
                    result,
                    accepted_text: formatted_values(value, digits),
                });
            }
            Err(error) => errors.push(format!(
                "calculations.{}: {error}: {}",
                calculation.id, calculation.formula
            )),
        }
    }
    let calculation_by_id: HashMap<&str, &CalculationResult> = calculations
        .iter()
        .map(|calc| (calc.id.as_str(), calc))
        .collect();

    for claim in &story.claims {
        let at = format!("claims.{}", claim.id);
        if claim.kind == "fact" && (claim.evidence.is_empty() || claim.sources.is_empty()) {
            errors.push(format!("{at}: facts need evidence and sources"));
        }
        if claim.kind == "calc" {
            let result = claim
                .calc
                .as_deref()
                .and_then(|id| calculation_by_id.get(id));
            if let Some(result) = result {
                let body = format!(
                    "{} {}",
                    claim.lead,
                    claim.logic.as_deref().unwrap_or_default()
                );
                if !result
                    .accepted_text
                    .iter()
                    .any(|value| body.contains(value))
                {
                    errors.push(format!(
                        "{at}: calculated value {} is not written in lead or logic",
                        result.accepted_text[0]
                    ));
                }
            } else {
                errors.push(format!("{at}.calc: reference a defined calculation"));
            }
        } else if claim.calc.is_some() {
            errors.push(format!(
                "{at}.calc: only calc claims reference calculations"
            ));
        }
        if claim.kind == "unconfirmed"
            && (claim
                .decider
                .as_deref()
                .is_none_or(|value| !nonempty(value))
                || claim.due.as_deref().is_none_or(|value| !nonempty(value)))
        {
            errors.push(format!("{at}: unconfirmed claims need decider and due"));
        }
        if story.meta.doc_type == "proposal"
            && claim.placement == "main"
            && !matches!(claim.section.as_str(), "agreement" | "next-steps")
            && claim.benefit.is_none()
        {
            errors.push(format!(
                "{at}.benefit: proposal slides need the customer benefit and its reason"
            ));
        }
        if let Some(benefit) = &claim.benefit {
            if !nonempty(&benefit.text)
                || !nonempty(&benefit.reason)
                || !KINDS.contains(&benefit.kind.as_str())
            {
                errors.push(format!(
                    "{at}.benefit: text, reason and supported kind are required"
                ));
            }
        }
        let body = format!(
            "{} {} {}",
            claim.lead,
            claim.logic.as_deref().unwrap_or_default(),
            claim
                .roles
                .as_ref()
                .map(|roles| roles
                    .iter()
                    .flat_map(|role| role.tasks.iter())
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(" "))
                .unwrap_or_default()
        );
        if claim.section == "team"
            && (body.contains("責任分界") || body.to_ascii_lowercase().contains("raci"))
        {
            errors.push(format!("{at}: describe concrete tasks per role instead of responsibility boundaries or RACI"));
        }
        if claim.kind != "unconfirmed" && claim.placement == "main" {
            if claim.section == "team" {
                if claim.roles.as_ref().is_none_or(|roles| roles.is_empty()) {
                    errors.push(format!(
                        "{at}.roles: list roles with concrete tasks and required skills"
                    ));
                } else if let Some(roles) = &claim.roles {
                    if roles.iter().any(|role| {
                        !nonempty(&role.role) || role.tasks.is_empty() || role.skills.is_empty()
                    }) {
                        errors.push(format!(
                            "{at}.roles: every role needs concrete tasks and required skills"
                        ));
                    }
                }
            }
            if claim.section == "schedule"
                && claim.phases.as_ref().is_none_or(|phases| phases.is_empty())
            {
                errors.push(format!(
                    "{at}.phases: list phases with dependencies, done criteria and deliverables"
                ));
            } else if let Some(phases) = &claim.phases {
                if phases.iter().any(|phase| {
                    !nonempty(&phase.name)
                        || !nonempty(&phase.done)
                        || phase.deliverables.is_empty()
                }) {
                    errors.push(format!(
                        "{at}.phases: every phase needs a name, done criteria and deliverables"
                    ));
                }
            }
            if claim.section == "risks" && claim.risks.as_ref().is_none_or(|risks| risks.is_empty())
            {
                errors.push(format!(
                    "{at}.risks: list probability, impact, trigger and response"
                ));
            } else if let Some(risks) = &claim.risks {
                if risks.iter().any(|risk| {
                    [
                        &risk.risk,
                        &risk.probability,
                        &risk.impact,
                        &risk.trigger,
                        &risk.response,
                    ]
                    .iter()
                    .any(|value| !nonempty(value))
                }) {
                    errors.push(format!("{at}.risks: every risk needs risk, probability, impact, trigger and response"));
                }
            }
            if claim.section == "alternatives" {
                let options = claim.options.as_deref().unwrap_or_default();
                if options.len() < 2
                    || !options.iter().any(|option| !option.adopted)
                    || options
                        .iter()
                        .any(|option| !nonempty(&option.option) || !nonempty(&option.reason))
                {
                    errors.push(format!("{at}.options: compare at least two options including a rejected one with its reason"));
                }
                if claim.addresses.is_empty() {
                    errors.push(format!(
                        "{at}.addresses: link the current-issues claims this comparison answers"
                    ));
                }
            }
        }
        for target in claim.addresses.iter().chain(&claim.answers) {
            if !claim_ids.contains(target) {
                errors.push(format!("{at}: unknown claim reference {target}"));
            }
        }
    }
    for issue in story
        .claims
        .iter()
        .filter(|claim| claim.section == "current-issues" && claim.placement == "main")
    {
        if story
            .claims
            .iter()
            .any(|claim| claim.section == "alternatives")
            && !story
                .claims
                .iter()
                .any(|claim| claim.addresses.contains(&issue.id))
        {
            errors.push(format!(
                "claims.{}: no alternatives claim addresses this issue",
                issue.id
            ));
        }
    }
    for claim in &story.claims {
        for question in &claim.questions {
            if !story
                .claims
                .iter()
                .any(|other| other.placement == "appendix" && other.answers.contains(&claim.id))
            {
                warnings.push(format!(
                    "claims.{}: question \"{}\" has no appendix answer",
                    claim.id, question
                ));
            }
        }
        let options = LintOptions {
            vocabulary_preset: Some("slide-business-ja".to_string()),
            original: Some(claim.lead.clone()),
            ..LintOptions::default()
        };
        let body = format!(
            "{}\n{}",
            claim.lead,
            claim.logic.as_deref().unwrap_or_default()
        );
        if let Ok(report) = analyze_text_with_options(&body, &options) {
            let mut seen = HashSet::new();
            for diagnostic in report.blocking.into_iter().chain(report.advisory) {
                let warning = format!(
                    "claims.{}: {} {}",
                    claim.id, diagnostic.rule_id, diagnostic.message
                );
                if seen.insert(warning.clone()) {
                    warnings.push(warning);
                }
            }
        }
    }

    let decision_items = story
        .claims
        .iter()
        .filter(|claim| claim.placement == "decision" || claim.kind == "unconfirmed")
        .map(|claim| DecisionItem {
            id: claim.id.clone(),
            kind: claim.kind.clone(),
            lead: claim.lead.clone(),
            decider: claim.decider.clone(),
            due: claim.due.clone(),
        })
        .collect();
    let review_items = story
        .claims
        .iter()
        .filter(|claim| claim.kind == "hypothesis")
        .map(|claim| ReviewItem {
            id: claim.id.clone(),
            lead: claim.lead.clone(),
        })
        .collect();
    let mut report = StorylineReport {
        status: "passed".to_string(), errors, warnings, calculations,
        story: story.claims.iter().filter(|claim| claim.placement == "main").map(|claim| StoryItem { id: claim.id.clone(), section: claim.section.clone(), kind: claim.kind.clone(), lead: claim.lead.clone() }).collect(),
        appendix: story.claims.iter().filter(|claim| claim.placement == "appendix").map(|claim| AppendixItem { id: claim.id.clone(), lead: claim.lead.clone() }).collect(),
        decision_items, review_items, design_check: None,
        limitations: vec![
            "述語の判定は末尾のひらがなだけで行い、文の意味や主語は確認しない。".to_string(),
            "配置との照合は結論文の完全一致、目印、計算値、数値の字面だけを確認する。図の妥当性と表示は画像で確認する。".to_string(),
            "PPTX照合はスライドと発表者ノートの表示文字だけを読み、画像内文字、SmartArt変換前文字、暗号化内容は確認しない。".to_string(),
        ],
    };
    if let Some(design) = design {
        let calculation_snapshot = report.calculations.clone();
        check_design(&story, &mut report, &calculation_snapshot, design);
    }
    report.status = if report.errors.is_empty() {
        "passed"
    } else {
        "failed"
    }
    .to_string();
    Ok(report)
}
