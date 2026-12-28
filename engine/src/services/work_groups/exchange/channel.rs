use super::{
    now, tls::Tls, wire, Contact, Desk, Error, EventId, Frame, Group, Journal, Notify, Phase,
    Result, Scope, Service, Verified, LIFETIME,
};
use socket2::SockRef;
use std::{
    future::Future,
    net::{SocketAddr, SocketAddrV4},
    sync::{Arc, Mutex, Weak},
    time::Duration,
};
use tokio::{
    net::{TcpSocket, TcpStream},
    sync::oneshot,
    time::{interval, timeout},
};

pub struct Job {
    pub(super) id: EventId,
    pub(super) contact: Arc<Contact>,
    pub(super) binding: [u8; 32],
    pub(super) verified: Arc<Verified>,
    pub(super) tls: Tls,
    pub(super) notify: Arc<Notify>,
    pub(super) cancel: oneshot::Receiver<()>,
    pub(super) scope: Scope,
}

struct Worker<J> {
    id: EventId,
    host: Weak<Mutex<Service<J>>>,
}

async fn bounded<T>(seconds: u64, work: impl Future<Output = Result<T>>) -> Result<T> {
    timeout(Duration::from_secs(seconds), work)
        .await
        .map_err(|_| Error::Unavailable)?
}

fn io<T>(value: std::io::Result<T>) -> Result<T> {
    value.map_err(|_| Error::Unavailable)
}

impl Job {
    /// One job per explicit start. No socket exists at startup and no work is
    /// rescheduled after termination. The worker never owns the group service.
    pub fn spawn<J: Journal + Send + 'static>(self, host: Weak<Mutex<Service<J>>>) {
        let worker = Worker { id: self.id, host };
        tokio::spawn(async move {
            let Job {
                contact,
                binding,
                verified,
                tls,
                notify,
                mut cancel,
                scope,
                ..
            } = self;
            let run = async {
                worker.inspect(|_, _| Ok(())).await?;
                let stream = worker.connect(&contact).await?;
                let mut socket = bounded(15, async {
                    let mut socket = tls.connect(stream).await?;
                    verified
                        .link
                        .prove_group(&mut socket, &binding, contact.endpoint.listener())
                        .await
                        .map_err(|_| Error::Proof)?;
                    worker.inspect(|_, _| Ok(())).await?;
                    wire::write(&mut socket, Frame::Hello { scope }).await?;
                    let Frame::Hello { scope: peer } = wire::read(&mut socket).await? else {
                        return Err(Error::Proof);
                    };
                    worker.inspect(move |desk, _| desk.flow.ready(peer)).await?;
                    Ok(socket)
                })
                .await?;
                let (mut rx, mut tx) = tokio::io::split(&mut socket);
                // Preserve partial input across local decisions. Never restart a
                // length-prefixed read after consuming part of a frame.
                for _ in 0..256 {
                    let frame = {
                        let read = wire::read(&mut rx);
                        tokio::pin!(read);
                        loop {
                            tokio::select! {
                                biased;
                                _=notify.notified()=>{
                                    let item=worker.inspect(|desk,_|{
                                        desk.live.as_mut().and_then(|l|l.pending.take()).ok_or(Error::Stale)
                                    }).await?;
                                    bounded(5,wire::write(&mut tx,item)).await?;
                                }
                                frame=&mut read=>break frame?,
                            }
                        }
                    };
                    let reply = worker
                        .inspect(move |desk, room| {
                            if desk.live.as_ref().is_some_and(|l| l.pending.is_some()) {
                                return Err(Error::Busy);
                            }
                            desk.flow.receive(room, &desk.contact, frame)
                        })
                        .await?;
                    if let Some(item) = reply {
                        bounded(5, wire::write(&mut tx, item)).await?;
                    }
                }
                Ok::<(), Error>(())
            };
            tokio::select! {
                biased;
                _=&mut cancel=>{},
                _=worker.watch()=>{},
                _=timeout(LIFETIME,run)=>{},
            }
            worker.finish().await;
        });
    }
}

impl<J: Journal + Send + 'static> Worker<J> {
    // All checks against the journal, registry and current term run under the
    // same lock as local commits. No lock is held across network I/O.
    async fn inspect<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Desk, &Group) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let handle = self.host.clone();
        let id = self.id;
        tokio::task::spawn_blocking(move || {
            let host = handle.upgrade().ok_or(Error::Unavailable)?;
            let mut service = host.lock().map_err(|_| Error::Unavailable)?;
            service.check()?;
            let at = now()?;
            if at < service.last_time {
                return Err(Error::Unavailable);
            }
            let Service { exchange, book, .. } = &mut *service;
            let desk = exchange
                .as_mut()
                .filter(|d| d.live.as_ref().is_some_and(|l| l.id == id))
                .ok_or(Error::Stale)?;
            let room = book.room(desk.contact.group)?;
            desk.current(room, at)?;
            f(desk, room)
        })
        .await
        .map_err(|_| Error::Unavailable)?
    }

    async fn watch(&self) -> Result<()> {
        let mut tick = interval(Duration::from_secs(1));
        loop {
            tick.tick().await;
            self.inspect(|_, _| Ok(())).await?;
        }
    }

    async fn finish(&self) {
        let handle = self.host.clone();
        let id = self.id;
        let _ = tokio::task::spawn_blocking(move || {
            let Some(host) = handle.upgrade() else {
                return;
            };
            let Ok(mut service) = host.lock() else {
                return;
            };
            if let Some(desk) = service.exchange.as_mut().filter(|d| d.worker == Some(id)) {
                if desk.live.as_ref().is_some_and(|l| l.id == id) {
                    desk.stop(Phase::Interrupted);
                }
                desk.worker = None;
            }
        })
        .await;
    }

    async fn connect(&self, contact: &Contact) -> Result<TcpStream> {
        let (local, remote, port, interface) = contact.endpoint.addresses();
        let server = contact.endpoint.listener();
        let socket = io(TcpSocket::new_v4())?;
        let device = interface.map(str::as_bytes);
        if let Some(name) = device {
            io(SockRef::from(&socket).bind_device(Some(name)))?;
        }
        if server {
            io(socket.set_reuseaddr(true))?;
        }
        io(socket.bind(SocketAddr::V4(SocketAddrV4::new(
            local,
            if server { port } else { 0 },
        ))))?;
        let stream = if server {
            let listener = io(socket.listen(1))?;
            self.inspect(|desk, _| {
                desk.flow.advance(Phase::Listening);
                Ok(())
            })
            .await?;
            bounded(60, async {
                io(listener.accept().await).map(|(stream, _)| stream)
            })
            .await?
        } else {
            let address = SocketAddr::V4(SocketAddrV4::new(remote, port));
            bounded(5, async { io(socket.connect(address).await) }).await?
        };
        if io(stream.local_addr())?.ip() != local
            || io(stream.peer_addr())?.ip() != remote
            || (device.is_some() && io(SockRef::from(&stream).device())?.as_deref() != device)
        {
            return Err(Error::Denied);
        }
        self.inspect(|_, _| Ok(())).await?;
        io(stream.set_nodelay(true))?;
        Ok(stream)
    }
}
