use std::process::Command;

use anyhow::{Context, Result};
use maal_common::addon_types::{AddonCommandInput, AddonCommandOutput};
use maal_common::workspace_addon_types::{
    WorkspaceAddonCommandInput, WorkspaceAddonCommandOutput,
};
use wasmer::{imports, Function, FunctionEnv, FunctionEnvMut, Instance, Memory, Module, Store, Value};

struct HostState {
    memory: Option<Memory>,
    alloc_fn: Option<Function>,
    allowed_commands: Vec<String>,
}

fn host_exec_command(mut env: FunctionEnvMut<'_, HostState>, cmd_ptr: i32, cmd_len: i32) -> i32 {
    let (state, mut store) = env.data_and_store_mut();
    let memory = match state.memory.as_ref() {
        Some(m) => m.clone(),
        None => return -1,
    };
    let alloc_fn = match state.alloc_fn.as_ref() {
        Some(f) => f.clone(),
        None => return -1,
    };

    // Read command from WASM memory
    let view = memory.view(&store);
    let mut cmd_bytes = vec![0u8; cmd_len as usize];
    if view.read(cmd_ptr as u64, &mut cmd_bytes).is_err() {
        return -1;
    }

    let cmd = match std::str::from_utf8(&cmd_bytes) {
        Ok(s) => s.to_string(),
        Err(_) => return -1,
    };

    // Validate command against allowed list
    let allowed = state.allowed_commands.iter().any(|allowed| {
        cmd == *allowed || cmd.starts_with(&format!("{} ", allowed))
    });
    if !allowed {
        eprintln!("[host_exec] command not allowed: {}", cmd);
        return -1;
    }

    // Execute the command
    let output = match Command::new("sh").arg("-c").arg(&cmd).output() {
        Ok(o) => o,
        Err(_) => return -1,
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let result = if !stderr.is_empty() && !stdout.is_empty() {
        format!("{}\n{}", stdout.trim_end(), stderr.trim_end())
    } else if !stdout.is_empty() {
        stdout.trim_end().to_string()
    } else {
        stderr.trim_end().to_string()
    };

    // Allocate memory in WASM and write result
    let result_bytes = result.as_bytes();
    let alloc_result = alloc_fn.call(&mut store, &[Value::I32(result_bytes.len() as i32)]);
    let result_ptr = match alloc_result {
        Ok(values) => match values.first() {
            Some(Value::I32(p)) => *p as u32,
            _ => {
                eprintln!("[host_exec] alloc returned bad value");
                return -1;
            }
        },
        Err(e) => {
            eprintln!("[host_exec] alloc failed: {}", e);
            return -1;
        }
    };

    // Write result to WASM memory
    let view = memory.view(&store);
    if view.write(result_ptr as u64, result_bytes).is_err() {
        eprintln!("[host_exec] failed to write result");
        return -1;
    }

    result_ptr as i32
}

pub struct WasmAddon {
    store: Store,
    module: Module,
    allowed_commands: Vec<String>,
}

impl WasmAddon {
    pub fn new(wasm_bytes: &[u8], allowed_commands: Vec<String>) -> Result<Self> {
        let mut store = Store::default();
        let module = Module::new(&store, wasm_bytes)
            .context("failed to compile WASM module")?;

        Ok(Self { store, module, allowed_commands })
    }

    /// Execute with raw JSON input, returns raw JSON output.
    pub fn execute_raw(&mut self, input_json: &str) -> Result<String> {
        let env = FunctionEnv::new(&mut self.store, HostState {
            memory: None,
            alloc_fn: None,
            allowed_commands: self.allowed_commands.clone(),
        });

        let host_exec = Function::new_typed_with_env(
            &mut self.store,
            &env,
            host_exec_command,
        );

        let instance = Instance::new(&mut self.store, &self.module, &imports! {
            "host" => {
                "exec_command" => host_exec,
            }
        })
        .context("failed to instantiate WASM module")?;

        // Get memory and alloc, store in env for host functions
        let memory = instance
            .exports
            .get_memory("memory")
            .context("WASM module must export 'memory'")?
            .clone();
        let alloc_fn = instance
            .exports
            .get_function("alloc")
            .context("WASM module must export 'alloc' function")?
            .clone();

        // Update the env with memory and alloc
        {
            let mut host_state = env.as_mut(&mut self.store);
            host_state.memory = Some(memory.clone());
            host_state.alloc_fn = Some(alloc_fn.clone());
        }

        let input_bytes = input_json.as_bytes();

        // Allocate input buffer
        let ptr = alloc_fn
            .call(&mut self.store, &[Value::I32(input_bytes.len() as i32)])
            .context("alloc call failed")?;

        let input_ptr = match ptr.first() {
            Some(Value::I32(p)) => *p as u32,
            _ => anyhow::bail!("alloc returned unexpected value"),
        };

        // Write input to WASM memory
        let view = memory.view(&self.store);
        view.write(input_ptr as u64, input_bytes)
            .context("failed to write to WASM memory")?;

        // Call execute
        let execute_fn = instance
            .exports
            .get_function("execute")
            .context("WASM module must export 'execute' function")?;

        let result = execute_fn
            .call(
                &mut self.store,
                &[
                    Value::I32(input_ptr as i32),
                    Value::I32(input_bytes.len() as i32),
                ],
            )
            .context("execute call failed")?;

        let output_ptr = match result.first() {
            Some(Value::I32(p)) => *p as u32,
            _ => anyhow::bail!("execute returned unexpected value"),
        };

        // Read output from WASM memory (null-terminated string)
        let view = memory.view(&self.store);
        let mut output_bytes = Vec::new();
        let mut offset = output_ptr;
        loop {
            let mut byte = [0u8; 1];
            view.read(offset as u64, &mut byte)
                .context("failed to read output from WASM memory")?;
            if byte[0] == 0 {
                break;
            }
            output_bytes.push(byte[0]);
            offset += 1;
            if output_bytes.len() > 1024 * 1024 {
                anyhow::bail!("output too large (exceeded 1MB)");
            }
        }

        let output_str = String::from_utf8(output_bytes).context("WASM output is not valid UTF-8")?;
        eprintln!("[execute_raw] output: {}", output_str);
        Ok(output_str)
    }

    /// Execute a pane addon command.
    pub fn execute(&mut self, input: &AddonCommandInput) -> Result<AddonCommandOutput> {
        let input_json = serde_json::to_string(input)
            .context("failed to serialize addon command input")?;
        let output_json = self.execute_raw(&input_json)?;
        serde_json::from_str(&output_json).context("failed to parse WASM output JSON")
    }

    /// Execute a workspace addon command.
    pub fn execute_workspace(
        &mut self,
        input: &WorkspaceAddonCommandInput,
    ) -> Result<WorkspaceAddonCommandOutput> {
        let input_json = serde_json::to_string(input)
            .context("failed to serialize workspace addon command input")?;
        let output_json = self.execute_raw(&input_json)?;
        serde_json::from_str(&output_json).context("failed to parse WASM output JSON")
    }
}
