use ja_biz_lint_core::{analyze_text_with_options, LintOptions, LintProfile};
use std::env;
use std::fs;
use std::io::{self, Read};

struct Invocation {
    path: Option<String>,
    options: LintOptions,
}

fn main() {
    if let Err(error) = run() {
        eprintln!("ja-biz-lint: {error}");
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let invocation = parse_args(env::args().skip(1))?;
    let input = if let Some(path) = invocation.path {
        fs::read_to_string(path).map_err(|error| error.to_string())?
    } else {
        let mut value = String::new();
        io::stdin().read_to_string(&mut value).map_err(|error| error.to_string())?;
        value
    };
    let report = analyze_text_with_options(&input, &invocation.options)?;
    println!("{}", serde_json::to_string_pretty(&report).map_err(|error| error.to_string())?);
    Ok(())
}

fn parse_args(args: impl IntoIterator<Item = String>) -> Result<Invocation, String> {
    let mut iterator = args.into_iter();
    let mut invocation = Invocation {
        path: None,
        options: LintOptions::default(),
    };

    while let Some(argument) = iterator.next() {
        match argument.as_str() {
            "--profile" => {
                invocation.options.profile = match iterator.next().as_deref() {
                    Some("business") => LintProfile::Business,
                    Some("technical") => LintProfile::Technical,
                    Some("casual") => LintProfile::Casual,
                    Some(value) => return Err(format!("unknown profile: {value}")),
                    None => return Err("--profile requires a value".to_string()),
                };
            }
            "--disabled-rules" => {
                let value = iterator.next().ok_or_else(|| "--disabled-rules requires a value".to_string())?;
                invocation.options.disabled_rules.extend(split_list(&value));
            }
            "--custom-dictionary" => {
                let value = iterator.next().ok_or_else(|| "--custom-dictionary requires a value".to_string())?;
                invocation.options.custom_dictionary.extend(split_list(&value));
            }
            value if value.starts_with("--") => return Err(format!("unknown option: {value}")),
            value if invocation.path.is_none() => invocation.path = Some(value.to_string()),
            value => return Err(format!("unexpected argument: {value}")),
        }
    }

    Ok(invocation)
}

fn split_list(value: &str) -> impl Iterator<Item = String> + '_ {
    value
        .split(',')
        .map(str::trim)
        .filter(|item| !item.is_empty())
        .map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_runtime_options() {
        let invocation = parse_args([
            "--profile".to_string(),
            "technical".to_string(),
            "--disabled-rules".to_string(),
            "BIZ-08,BIZ-09".to_string(),
            "--custom-dictionary".to_string(),
            "コンセンサス,API".to_string(),
        ]).unwrap();
        assert_eq!(invocation.options.profile, LintProfile::Technical);
        assert!(invocation.options.disabled_rules.contains("BIZ-08"));
        assert!(invocation.options.custom_dictionary.contains("API"));
    }
}
