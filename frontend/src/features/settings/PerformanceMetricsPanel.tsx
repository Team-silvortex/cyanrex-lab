import { useI18n } from "../../i18n/context";
import type {
  CompilerOperationMetrics,
  HotspotSeverity,
  HotspotSummary,
  OperationHotspot,
  PerformanceMetrics,
} from "./models";

type Props = {
  metrics: PerformanceMetrics | null;
  summary: HotspotSummary | null;
  refreshing: boolean;
  stale: boolean;
  error: string;
  message: string;
  onRefresh?: () => void;
};

const formatPercent = (value: number) => `${(value * 100).toFixed(1)}%`;

const severityColor = (severity: HotspotSeverity) => {
  if (severity === "critical") return "var(--danger)";
  if (severity === "warning") return "var(--warning)";
  return "var(--success)";
};

export default function PerformanceMetricsPanel({ metrics, summary, refreshing, stale, error, message, onRefresh }: Props) {
  const { t } = useI18n();
  const color = (severity: HotspotSeverity) => stale ? "var(--muted)" : severityColor(severity);
  const severityLabel = (severity: HotspotSeverity) => {
    if (stale) return t("settings.metricsStaleLabel");
    if (severity === "critical") return t("settings.hotspotCritical");
    if (severity === "warning") return t("settings.hotspotWarning");
    return t("settings.hotspotSafe");
  };

  return (
    <section className="panel settings-performance" aria-label={t("settings.performanceTitle")}>
      <div className="section-heading">
        <div>
          <h3>{t("settings.performanceTitle")}</h3>
          <p className="meta">{t("settings.performanceSubtitle")}</p>
        </div>
        {onRefresh && <button type="button" className="button-secondary" disabled={refreshing} onClick={onRefresh}>
          {refreshing ? t("settings.metricsRefreshing") : t("settings.refreshMetrics")}
        </button>}
      </div>

      <div role="status">
        {error && <p className="error">{error}</p>}
        {stale && <p className="meta">{t("settings.metricsStale")}</p>}
        {message && <p className="meta" style={{ color: "var(--success)" }}>{message}</p>}
        {refreshing && <p className="meta">{t("settings.metricsRefreshing")}</p>}
        {!metrics && !refreshing && <p className="meta" style={{ marginTop: 10 }}>{t("settings.metricsUnavailable")}</p>}
      </div>
      {metrics && summary && (
        <>
          <div className="metric-summary">
            <div className="metric-heading">
              <strong>{t("settings.hotspotSummary")}</strong>
              <span style={{ color: color(summary.overall.severity) }}>{severityLabel(summary.overall.severity)}</span>
            </div>
            <dl className="metric-values">
              <div><dt>{t("settings.hotspotRequests")}</dt><dd>{summary.overall.totalRequests}</dd></div>
              <div><dt>{t("settings.hotspotCacheRate")}</dt><dd>{formatPercent(summary.overall.cacheHitRate)}</dd></div>
              <div><dt>{t("settings.hotspotRejectRate")}</dt><dd>{formatPercent(summary.overall.rejectRate)}</dd></div>
              <div><dt>{t("settings.hotspotAvgLatency")}</dt><dd>{summary.overall.avgDurationMs.toFixed(2)} ms</dd></div>
              <div><dt>{t("settings.metricsInFlightPeak")}</dt><dd>{summary.overall.inFlightPeak}</dd></div>
            </dl>
            {summary.operationHotspots.map(entry => (
              <div key={entry.operation} className="metric-operation">
                <div className="metric-heading">
                  <span>{entry.name}</span>
                  <span style={{ color: color(entry.severity) }}>{severityLabel(entry.severity)}</span>
                </div>
                {entry.severity !== "safe" && entry.notes.map(note => <p key={note}>{note}</p>)}
              </div>
            ))}
          </div>
          <details className="metric-details">
            <summary>{t("settings.hotspotDetailTitle")}</summary>
            <div className="grid cols-2">
              {summary.operationHotspots.map(entry => (
                <OperationMetrics key={entry.operation} entry={entry} metrics={metrics[entry.operation]} stale={stale} />
              ))}
            </div>
          </details>
        </>
      )}
    </section>
  );
}

function OperationMetrics({ entry, metrics, stale }: {
  entry: OperationHotspot;
  metrics: CompilerOperationMetrics;
  stale: boolean;
}) {
  const { t } = useI18n();
  const rows: Array<[string, keyof CompilerOperationMetrics]> = [
    ["metricsTotal", "total_requests"],
    ["metricsCacheHits", "cache_hits"],
    ["metricsCacheMisses", "cache_misses"],
    ["metricsErrors", "errors"],
    ["metricsRejected", "rejected"],
    ["metricsInFlight", "in_flight"],
    ["metricsInFlightPeak", "in_flight_peak"],
    ["metricsAvgDuration", "avg_duration_ms"],
  ];
  return (
    <section>
      <h4>{entry.name}</h4>
      {entry.severity === "safe" && !stale && entry.notes.map(note => <p className="meta" key={note}>{note}</p>)}
      <dl className="metric-values">
        <div><dt>{t("settings.hotspotCacheRate")}</dt><dd>{formatPercent(entry.cacheHitRate)}</dd></div>
        <div><dt>{t("settings.hotspotRejectRate")}</dt><dd>{formatPercent(entry.rejectRate)}</dd></div>
        {rows.map(([label, key]) => (
          <div key={key}><dt>{t(`settings.${label}`)}</dt><dd>{formatMetric(key, metrics[key])}</dd></div>
        ))}
      </dl>
    </section>
  );
}

function formatMetric(key: keyof CompilerOperationMetrics, value: number) {
  return key === "avg_duration_ms" && Number.isFinite(value)
    ? `${value.toFixed(2)} ms`
    : String(value);
}
