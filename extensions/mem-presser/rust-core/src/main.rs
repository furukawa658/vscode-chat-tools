use std::collections::HashMap;
use std::env;
use std::ffi::OsString;
use std::fs::OpenOptions;
use std::mem::{size_of, zeroed};
use std::os::windows::ffi::OsStringExt;
use std::process::ExitCode;
use fs2::FileExt;
use mem_presser::{MemoryResult, ProcessMemory, ProcessRecord, Scope, select_processes, top_processes};
use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS};
use windows_sys::Win32::System::ProcessStatus::{EmptyWorkingSet, K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows_sys::Win32::System::Threading::{GetCurrentProcessId, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_QUOTA};

fn parse_scope(arguments: &[String]) -> Result<Scope, String> {
    match arguments.iter().position(|v| v == "--scope") {
        Some(index) => match arguments.get(index + 1).map(String::as_str) {
            Some("all") => Ok(Scope::All), Some("currentWindow") | None => Ok(Scope::CurrentWindow),
            Some(value) => Err(format!("Unsupported scope: {value}")),
        },
        None => Ok(Scope::CurrentWindow),
    }
}

fn process_snapshot() -> Vec<ProcessRecord> {
    let mut result = Vec::new();
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE { return result; }
        let mut entry: PROCESSENTRY32W = zeroed(); entry.dwSize = size_of::<PROCESSENTRY32W>() as u32;
        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                let length = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(entry.szExeFile.len());
                result.push(ProcessRecord { pid: entry.th32ProcessID, parent_pid: entry.th32ParentProcessID, executable: OsString::from_wide(&entry.szExeFile[..length]).to_string_lossy().into_owned() });
                if Process32NextW(snapshot, &mut entry) == 0 { break; }
            }
        }
        CloseHandle(snapshot);
    }
    result
}

fn working_set_bytes(handle: windows_sys::Win32::Foundation::HANDLE) -> Option<u64> { unsafe {
    let mut counters: PROCESS_MEMORY_COUNTERS = zeroed(); counters.cb = size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
    (K32GetProcessMemoryInfo(handle, &mut counters, counters.cb) != 0).then_some(counters.WorkingSetSize as u64)
} }

fn selected_processes(scope: Scope) -> Vec<ProcessRecord> {
    let snapshot = process_snapshot();
    let current = unsafe { GetCurrentProcessId() };
    let selected: std::collections::HashSet<u32> = select_processes(&snapshot, current, scope).into_iter().filter(|pid| *pid != current).collect();
    snapshot.into_iter().filter(|process| selected.contains(&process.pid)).collect()
}

fn open_handles(pids: &[u32], access: u32) -> Vec<(u32, windows_sys::Win32::Foundation::HANDLE)> {
    pids.iter().filter_map(|pid| {
        let handle = unsafe { OpenProcess(access, 0, *pid) };
        (!handle.is_null()).then_some((*pid, handle))
    }).collect()
}

fn close_handles(handles: &[(u32, windows_sys::Win32::Foundation::HANDLE)]) {
    for (_, handle) in handles { unsafe { CloseHandle(*handle); } }
}

fn run(operation: &str, scope: Scope) -> Result<MemoryResult, String> {
    if operation == "trim" {
        let lock_file = OpenOptions::new().read(true).write(true).create(true).open(env::temp_dir().join("mem-presser.lock")).map_err(|e| format!("Could not open Mempressor lock: {e}"))?;
        lock_file.try_lock_exclusive().map_err(|e| format!("Another Mempressor operation is running: {e}"))?;
        return run_with_handles(operation, scope);
    }
    run_with_handles(operation, scope)
}

fn run_with_handles(operation: &str, scope: Scope) -> Result<MemoryResult, String> {
    let selected = selected_processes(scope);
    let pids: Vec<u32> = selected.iter().map(|process| process.pid).collect();
    let executables: HashMap<u32, String> = selected.into_iter().map(|process| (process.pid, process.executable)).collect();
    let access = if operation == "trim" { PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA } else { PROCESS_QUERY_LIMITED_INFORMATION };
    let handles = open_handles(&pids, access);
    let before_values: Vec<(u32, u64)> = handles.iter().filter_map(|(pid, handle)| working_set_bytes(*handle).map(|bytes| (*pid, bytes))).collect();
    let before = before_values.iter().map(|(_, bytes)| bytes).sum();
    if operation == "status" {
        let processes = top_processes(before_values.iter().filter_map(|(pid, bytes)| executables.get(pid).map(|executable| ProcessMemory { pid: *pid, executable: executable.clone(), working_set_bytes: *bytes })).collect(), 5);
        close_handles(&handles);
        return Ok(MemoryResult { schema_version: 2, operation: operation.into(), scope: scope.as_str().into(), process_count: pids.len(), successful_count: before_values.len(), denied_count: pids.len().saturating_sub(before_values.len()), before_working_set_bytes: before, after_working_set_bytes: before, reclaimed_bytes: 0, processes });
    }

    let mut before_by_handle = Vec::new();
    let mut successful = 0;
    for (pid, handle) in &handles {
        if let Some(before_bytes) = working_set_bytes(*handle) {
            if unsafe { EmptyWorkingSet(*handle) } != 0 {
                successful += 1;
                before_by_handle.push((*pid, *handle, before_bytes));
            }
        }
    }
    std::thread::sleep(std::time::Duration::from_millis(100));
    let mut after = 0u64;
    let mut comparable_before = 0u64;
    let mut measured = Vec::new();
    for (pid, handle, before_bytes) in &before_by_handle {
        if let Some(after_bytes) = working_set_bytes(*handle) {
            after = after.saturating_add(after_bytes);
            comparable_before = comparable_before.saturating_add(*before_bytes);
            if let Some(executable) = executables.get(pid) {
                measured.push(ProcessMemory { pid: *pid, executable: executable.clone(), working_set_bytes: after_bytes });
            }
        }
    }
    close_handles(&handles);
    Ok(MemoryResult { schema_version: 2, operation: operation.into(), scope: scope.as_str().into(), process_count: pids.len(), successful_count: successful, denied_count: pids.len().saturating_sub(successful), before_working_set_bytes: comparable_before, after_working_set_bytes: after, reclaimed_bytes: comparable_before.saturating_sub(after), processes: top_processes(measured, 5) })
}

fn main() -> ExitCode {
    let arguments: Vec<String> = env::args().skip(1).collect(); let operation = arguments.first().map(String::as_str).unwrap_or("status");
    if !matches!(operation, "status" | "trim") { eprintln!("Usage: mem-presser.exe [status|trim] [--scope currentWindow|all]"); return ExitCode::from(2); }
    let scope = match parse_scope(&arguments) { Ok(v) => v, Err(e) => { eprintln!("{e}"); return ExitCode::from(2); } };
    match run(operation, scope) { Ok(result) => if serde_json::to_writer(std::io::stdout(), &result).is_ok() { println!(); ExitCode::SUCCESS } else { ExitCode::FAILURE }, Err(e) => { eprintln!("{e}"); ExitCode::FAILURE } }
}

