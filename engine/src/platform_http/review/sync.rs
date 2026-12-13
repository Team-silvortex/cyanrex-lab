//! Opt-in, one-way delivery to another device of one participant. The host
//! supplies a freshly handshaken, certificate-verified stream per page and
//! owns endpoint selection, handshake timeouts and local user authorization.
//! No listener, remote Session, foreign workspace principal or background retry.
use super::{retain_binding, PlatformReviewBinding, PlatformStorageConnector, ReviewHttpState};
use crate::{
    models::collaboration::{
        ReviewDelegationId, ReviewDelegationValidity, ReviewParticipantRef, RevisionNumber, TaskRef,
    },
    services::{
        auth_service::durable_source::{
            ReviewSyncPins, ReviewThreadAction, ReviewThreadRequest, SessionReviewSide,
        },
        federation_discovery::NodeFingerprint,
        federation_identity::proof::message_tls::Link,
        review_delegation_store::{MessageWindow, MAX_THREAD_MESSAGES},
    },
    timestamp::UtcTimestamp,
};
use ring::rand::{SecureRandom, SystemRandom};
use sha2::{Digest, Sha256};
use std::{
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    time::{timeout_at, Instant},
};
use tokio_rustls::TlsStream;
use uuid::Uuid;

pub use crate::services::federation_identity::proof::message_tls::ALPN;

mod wire;

const LIMIT: Duration = Duration::from_secs(15);

/// Failures are deliberately local and do not echo peer, SQL or message data.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum SyncError {
    #[error("message synchronization not authorized")]
    Denied,
    #[error("message synchronization interrupted")]
    Interrupted,
    #[error("message synchronization deadline elapsed")]
    Timeout,
}
use SyncError::{Denied, Interrupted, Timeout};
type Result<T> = std::result::Result<T, SyncError>;

#[derive(Clone, Copy)]
pub enum Participant {
    Owner,
    Reviewer,
}

/// Trusted source-side decision for one of the two participants' devices.
/// Never construct from a peer request. All fields are pinned until drop.
#[derive(Clone)]
pub struct Grant {
    pub source: NodeFingerprint,
    pub replica: NodeFingerprint,
    pub protocol: u16,
    pub validity: ReviewDelegationValidity,
    pub owner: ReviewParticipantRef,
    pub reviewer: ReviewParticipantRef,
    pub participant: Participant,
    pub task: TaskRef,
    pub task_revision: RevisionNumber,
    pub delegation_id: ReviewDelegationId,
    pub delegation_revision: RevisionNumber,
}

/// Out-of-band selection for a trusted local host on the receiving device.
/// It identifies a single live source instance, not a bearer credential.
/// Account IDs, workspace details, cookies and read progress stay at source.
#[derive(Clone)]
pub struct Subscription {
    pub source: NodeFingerprint,
    pub replica: NodeFingerprint,
    pub protocol: u16,
    pub validity: ReviewDelegationValidity,
    pub instance: [u8; 32],
}

impl Subscription {
    fn current(&self) -> Result<()> {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| Denied)?
            .as_secs();
        if self.instance == [0; 32]
            || now < self.validity.not_before()
            || now >= self.validity.expires_at()
        {
            return Err(Denied);
        }
        Ok(())
    }

    // Fixed-width fields. Each new local grant gets an independent random
    // binding, even if the same share is explicitly approved a second time.
    fn scope(&self) -> [u8; 32] {
        Sha256::new()
            .chain_update(b"cyanrex.review-sync.subscription.v1\0")
            .chain_update(self.instance)
            .chain_update(self.source.as_str())
            .chain_update(self.replica.as_str())
            .chain_update(self.protocol.to_be_bytes())
            .chain_update(self.validity.not_before().to_be_bytes())
            .chain_update(self.validity.expires_at().to_be_bytes())
            .finalize()
            .into()
    }
}

struct Endpoint {
    selection: Subscription,
    link: Link,
}

impl Endpoint {
    fn open(directory: &Path, selection: Subscription, server: bool) -> Result<Self> {
        selection.current()?;
        let (local, peer) = if server {
            (&selection.source, &selection.replica)
        } else {
            (&selection.replica, &selection.source)
        };
        let link = Link::open(directory, local, peer, selection.protocol).map_err(|_| Denied)?;
        Ok(Self { selection, link })
    }

    fn check(&self, deadline: Instant) -> Result<()> {
        self.link.check().map_err(|_| Denied)?;
        self.selection.current()?;
        if Instant::now() >= deadline {
            return Err(Timeout);
        }
        Ok(())
    }

    async fn prove<S: AsyncRead + AsyncWrite + Unpin>(
        &self,
        tls: &mut TlsStream<S>,
        server: bool,
        deadline: Instant,
    ) -> Result<()> {
        self.selection.current()?;
        self.link
            .prove(tls, &self.selection.scope(), server)
            .await
            .map_err(|_| Denied)?;
        self.check(deadline)
    }
}

/// Bound source for one immutable selection. Drop it to end local publication.
/// The authenticated local participant must supply a live Session on every call.
pub struct Source {
    host: ReviewHttpState,
    grant: Grant,
    endpoint: Endpoint,
}

impl Source {
    pub fn bind(
        storage: PlatformStorageConnector,
        binding: PlatformReviewBinding,
        mut host: ReviewHttpState,
        directory: &Path,
        grant: Grant,
    ) -> Result<Self> {
        if host.threads.and_then(|t| t.messages).is_none()
            || host.workspace.scope() != grant.task.workspace
            || host.roster.owner() != grant.owner
            || !host.roster.reviewers().contains(&grant.reviewer)
        {
            return Err(Denied);
        }
        retain_binding(storage, binding, &mut host).map_err(|_| Denied)?;
        let mut instance = [0; 32];
        SystemRandom::new()
            .fill(&mut instance)
            .map_err(|_| Denied)?;
        let selection = Subscription {
            source: grant.source.clone(),
            replica: grant.replica.clone(),
            protocol: grant.protocol,
            validity: grant.validity,
            instance,
        };
        let endpoint = Endpoint::open(directory, selection, true)?;
        Ok(Self {
            host,
            grant,
            endpoint,
        })
    }

    pub fn subscription(&self) -> Subscription {
        self.endpoint.selection.clone()
    }

    /// Complete one bounded response. Success confirms only the local write
    /// and TLS shutdown, never peer storage, user receipt or read progress.
    pub async fn serve<S: AsyncRead + AsyncWrite + Unpin>(
        &mut self,
        mut tls: TlsStream<S>,
        local_session: &str,
    ) -> Result<()> {
        let until = Instant::now() + LIMIT;
        let host = &self.host;
        let _slot = host.admission.try_acquire().map_err(|_| Interrupted)?;
        timeout_at(until, async {
            self.endpoint.prove(&mut tls, true, until).await?;
            let after = tls.read_u32().await.map_err(|_| Interrupted)?;
            if after > MAX_THREAD_MESSAGES {
                return Err(Interrupted);
            }
            wire::end(&mut tls).await?;
            let g = &self.grant;
            let side = match g.participant {
                Participant::Owner => SessionReviewSide::Outbox,
                Participant::Reviewer => SessionReviewSide::Inbox,
            };
            let request = ReviewThreadRequest {
                side,
                id: g.delegation_id,
                revision: g.delegation_revision,
                action: ReviewThreadAction::Page(MessageWindow::After(after)),
            };
            let pins = ReviewSyncPins {
                owner: g.owner,
                reviewer: g.reviewer,
                task: g.task,
                task_revision: g.task_revision,
            };
            self.endpoint.check(until)?;
            let page = host
                .source
                .session_review_sync_page(
                    local_session,
                    &host.workspace,
                    host.threads.ok_or(Denied)?,
                    request,
                    pins,
                )
                .await
                .map_err(|_| Denied)?
                .ok_or(Denied)?;
            let buffer = wire::encode(after, page)?;
            self.endpoint.check(until)?;
            tls.write_all(&buffer).await.map_err(|_| Interrupted)?;
            self.endpoint.check(until)?;
            tls.shutdown().await.map_err(|_| Interrupted)
        })
        .await
        .map_err(|_| Timeout)?
    }
}

/// Plain text for the locally authorized viewer. No Debug or automatic log serialization.
pub struct Message {
    pub sequence: u32,
    pub message_id: Uuid,
    pub own: bool,
    pub sent_at: UtcTimestamp,
    pub text: String,
}

pub struct Delivery {
    pub messages: Vec<Message>,
    pub total: u32,
}

/// A live receiving cursor holds at most 100 message IDs, never plaintext.
/// The caller owns displayed content and must retire it when access ends.
pub struct Replica {
    endpoint: Endpoint,
    ids: Vec<Uuid>,
    total: u32,
}

impl Replica {
    pub fn open(directory: &Path, subscription: Subscription) -> Result<Self> {
        let endpoint = Endpoint::open(directory, subscription, false)?;
        Ok(Self {
            endpoint,
            ids: Vec::new(),
            total: 0,
        })
    }

    pub fn through(&self) -> u32 {
        self.ids.len() as u32
    }

    /// Pull on a fresh stream. No cursor change on cancellation, timeout,
    /// incomplete close, invalid page, changed pairing or grant expiry.
    pub async fn pull<S: AsyncRead + AsyncWrite + Unpin>(
        &mut self,
        mut tls: TlsStream<S>,
    ) -> Result<Delivery> {
        let until = Instant::now() + LIMIT;
        let page = timeout_at(until, async {
            self.endpoint.prove(&mut tls, false, until).await?;
            tls.write_u32(self.through())
                .await
                .map_err(|_| Interrupted)?;
            tls.shutdown().await.map_err(|_| Interrupted)?;
            wire::read(&mut tls, &self.ids, self.total).await
        })
        .await
        .map_err(|_| Timeout)??;
        self.endpoint.check(until)?;
        self.ids.extend(page.messages.iter().map(|m| m.message_id));
        self.total = page.total;
        Ok(page)
    }
}
