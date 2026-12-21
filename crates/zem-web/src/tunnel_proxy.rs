//! A loopback HTTP proxy that carries a pane's traffic to the machine that can
//! reach it.
//!
//! A client that shows a page in a real webview — one that loads the site's own
//! URL, so it has the site's origin, TLS and cookies — still cannot reach the
//! network that page lives on: that is the addon's, on the server. So the
//! webview is pointed at a proxy here, and every `CONNECT` this proxy opens a
//! tunnel the addon dials ([`crate::origin`]).
//!
//! Because it is a `CONNECT` tunnel, the TLS handshake is the webview's own, end
//! to end with the site: nothing here sees inside it, and no certificate has to
//! be trusted for the page to be the page.
//!
//! Only `CONNECT` is answered. A client that opens https pages has its plain
//! http sub-resources refused as mixed content by the webview itself, so there
//! is nothing for an absolute-form request to do here but be refused honestly.
//!
//! A proxy is kept only while its client is open. It is on loopback with no
//! authentication — a webview cannot authenticate to a proxy — so anything on
//! this machine can use one while it is up, and what it reaches is what the
//! pane's proxy already reaches, from the server's side.

use std::collections::HashMap;
use std::net::Ipv4Addr;
use std::sync::{Arc, LazyLock, Mutex};

use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::AbortHandle;

use crate::origin::{self, Origins, TunnelEvent};

/// How much of a connection's traffic moves at a time.
const CHUNK_LEN: usize = 64 * 1024;

/// One proxy per key, so each client's tunnels ride one pane's stream.
static PROXIES: LazyLock<Mutex<HashMap<u64, Proxy>>> = LazyLock::new(Default::default);

struct Proxy {
    port: u16,
    task: AbortHandle,
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Start the proxy for `key`, or answer with the one it already has.
///
/// `pane_id` is the pane whose addon dials: its stream carries every tunnel
/// this proxy opens.
pub async fn ensure(origins: &Arc<Origins>, key: u64, pane_id: i32) -> Result<u16, String> {
    if let Some(port) = lock(&PROXIES).get(&key).map(|proxy| proxy.port) {
        return Ok(port);
    }

    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(|error| format!("cannot open a proxy: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("cannot read the proxy's port: {error}"))?
        .port();

    let origins = Arc::clone(origins);
    let task = tokio::spawn(async move {
        loop {
            let Ok((socket, _)) = listener.accept().await else {
                break;
            };
            let origins = Arc::clone(&origins);
            tokio::spawn(async move {
                // A connection that fails is that connection's alone: the proxy
                // stays up for the next one.
                let _ = serve(socket, &origins, pane_id).await;
            });
        }
    });

    lock(&PROXIES).insert(
        key,
        Proxy {
            port,
            task: task.abort_handle(),
        },
    );
    Ok(port)
}

/// Stop a proxy, so nothing on this machine can use it once its client is gone.
pub fn stop(key: u64) {
    if let Some(proxy) = lock(&PROXIES).remove(&key) {
        proxy.task.abort();
    }
}

/// One connection: read what the client asks for, open the tunnel, and carry
/// bytes until either end is done.
async fn serve(socket: TcpStream, origins: &Arc<Origins>, pane_id: i32) -> Result<(), String> {
    let (read_half, mut write_half) = socket.into_split();
    let mut reader = BufReader::new(read_half);

    let mut line = String::new();
    reader
        .read_line(&mut line)
        .await
        .map_err(|error| format!("cannot read the request line: {error}"))?;
    // The headers are of no use here — a CONNECT's target is the request line —
    // but they have to be read before the tunnel starts, or they would be
    // carried into it as if the client had sent them to the site.
    loop {
        let mut header = String::new();
        let read = reader
            .read_line(&mut header)
            .await
            .map_err(|error| format!("cannot read the request headers: {error}"))?;
        if read == 0 || header == "\r\n" || header == "\n" {
            break;
        }
    }

    let mut parts = line.split_whitespace();
    let method = parts.next().unwrap_or_default();
    let target = parts.next().unwrap_or_default();
    if method != "CONNECT" {
        let _ = write_half
            .write_all(
                b"HTTP/1.1 405 Method Not Allowed\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
            )
            .await;
        return Err(format!("this proxy only answers CONNECT, not {method}"));
    }
    let (host, port) = authority(target)?;

    let origin = origins.get(pane_id).ok_or_else(|| {
        format!("pane {pane_id} has no origin open, so it has no stream to carry a tunnel")
    })?;
    let (sender, mut receiver) = origin::tunnel(&origin, &host, port).await?;
    write_half
        .write_all(b"HTTP/1.1 200 Connection established\r\n\r\n")
        .await
        .map_err(|error| format!("cannot answer the client: {error}"))?;

    // Anything the client sent after its headers is already in the reader's
    // buffer, and the reads below hand it to the site in order — so it must not
    // be sent here as well, or the site would see it twice.
    let to_tunnel = async {
        let mut buffer = vec![0u8; CHUNK_LEN];
        loop {
            match reader.read(&mut buffer).await {
                Ok(0) | Err(_) => break,
                Ok(read) => {
                    if sender.send(&buffer[..read]).await.is_err() {
                        break;
                    }
                }
            }
        }
        // This side will send nothing more; the far end may still answer.
        let _ = sender.close().await;
    };
    let from_tunnel = async {
        loop {
            match receiver.recv().await {
                TunnelEvent::Data(bytes) => {
                    if write_half.write_all(&bytes).await.is_err() {
                        break;
                    }
                }
                TunnelEvent::Closed => break,
                TunnelEvent::Failed(message) => {
                    // The client has already been told the tunnel is open, so
                    // the reason it ended can only be said here.
                    eprintln!("zem-web: a pane's tunnel ended: {message}");
                    break;
                }
            }
        }
        let _ = write_half.shutdown().await;
    };
    tokio::join!(to_tunnel, from_tunnel);
    Ok(())
}

/// The host and port of a `CONNECT` target: `example.test:443`, or the
/// bracketed form an IPv6 address arrives in.
fn authority(target: &str) -> Result<(String, u16), String> {
    let refused = || format!("a CONNECT target must name a host and a port, not {target:?}");
    let (host, port) = match target.rsplit_once(':') {
        Some((host, port)) => (host, port),
        None => return Err(refused()),
    };
    let port: u16 = port.parse().map_err(|_| refused())?;
    if port == 0 {
        return Err(refused());
    }
    // An IPv6 host arrives bracketed (`[::1]`), which is not an address as
    // written.
    let host = host.trim_start_matches('[').trim_end_matches(']');
    if host.is_empty() {
        return Err(refused());
    }
    Ok((host.to_string(), port))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::Ordering;

    use tokio::sync::mpsc;
    use zem_addon_protocol::serve::{
        Decoder, Frame, ServeTunnelOpen, TUNNEL_CLOSE, TUNNEL_DATA, TUNNEL_OPEN, TUNNEL_OPENED,
    };

    use crate::origin::Origin;

    #[test]
    fn a_target_names_a_host_and_a_port() {
        assert_eq!(
            authority("example.test:443").expect("a target"),
            ("example.test".to_string(), 443)
        );
        assert_eq!(
            authority("127.0.0.1:8443").expect("a target"),
            ("127.0.0.1".to_string(), 8443)
        );
    }

    #[test]
    fn an_ipv6_target_is_unbracketed() {
        assert_eq!(
            authority("[2606:4700::1111]:443").expect("a target"),
            ("2606:4700::1111".to_string(), 443)
        );
    }

    #[test]
    fn a_target_without_a_port_is_refused() {
        for target in [
            "example.test",
            "example.test:",
            "example.test:0",
            ":443",
            "",
        ] {
            assert!(authority(target).is_err(), "{target:?} was allowed");
        }
    }

    /// A pane whose addon dials whatever it is asked for, standing in for the
    /// SDK's tunnel. What the client sends reaches the socket; what the socket
    /// sends reaches the client.
    fn a_pane_whose_addon_dials(pane_id: i32) -> (Arc<Origins>, tokio::task::JoinHandle<()>) {
        let (outgoing, mut outgoing_rx) = mpsc::channel::<Vec<u8>>(8);
        let origin = Origin::new(outgoing, Arc::default());
        let origins = Origins::default();
        let (generation, _) = origins.begin(pane_id);
        assert!(origins.land(pane_id, generation, &origin));

        let pending = Arc::clone(&origin.pending);
        let addon = tokio::spawn(async move {
            let mut decoder = Decoder::default();
            let mut inbound: HashMap<u32, mpsc::UnboundedSender<Vec<u8>>> = HashMap::new();
            while let Some(bytes) = outgoing_rx.recv().await {
                for frame in decoder.push(&bytes) {
                    let sender = lock(&pending).get(&frame.stream).cloned();
                    let Some(sender) = sender else { continue };
                    match frame.kind {
                        TUNNEL_OPEN => {
                            let open: ServeTunnelOpen =
                                serde_json::from_slice(&frame.payload).expect("a tunnel open");
                            let Ok(socket) =
                                TcpStream::connect((open.host.as_str(), open.port)).await
                            else {
                                continue;
                            };
                            let _ = sender.send(Frame {
                                kind: TUNNEL_OPENED,
                                stream: frame.stream,
                                payload: Vec::new(),
                            });
                            let (tx, mut rx) = mpsc::unbounded_channel::<Vec<u8>>();
                            inbound.insert(frame.stream, tx);
                            let (mut reader, mut writer) = socket.into_split();
                            let to_site = tokio::spawn(async move {
                                while let Some(bytes) = rx.recv().await {
                                    if writer.write_all(&bytes).await.is_err() {
                                        break;
                                    }
                                }
                                let _ = writer.shutdown().await;
                            });
                            tokio::spawn(async move {
                                let mut buffer = vec![0u8; CHUNK_LEN];
                                loop {
                                    match reader.read(&mut buffer).await {
                                        Ok(0) | Err(_) => break,
                                        Ok(read) => {
                                            let _ = sender.send(Frame {
                                                kind: TUNNEL_DATA,
                                                stream: frame.stream,
                                                payload: buffer[..read].to_vec(),
                                            });
                                        }
                                    }
                                }
                                let _ = sender.send(Frame {
                                    kind: TUNNEL_CLOSE,
                                    stream: frame.stream,
                                    payload: Vec::new(),
                                });
                                to_site.abort();
                            });
                        }
                        TUNNEL_DATA => {
                            if let Some(tx) = inbound.get(&frame.stream) {
                                let _ = tx.send(frame.payload);
                            }
                        }
                        TUNNEL_CLOSE => {
                            inbound.remove(&frame.stream);
                        }
                        _ => {}
                    }
                }
            }
        });
        (Arc::new(origins), addon)
    }

    /// A site that reads everything it is sent, then answers once.
    async fn a_site() -> (u16, tokio::task::JoinHandle<Vec<u8>>) {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("a listener");
        let port = listener.local_addr().expect("an address").port();
        let site = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.expect("a connection");
            let mut received = Vec::new();
            socket.read_to_end(&mut received).await.expect("read");
            socket
                .write_all(b"hello from the site")
                .await
                .expect("write");
            socket.shutdown().await.ok();
            received
        });
        (port, site)
    }

    /// Everything the client is sent, up to the end of the connection. Bounded,
    /// so a proxy that stops carrying fails the test rather than hanging it.
    async fn read_to_the_end(client: &mut TcpStream) -> String {
        let mut answer = Vec::new();
        let read = tokio::time::timeout(
            std::time::Duration::from_secs(10),
            client.read_to_end(&mut answer),
        )
        .await
        .expect("the proxy answered within ten seconds")
        .expect("an answer");
        let _ = read;
        String::from_utf8_lossy(&answer).into_owned()
    }

    #[tokio::test]
    async fn a_client_reaches_a_site_through_the_proxy() {
        let (site_port, site) = a_site().await;
        let (origins, addon) = a_pane_whose_addon_dials(7);
        let proxy = ensure(&origins, 1, 7).await.expect("a proxy");

        let mut client = TcpStream::connect((Ipv4Addr::LOCALHOST, proxy))
            .await
            .expect("a connection");
        client
            .write_all(
                format!("CONNECT 127.0.0.1:{site_port} HTTP/1.1\r\nhost: 127.0.0.1\r\n\r\n")
                    .as_bytes(),
            )
            .await
            .expect("a request");
        // Half-close, so the site reads to the end and answers.
        client.shutdown().await.expect("half close");

        let answer = read_to_the_end(&mut client).await;
        assert!(
            answer.starts_with("HTTP/1.1 200 Connection established\r\n\r\n"),
            "{answer}"
        );
        assert!(
            answer.ends_with("hello from the site"),
            "the site's bytes did not come back: {answer}"
        );

        // The site saw what the client sent after its headers — and not the
        // headers themselves, which were this proxy's to read.
        assert_eq!(site.await.expect("the site"), b"");
        stop(1);
        addon.abort();
    }

    #[tokio::test]
    async fn bytes_the_client_sends_reach_the_site() {
        let (site_port, site) = a_site().await;
        let (origins, addon) = a_pane_whose_addon_dials(7);
        let proxy = ensure(&origins, 2, 7).await.expect("a proxy");

        let mut client = TcpStream::connect((Ipv4Addr::LOCALHOST, proxy))
            .await
            .expect("a connection");
        client
            .write_all(
                format!("CONNECT 127.0.0.1:{site_port} HTTP/1.1\r\nhost: 127.0.0.1\r\n\r\nping")
                    .as_bytes(),
            )
            .await
            .expect("a request");
        client.shutdown().await.expect("half close");

        let answer = read_to_the_end(&mut client).await;
        assert!(answer.ends_with("hello from the site"), "{answer}");
        assert_eq!(site.await.expect("the site"), b"ping");

        stop(2);
        addon.abort();
    }

    #[tokio::test]
    async fn a_proxy_answers_only_connect() {
        let (origins, addon) = a_pane_whose_addon_dials(7);
        let proxy = ensure(&origins, 3, 7).await.expect("a proxy");

        let mut client = TcpStream::connect((Ipv4Addr::LOCALHOST, proxy))
            .await
            .expect("a connection");
        client
            .write_all(b"GET http://example.test/ HTTP/1.1\r\nhost: example.test\r\n\r\n")
            .await
            .expect("a request");
        let answer = read_to_the_end(&mut client).await;
        assert!(answer.starts_with("HTTP/1.1 405"), "{answer}");

        stop(3);
        addon.abort();
    }

    #[tokio::test]
    async fn a_key_keeps_the_proxy_it_already_has() {
        let (origins, addon) = a_pane_whose_addon_dials(7);
        let first = ensure(&origins, 4, 7).await.expect("a proxy");
        let second = ensure(&origins, 4, 7).await.expect("the same proxy");
        assert_eq!(first, second);

        stop(4);
        assert!(!lock(&PROXIES).contains_key(&4));
        addon.abort();
    }

    #[tokio::test]
    async fn a_pane_with_no_origin_cannot_be_proxied_for() {
        let origins = Arc::new(Origins::default());
        let proxy = ensure(&origins, 5, 9).await.expect("a proxy");

        let mut client = TcpStream::connect((Ipv4Addr::LOCALHOST, proxy))
            .await
            .expect("a connection");
        client
            .write_all(b"CONNECT example.test:443 HTTP/1.1\r\n\r\n")
            .await
            .expect("a request");
        // Nothing answers: the tunnel could not be opened, so the connection
        // simply ends.
        let answer = read_to_the_end(&mut client).await;
        assert!(answer.is_empty(), "{answer:?}");

        stop(5);
    }

    #[test]
    fn a_closed_origin_still_names_its_pane() {
        // The proxy resolves the pane's origin before it opens a tunnel, so a
        // pane whose stream has gone is refused rather than left waiting.
        let (outgoing, _rx) = mpsc::channel::<Vec<u8>>(1);
        let origin = Origin::new(outgoing, Arc::default());
        origin.closed.store(true, Ordering::SeqCst);
        let origins = Origins::default();
        let (generation, _) = origins.begin(3);
        assert!(origins.land(3, generation, &origin));
        assert!(origins.get(3).is_some());
    }
}
