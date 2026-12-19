//! Loopback redirect for Google OAuth (RFC 8252): the browser returns to http://127.0.0.1:<port>
//! and we read the authorization code. Tokens are then exchanged and stored on-device by the app.
use std::{
    io::{BufRead, BufReader, Write},
    net::TcpListener,
    sync::Mutex,
    time::{Duration, Instant},
};

static LISTENER: Mutex<Option<TcpListener>> = Mutex::new(None);

const PAGE: &str = "<!doctype html><meta charset=utf-8><title>Heuleum</title><body style=\"font:16px system-ui;display:grid;place-items:center;height:100vh;margin:0;background:#0b0b0f;color:#f6f6f8\"><p>You’re signed in. You can close this tab and return to Heuleum.</p>";

#[tauri::command]
pub fn oauth_loopback_start() -> Result<u16, String> {
    let l = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = l.local_addr().map_err(|e| e.to_string())?.port();
    l.set_nonblocking(true).map_err(|e| e.to_string())?;
    *LISTENER.lock().map_err(|e| e.to_string())? = Some(l);
    Ok(port)
}

/// Pure helper: pulls `code` (or `error`) out of the request line. Unit-tested.
pub fn parse_request_line(line: &str) -> Result<String, String> {
    let target = line.split_whitespace().nth(1).ok_or("bad request")?;
    let url = url::Url::parse(&format!("http://127.0.0.1{target}")).map_err(|e| e.to_string())?;
    let mut code = None;
    for (k, v) in url.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "error" => return Err(v.into_owned()),
            _ => {}
        }
    }
    code.ok_or_else(|| "no code".into())
}

#[tauri::command]
pub async fn oauth_loopback_wait() -> Result<String, String> {
    let listener = LISTENER.lock().map_err(|e| e.to_string())?.take().ok_or("not started")?;
    tokio::task::spawn_blocking(move || {
        let deadline = Instant::now() + Duration::from_secs(300);
        loop {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_nonblocking(false);
                    let mut line = String::new();
                    BufReader::new(&stream).read_line(&mut line).map_err(|e| e.to_string())?;
                    // Ignore favicon and other stray requests.
                    if !line.contains("code=") && !line.contains("error=") {
                        let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
                        continue;
                    }
                    let res = parse_request_line(&line);
                    let body = PAGE.as_bytes();
                    let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                    let _ = stream.write_all(body);
                    return res;
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    if Instant::now() > deadline {
                        return Err("timed out".into());
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
                Err(e) => return Err(e.to_string()),
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::parse_request_line;

    #[test]
    fn reads_code_and_errors() {
        assert_eq!(parse_request_line("GET /?code=abc%2F1&scope=x HTTP/1.1").unwrap(), "abc/1");
        assert_eq!(parse_request_line("GET /?error=access_denied HTTP/1.1").unwrap_err(), "access_denied");
        assert!(parse_request_line("GET /favicon.ico HTTP/1.1").is_err());
    }
}
