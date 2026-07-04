use colored::Colorize;

pub struct TableColumn {
    pub header: String,
    pub width: usize,
}

pub struct DockerTable {
    columns: Vec<TableColumn>,
    rows: Vec<Vec<String>>,
}

impl DockerTable {
    pub fn new(columns: Vec<&str>) -> Self {
        Self {
            columns: columns
                .iter()
                .map(|h| TableColumn {
                    header: h.to_uppercase(),
                    width: h.len(),
                })
                .collect(),
            rows: Vec::new(),
        }
    }

    pub fn add_row(&mut self, values: Vec<String>) {
        for (i, val) in values.iter().enumerate() {
            if i < self.columns.len() {
                // Account for ANSI color codes in length calculation
                let visible_len = val.chars().count();
                if visible_len > self.columns[i].width {
                    self.columns[i].width = visible_len;
                }
            }
        }
        self.rows.push(values);
    }

    pub fn print(&self) {
        // Print header
        let header_line: Vec<String> = self
            .columns
            .iter()
            .map(|c| format!("{:<width$}", c.header.bold(), width = c.width + 2))
            .collect();
        println!("{}", header_line.join(""));

        // Print rows
        for row in &self.rows {
            let line: Vec<String> = row
                .iter()
                .enumerate()
                .map(|(i, val)| {
                    let width = if i < self.columns.len() {
                        self.columns[i].width
                    } else {
                        0
                    };
                    format!("{:<width$}", val, width = width + 2)
                })
                .collect();
            println!("{}", line.join(""));
        }
    }
}
