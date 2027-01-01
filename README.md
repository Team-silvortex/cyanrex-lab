# <img src="frontend/public/cyanrex.svg" alt="" width="38" height="38" align="top"> Cyanrex Lab

**Share one version of a task. Talk it through. Record what you agreed on.**

Cyanrex is a self-hosted collaboration and teaching platform. In a browser on a phone,
tablet or computer, you can plan a field trip, take meeting notes or write a programming exercise.
Code and execution are optional. Plugin compatibility depends on where the operation runs.

**[Try the sample draft](#try-the-sample-draft)** · [Review together](#review-together) · [Documentation](docs/en/README.md) · [简体中文](README.zh-CN.md)

<picture>
  <source media="(max-width: 600px) and (prefers-reduced-motion: no-preference)" srcset=".github/media/mobile-en.webp">
  <source media="(max-width: 600px)" srcset=".github/media/mobile-en.png">
  <source media="(prefers-reduced-motion: no-preference)" srcset=".github/media/stargazing-en.webp">
  <img width="100%" src=".github/media/stargazing-en.png" alt="Stargazing night, revision 4. A reviewer asks which gate to meet at. You reply “North gate at 7:30 pm” and offer to bring the telescope. The reviewer offers to bring star charts. Marking the reply as read leaves the review open.">
</picture>

[Replay 13s](.github/media/stargazing-en.webp) · [Still image](.github/media/stargazing-en.png) · [Sample JSON](examples/stargazing-en.json)

Version: `0.9.3`

The demo uses the review UI with sample data offline. **Conversations require a host with messaging enabled.**
The default Docker setup gives you the local draft editor and the teaching app.

## Try the sample draft

Already signed in? Open **Task draft** (`/tasks/new`) and jump to [the exercise](#change-the-meeting-time).
You can also [preview the Lese plan](docs/en/editor.md#use-lese-on-the-current-draft) from the workspace. Starting it requires separate approval. Taking over keeps edits already made.
If your teacher sent you a [classroom link](docs/en/classroom-connection.md), use your own account there.

The teaching app below runs on a trusted Linux or WSL2 host with Docker Compose.
You can access it from a browser on another operating system.
Read the [security guide](docs/en/security.md) first. The teaching Engine has privileged access
to the Linux kernel. Keep it off untrusted networks and give untrusted learners separate environments.

```bash
git clone https://github.com/Team-silvortex/cyanrex-lab.git
cd cyanrex-lab
./start.sh start --mode docker
./start.sh status
```

Open [localhost:3000](http://localhost:3000). The first launch generates the `admin` password and
TOTP secret in `docker/.env`. Keep this file private and add the secret to your authenticator.
On a personal instance you are the teacher. Registration starts closed.

### Change the meeting time

1. Open **Task draft**. Download any work you want to keep first. Opening a file replaces the entire draft.
2. Choose **Open task draft** and select [stargazing-en.json](examples/stargazing-en.json)
   from `examples/` in the checkout. Confirm to load the plan and equipment checklist.
3. In `plan.md`, change **19:30** to **19:15**. Choose **Download task draft** and check that your browser saved the JSON file.
4. Reopen the downloaded copy. You should see **19:15** and the original checklist.

The task editor keeps changes in page memory. Download a copy before leaving. Editing here never uploads or runs your content.
For an encrypted copy you can reopen offline, choose [Local draft](docs/en/editor.md#local-draft) on the sign-in page or dashboard. Wait for **Available offline** and bookmark the editor. Keep your passphrase safe. Exported JSON is plaintext.
With the separate self-hosted workspace, [deliver one local text](docs/en/editor.md#deliver-one-local-text) to your private draft and verify the result after a disconnection.
On a site built from the current source, [Local files](docs/en/local-files.md) can also save one encrypted list for offline use. Originals stay in place. You can export a plaintext snapshot of selected entries.
To start from scratch, open the [Lese draft assistant](docs/en/editor.md#use-lese-on-the-current-draft) in the workspace. Review the steps and grant access to set the title and add a blank item. You can take over during the run.
In a build from the current source, [combine the stargazing plan and checklist](docs/en/editor.md#assemble-documents-with-lese) in your chosen order or list just the file names. Edit the new item by hand or [review a Lese revision](docs/en/editor.md#revise-body-text-with-lese). The originals stay intact.
Check the [plugin catalog](docs/en/task-draft-publication.md#plugin-os-compatibility) for OS compatibility.
You can also [use your own model](docs/en/ai-agent-integration.md#use-your-own-model-for-text) to process one selected text item and review the result before appending it.
See the [editor guide](docs/en/editor.md) for text imports, Android and 14 language profiles.

Stop your personal instance with `./start.sh stop`. If startup fails, try `./start.sh diagnose` and the
[troubleshooting guide](docs/en/troubleshooting.md). For an extracted offline package, follow
`README-DEPLOY.md` inside the package or the [deployment guide](docker/README-DEPLOY.md).

## Review together

| Local draft · teaching app | Shared revision · optional review host |
| --- | --- |
| [![The Markdown plan and equipment checklist in the task editor](.github/media/draft-en.webp)](.github/media/draft-en.webp) | [![Revision 4 with the conversation and review activity side by side](.github/media/thread-en.png)](.github/media/thread-en.png) |
| Edit your own copy and download it as JSON. | Discuss an existing server task with one reviewer. |

Use two accounts on a [Linux loopback host with reviews enabled](docs/en/platform-loopback-host.md#optional-invitations-and-reviews).
Start with an existing task or [deliver one saved text](docs/en/editor.md#deliver-one-local-text) to your own private draft.
Saving it leaves access private. The default platform host and the teaching app keep their existing setup.

1. **Invite a reviewer.** In `/platform/`, open the saved task and choose **Share this version**.
   Switch from read-only access to **Request one review**. Check the recipient, expiration and all texts on this revision, then confirm.
2. **Talk through the details.** Sign in separately. In [Reviews & messages](docs/en/review-http.md#invite-someone-from-a-saved-version),
   open the discussion from your inbox or outbox. The visible conversation checks for replies and loads older messages 20 at a time.
3. **Decide on that revision.** The reviewer can approve, request changes or comment.
   The owner can accept an approval for that version. A chat reply or a read marker leaves the decision unchanged.

Each share has its own conversation. Only you see your unread markers. The owner can
[revoke one share](docs/en/review-http.md#owner-outbox) without closing the others.

The [message center](docs/en/review-http.md#message-center) finds unread conversations.
The Linux [paired-device library](docs/en/review-http.md#read-only-message-sync-between-paired-devices)
lets a participant pull a read-only copy of one conversation onto a second authorized device.
This needs a native integration and has no browser controls yet.
You can also [prepare a Gewyvern report for review](docs/en/review-http.md#review-a-gewyvern-report) from an existing release check.

## Explore Cyanrex

| I want to… | Where to start |
| --- | --- |
| Learn or teach | Open `/learn` for five introductory labs and `/ebpf` for Linux exercises. See the [student guide](docs/en/student-guide.md) or [teacher guide](docs/en/teacher-guide.md). |
| Start a group | [Create identities offline, invite members and hand over meeting notes](docs/en/work-groups.md) on a trusted computer. Run a separate local host without a product account. |
| Run my own server | Choose the [Docker setup](docker/README.md) for teaching or the separate [low-privilege Linux host](docs/en/platform-loopback-host.md) for private tasks on loopback. |
| Pair two computers | The [Linux desktop panel](docs/en/federation-discovery.md) shows nearby nodes. [Confirm both identities](docs/en/federation-node-identity.md#f2f-pair-two-nodes) before pairing. Workspace access requires a separate grant. |
| Integrate an app or agent | Use the Engine’s [OpenAPI contract](engine/openapi/openapi.json) and [JavaScript SDK](sdk-js/README.md). You choose which tools to expose and how to call the provider. |
| Distribute large files | [Share a snapshot in a review](docs/en/conversation-files.md) on a file-enabled host. Grant access separately. The recipient confirms before downloading. See the [distribution guide](docs/en/large-file-distribution.md). |

The main web app, Session and Task pages, and Linux desktop panel support English, 简体中文, 繁體中文,
Español, 日本語 and 한국어. Review pages support English, both Chinese scripts and Korean.
Course material is available in English and Simplified Chinese. See [language coverage](docs/en/localization.md).

## Build and contribute

[Project status](docs/en/project-status.md) · [Architecture map](docs/en/architecture-map.md) ·
[Capability map](docs/en/current-capability-network.md) · [Reference index](docs/en/reference-index.md) · [Changelog](CHANGELOG.md)

Start with the [contributing guide](CONTRIBUTING.md) and [test workflow](TDD.md).
Run `./scripts/quality-gate.sh --security` at the repository root with `cargo-audit` installed.
The [testing guide](docs/en/testing-guide.md) covers database, browser and live-kernel checks.

[Report a bug](https://github.com/Team-silvortex/cyanrex-lab/issues/new?template=bug_report.yml) ·
[Propose a feature](https://github.com/Team-silvortex/cyanrex-lab/issues/new?template=feature_request.yml) ·
[Report a security issue privately](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Apache 2.0](LICENSE)

---

**Why a cyan dragon?** It’s our nod to IDA, Ghidra and the red dragons of the security world.
In Chinese, even a T. rex (暴龙) has a dragon (龙) in its name.
Meet Cyanrex, our cyan T. rex, at the north gate at 7:30 pm. Look for the yellow scarf.
