import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { useConfirmedAction } from "../../components/useConfirmedAction";

import { useI18n } from "../../i18n/context";
import type {
  RunnerAgentIsolation,
  RunnerAgentState,
  RunnerAgentView,
  RunnerJobState,
  RunnerJobView,
} from "./models";
import { useRunnerAgentAdmin } from "./useRunnerAgentAdmin";

type Props = {
  engineUrl: string;
};

const stateColors: Record<RunnerAgentState | RunnerJobState, string> = {
  healthy: "var(--success)",
  degraded: "var(--warning)",
  draining: "var(--accent)",
  offline: "var(--muted)",
  queued: "var(--accent)",
  claimed: "var(--success)",
  cancel_requested: "var(--warning)",
  succeeded: "var(--success)",
  failed: "var(--danger)",
  cancelled: "var(--muted)",
  expired: "var(--danger)",
};

export default function RunnerAgentAdminPanel({ engineUrl }: Props) {
  return <RunnerAgentAdmin key={engineUrl} engineUrl={engineUrl} />;
}

function RunnerAgentAdmin({ engineUrl }: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const safety = useConfirmedAction();
  const admin = useRunnerAgentAdmin(engineUrl, router.asPath);
  const agents = admin.agents?.agents ?? [];
  const recentJobs = useMemo(
    () => [...(admin.jobs?.jobs ?? [])]
      .sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at))
      .slice(0, 12),
    [admin.jobs],
  );
  const eligibleAgents = agents.filter((agent) => agent.state === "healthy");
  const totalCapacity = eligibleAgents.reduce((total, agent) => total + agent.max_concurrent, 0);
  const freeCapacity = eligibleAgents.reduce((total, agent) => total + agent.available_slots, 0);
  const activeJobs = (admin.jobs?.jobs ?? []).filter((job) => isActiveJob(job.state)).length;
  const notice = admin.notice
    ? t(`settings.runnerNotice.${admin.notice.kind}`, { subject: admin.notice.subject })
    : "";

  return (
    <section className="panel settings-runner" aria-label={t("settings.runnerTitle")}>
      {safety.dialog}
      <div className="section-heading">
        <div>
          <h3>{t("settings.runnerTitle")}</h3>
          <p className="meta">{t("settings.runnerSubtitle")}</p>
        </div>
        <button
          type="button"
          className="button-secondary"
          onClick={() => void admin.refresh()}
          disabled={admin.loading || admin.refreshing || Boolean(admin.actionId) || safety.busy}
        >
          {admin.refreshing ? t("settings.runnerRefreshing") : t("settings.runnerRefresh")}
        </button>
      </div>

      {admin.loading && <p className="meta">{t("settings.runnerLoading")}</p>}
      {admin.error && <p className="error">{admin.error}</p>}
      {(admin.stale || admin.verify) && admin.agents && <p className="meta" role="status">{t("settings.runnerStale")}</p>}
      {notice && <p className="meta" style={{ color: "var(--success)" }}>{notice}</p>}

      {admin.agents && !admin.agents.enabled && (
        <div className="panel" style={{ borderLeft: "4px solid var(--warning)", marginTop: 10 }}>
          <strong>{t("settings.runnerDisabled")}</strong>
          <p className="meta">{t("settings.runnerDisabledHint")}</p>
          <div className="grid cols-2">
            <div>
              <p className="meta">{t("settings.runnerSourceCheckout")}</p>
              <code style={{ overflowWrap: "anywhere" }}>./scripts/runner-agent.sh start</code>
            </div>
            <div>
              <p className="meta">{t("settings.runnerOfflinePackage")}</p>
              <code style={{ overflowWrap: "anywhere" }}>./runner-agent.sh start</code>
            </div>
          </div>
          <p className="meta"><Link href="/helper">{t("settings.runnerEnvironmentCheck")}</Link></p>
        </div>
      )}

      {admin.agents?.enabled && (
        <>
          <div className="grid cols-2" style={{ marginTop: 10 }}>
            <Summary label={t("settings.runnerAgents")} value={`${admin.agents.online_agents}/${admin.agents.total_agents}`} />
            <Summary label={t("settings.runnerCapacity")} value={`${freeCapacity}/${totalCapacity}`} />
            <Summary label={t("settings.runnerActiveJobs")} value={String(activeJobs)} />
            <Summary label={t("settings.runnerRetainedJobs")} value={String(admin.jobs?.total_jobs ?? 0)} />
          </div>

          {agents.length === 0 ? (
            <p className="meta" style={{ marginTop: 12 }}>{t("settings.runnerNoAgents")}</p>
          ) : (
            <div className="grid cols-2" style={{ marginTop: 12 }}>
              {agents.map((agent) => (
                <AgentCard
                  key={agent.agent_id}
                  agent={agent}
                  busy={admin.actionId === `probe:${agent.agent_id}`}
                  disabled={!admin.canAct || safety.busy}
                  onProbe={() => safety.request({ action: t("settings.runnerProbe"), description: t("settings.runnerProbeReview"),
                    targets: [agent.agent_id], dangerous: false,
                    details: [{ label: t("settings.runnerStateColumn"), value: stateLabel(agent.state, t) },
                      { label: t("settings.runnerAgent"), value: `${isolationLabel(agent.isolation, t)} · v${agent.agent_version}` }],
                  }, signal => admin.probeAgent(agent, signal))}
                  t={t}
                />
              ))}
            </div>
          )}

          <h4 style={{ marginTop: 16 }}>{t("settings.runnerRecentJobs")}</h4>
          {recentJobs.length === 0 ? (
            <p className="meta">{t("settings.runnerNoJobs")}</p>
          ) : (
            <div style={{ overflowX: "auto", marginTop: 8 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 780 }}>
                <thead>
                  <tr>
                    {["runnerJob", "runnerStateColumn", "runnerAgent", "runnerOwner", "runnerCreated", "runnerAction"].map((key) => (
                      <th key={key} style={tableCellStyle}>{t(`settings.${key}`)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {recentJobs.map((job) => (
                    <JobRow
                      key={job.job_id}
                      job={job}
                      busy={admin.actionId === `cancel:${job.job_id}`}
                      disabled={!admin.canAct || safety.busy}
                      onCancel={() => safety.request({ action: t("settings.runnerCancel"), description: t("safety.cancelJob"),
                        targets: [job.job_id], details: [{ label: t("settings.runnerOwner"), value: job.owner_username || "—" },
                          { label: t("settings.runnerAgent"), value: job.assigned_agent_id || job.target_agent_id || "—" }],
                      }, signal => admin.cancelJob(job, signal))}
                      t={t}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return <div className="panel"><p className="meta">{label}</p><strong>{value}</strong></div>;
}

function AgentCard({
  agent,
  busy,
  disabled,
  onProbe,
  t,
}: {
  agent: RunnerAgentView;
  busy: boolean;
  disabled: boolean;
  onProbe: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const labels = Object.entries(agent.labels).map(([key, value]) => `${key}=${value}`).join(" · ");
  return (
    <div className="panel" style={{ borderLeft: `4px solid ${stateColors[agent.state]}` }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong>{agent.agent_id}</strong>
        <span style={{ color: stateColors[agent.state] }}>{stateLabel(agent.state, t)}</span>
      </div>
      <p className="meta">{isolationLabel(agent.isolation, t)} · v{agent.agent_version}</p>
      <p className="meta">{t("settings.runnerAgentCapacity")}: {agent.available_slots}/{agent.max_concurrent} · {t("settings.runnerActiveJobs")}: {agent.active_jobs}</p>
      <p className="meta">{t("settings.runnerLastSeen")}: {formatDate(agent.last_seen_at)}</p>
      {agent.kernel_release && <p className="meta">Kernel: {agent.kernel_release}</p>}
      <p className="meta">{t("settings.runnerCapabilities")}: {agent.capabilities.join(", ")}</p>
      {labels && <p className="meta">{t("settings.runnerLabels")}: {labels}</p>}
      {agent.message && <p className="meta">{agent.message}</p>}
      <button type="button" onClick={onProbe} disabled={disabled || agent.state !== "healthy"}>
        {busy ? t("settings.runnerProbing") : t("settings.runnerProbe")}
      </button>
    </div>
  );
}

function JobRow({
  job,
  busy,
  disabled,
  onCancel,
  t,
}: {
  job: RunnerJobView;
  busy: boolean;
  disabled: boolean;
  onCancel: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}) {
  const agent = job.assigned_agent_id || job.target_agent_id || "—";
  const label = job.program_name || (job.kind === "control_probe" ? t("settings.runnerProbeJob") : job.kind);
  return (
    <tr>
      <td style={tableCellStyle}><strong>{label}</strong><div className="meta">{job.job_id.slice(0, 18)}…</div></td>
      <td style={{ ...tableCellStyle, color: stateColors[job.state] }}>{stateLabel(job.state, t)}</td>
      <td style={tableCellStyle}>{agent}</td>
      <td style={tableCellStyle}>{job.owner_username || t("settings.runnerSystemOwner")}</td>
      <td style={tableCellStyle}>{formatDate(job.created_at)}{job.result_message && <div className="meta">{job.result_message}</div>}</td>
      <td style={tableCellStyle}>
        {isCancellable(job.state) ? (
          <button type="button" onClick={onCancel} disabled={disabled}>
            {busy ? t("settings.runnerCancelling") : t("settings.runnerCancel")}
          </button>
        ) : "—"}
      </td>
    </tr>
  );
}

const tableCellStyle = { borderBottom: "1px solid var(--line)", padding: "8px 6px", textAlign: "left" as const };
const formatDate = (value: string) => new Date(value).toLocaleString();
const isActiveJob = (state: RunnerJobState) => ["queued", "claimed", "cancel_requested"].includes(state);
const isCancellable = (state: RunnerJobState) => ["queued", "claimed"].includes(state);
const stateLabel = (state: RunnerAgentState | RunnerJobState, t: (key: string) => string) => t(`settings.runnerState.${state}`);
const isolationLabel = (isolation: RunnerAgentIsolation, t: (key: string) => string) => t(`settings.runnerIsolation.${isolation}`);
