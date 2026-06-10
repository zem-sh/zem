use anyhow::{Context, Result};
use maal_common::addon_types::{AddonCommandInput, AddonCommandOutput};
use maal_common::workspace_addon_types::{
    WorkspaceAddonCommandInput, WorkspaceAddonCommandOutput,
};
use wasmer::{imports, Instance, Module, Store, Value};

pub struct WasmAddon {
    store: Store,
    module: Module,
}

impl WasmAddon {
    pub fn new(wasm_bytes: &[u8]) -> Result<Self> {
        let mut store = Store::default();
        let module = Module::new(&store, wasm_bytes)
            .context("failed to compile WASM module")?;

        // Validate by instantiating once
        let instance = Instance::new(&mut store, &module, &imports! {})
            .context("failed to instantiate WASM module")?;

        // Check required exports
        {
            let _execute_fn = instance
                .exports
                .get_function("execute")
                .context("WASM module must export 'execute' function")?;
            let _alloc_fn = instance
                .exports
                .get_function("alloc")
                .context("WASM module must export 'alloc' function")?;
            let _memory = instance
                .exports
                .get_memory("memory")
                .context("WASM module must export 'memory'")?;
        }

        Ok(Self { store, module })
    }

    /// Execute with raw JSON input, returns raw JSON output.
    pub fn execute_raw(&mut self, input_json: &str) -> Result<String> {
        let instance = Instance::new(&mut self.store, &self.module, &imports! {})
            .context("failed to instantiate WASM module")?;

        let input_bytes = input_json.as_bytes();

        // Allocate memory in WASM for input
        let alloc_fn = instance
            .exports
            .get_function("alloc")
            .context("WASM module must export 'alloc' function")?;

        let memory = instance
            .exports
            .get_memory("memory")
            .context("WASM module must export 'memory'")?;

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

        String::from_utf8(output_bytes).context("WASM output is not valid UTF-8")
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
