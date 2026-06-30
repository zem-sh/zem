pub fn detect_osc7_cwd(data: &[u8]) -> Option<String> {
    let seq = b"\x1b]7;file://";
    let mut i = 0;
    while i + seq.len() <= data.len() {
        if &data[i..i + seq.len()] == seq {
            let start = i + seq.len();
            let path_start = data[start..]
                .iter()
                .position(|&b| b == b'/')
                .map(|p| start + p)
                .unwrap_or(start);
            let mut end = path_start;
            while end < data.len() {
                match data[end] {
                    0x07 => {
                        return std::str::from_utf8(&data[path_start..end])
                            .ok()
                            .map(|s| s.to_string());
                    }
                    0x1b if end + 1 < data.len() && data[end + 1] == b'\\' => {
                        return std::str::from_utf8(&data[path_start..end])
                            .ok()
                            .map(|s| s.to_string());
                    }
                    _ => end += 1,
                }
            }
        }
        i += 1;
    }
    None
}

pub enum Osc1337Event {
    CmdText(String),
    CmdStart,
    CmdEnd(i32),
}

pub fn detect_osc1337(data: &[u8]) -> Vec<Osc1337Event> {
    let mut events = Vec::new();
    let prefix = b"\x1b]1337;";
    let mut i = 0;
    while i + prefix.len() <= data.len() {
        if &data[i..i + prefix.len()] == prefix {
            let start = i + prefix.len();
            let mut end = start;
            while end < data.len() {
                match data[end] {
                    0x07 => break,
                    0x1b if end + 1 < data.len() && data[end + 1] == b'\\' => break,
                    _ => end += 1,
                }
            }
            if let Ok(payload) = std::str::from_utf8(&data[start..end]) {
                if let Some(cmd) = payload.strip_prefix("CmdText;") {
                    events.push(Osc1337Event::CmdText(cmd.to_string()));
                } else if payload == "CmdStart" {
                    events.push(Osc1337Event::CmdStart);
                } else if let Some(rest) = payload.strip_prefix("CmdEnd;exit=") {
                    if let Ok(code) = rest.parse::<i32>() {
                        events.push(Osc1337Event::CmdEnd(code));
                    }
                }
            }
            i = end + 1;
        } else {
            i += 1;
        }
    }
    events
}
