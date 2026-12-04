use std::collections::{HashMap, HashSet};
use serde::Serialize;

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProcessRecord { pub pid: u32, pub parent_pid: u32, pub executable: String }
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Scope { CurrentWindow, All }
impl Scope { pub fn as_str(self) -> &'static str { match self { Self::CurrentWindow => "currentWindow", Self::All => "all" } } }

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessMemory { pub pid: u32, pub executable: String, pub working_set_bytes: u64 }

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryResult {
    pub schema_version: u8, pub operation: String, pub scope: String, pub process_count: usize,
    pub successful_count: usize, pub denied_count: usize, pub before_working_set_bytes: u64,
    pub after_working_set_bytes: u64, pub reclaimed_bytes: u64, pub processes: Vec<ProcessMemory>,
}

pub fn top_processes(mut processes: Vec<ProcessMemory>, limit: usize) -> Vec<ProcessMemory> {
    processes.sort_unstable_by(|left, right| right.working_set_bytes.cmp(&left.working_set_bytes).then(left.pid.cmp(&right.pid)));
    processes.truncate(limit);
    processes
}

pub fn select_processes(processes: &[ProcessRecord], current_pid: u32, scope: Scope) -> Vec<u32> {
    if scope == Scope::All {
        let roots: Vec<u32> = processes.iter().filter(|p| is_vscode(&p.executable)).map(|p| p.pid).collect();
        return descendants(processes, &roots);
    }
    let by_pid: HashMap<u32, &ProcessRecord> = processes.iter().map(|p| (p.pid, p)).collect();
    let mut cursor = by_pid.get(&current_pid).copied();
    let mut code_ancestor = None;
    let mut visited = HashSet::new();
    while let Some(process) = cursor {
        if !visited.insert(process.pid) { break; }
        if is_vscode(&process.executable) { code_ancestor = Some(process.pid); }
        cursor = by_pid.get(&process.parent_pid).copied();
    }
    code_ancestor.map(|root| descendants(processes, &[root])).unwrap_or_default()
}

fn descendants(processes: &[ProcessRecord], roots: &[u32]) -> Vec<u32> {
    let mut selected: HashSet<u32> = roots.iter().copied().collect();
    loop {
        let previous = selected.len();
        for process in processes { if selected.contains(&process.parent_pid) { selected.insert(process.pid); } }
        if selected.len() == previous { break; }
    }
    let mut result: Vec<u32> = selected.into_iter().collect();
    result.sort_unstable();
    result
}

fn is_vscode(executable: &str) -> bool { matches!(executable.to_ascii_lowercase().as_str(), "code.exe" | "code - insiders.exe") }

#[cfg(test)]
mod tests {
    use super::*;
    fn processes() -> Vec<ProcessRecord> { vec![
        ProcessRecord { pid: 1, parent_pid: 0, executable: "System".into() },
        ProcessRecord { pid: 100, parent_pid: 1, executable: "Code.exe".into() },
        ProcessRecord { pid: 110, parent_pid: 100, executable: "Code.exe".into() },
        ProcessRecord { pid: 120, parent_pid: 110, executable: "mem-presser.exe".into() },
        ProcessRecord { pid: 130, parent_pid: 100, executable: "node.exe".into() },
        ProcessRecord { pid: 200, parent_pid: 1, executable: "Code.exe".into() },
        ProcessRecord { pid: 210, parent_pid: 200, executable: "Code.exe".into() },
    ] }
    #[test] fn current_window_selects_only_current_tree() { assert_eq!(select_processes(&processes(), 120, Scope::CurrentWindow), vec![100, 110, 120, 130]); }
    #[test] fn all_scope_selects_every_code_tree() { assert_eq!(select_processes(&processes(), 120, Scope::All), vec![100, 110, 120, 130, 200, 210]); }
    #[test] fn no_code_ancestor_returns_empty() { assert!(select_processes(&processes(), 1, Scope::CurrentWindow).is_empty()); }
    #[test] fn insiders_is_recognized() {
        let p = vec![ProcessRecord { pid: 10, parent_pid: 1, executable: "Code - Insiders.exe".into() }, ProcessRecord { pid: 11, parent_pid: 10, executable: "mem-presser.exe".into() }];
        assert_eq!(select_processes(&p, 11, Scope::CurrentWindow), vec![10, 11]);
    }
    #[test] fn top_processes_orders_by_working_set_then_pid() {
        let ranked = top_processes(vec![
            ProcessMemory { pid: 3, executable: "third.exe".into(), working_set_bytes: 20 },
            ProcessMemory { pid: 2, executable: "second.exe".into(), working_set_bytes: 30 },
            ProcessMemory { pid: 1, executable: "first.exe".into(), working_set_bytes: 30 },
        ], 2);
        assert_eq!(ranked.iter().map(|p| p.pid).collect::<Vec<_>>(), vec![1, 2]);
    }
}
