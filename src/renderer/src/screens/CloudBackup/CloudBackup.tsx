import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Refresh, Timer } from "../../assets/icons";
import type {
  CloudBackupCadence,
  CloudBackupResource,
  CloudBackupStatus,
} from "../../../../shared/team-bridge";

interface CloudBackupProps {
  profile?: string;
}

type ResourceState = {
  status: CloudBackupStatus | null;
  cadence: CloudBackupCadence;
  loading: boolean;
  busy: boolean;
  error: string;
  message: string;
};

const RESOURCES: Array<{
  key: CloudBackupResource;
  title: string;
  description: string;
}> = [
  {
    key: "memory",
    title: "Memory Backup",
    description: "Personal memory files from the active Hermes profile.",
  },
  {
    key: "soul",
    title: "Soul Backup",
    description: "Local SOUL.md persona for this profile.",
  },
];

const CADENCES: CloudBackupCadence[] = [
  "off",
  "hourly",
  "daily",
  "weekly",
  "monthly",
];

function emptyResourceState(): ResourceState {
  return {
    status: null,
    cadence: "off",
    loading: true,
    busy: false,
    error: "",
    message: "",
  };
}

function scheduleFor(
  resource: CloudBackupResource,
  status: CloudBackupStatus | null,
): CloudBackupCadence {
  const value =
    resource === "memory" ? status?.memory_schedule : status?.soul_schedule;
  return CADENCES.includes(value as CloudBackupCadence)
    ? (value as CloudBackupCadence)
    : "off";
}

function lastKeyFor(
  resource: CloudBackupResource,
  status: CloudBackupStatus | null,
): string {
  return (
    (resource === "memory"
      ? status?.last_memory_backup_key
      : status?.last_soul_backup_key) || ""
  );
}

function formatBytes(size?: number): string {
  if (!size || size <= 0) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function CloudBackup({ profile }: CloudBackupProps): React.JSX.Element {
  const [resources, setResources] = useState<
    Record<CloudBackupResource, ResourceState>
  >({
    memory: emptyResourceState(),
    soul: emptyResourceState(),
  });

  const loadResource = useCallback(
    async (resource: CloudBackupResource): Promise<void> => {
      setResources((prev) => ({
        ...prev,
        [resource]: { ...prev[resource], loading: true, error: "" },
      }));
      try {
        const status = await window.hermesAPI.getCloudBackupStatus(
          resource,
          profile,
        );
        setResources((prev) => ({
          ...prev,
          [resource]: {
            ...prev[resource],
            status,
            cadence: scheduleFor(resource, status),
            loading: false,
            error: "",
          },
        }));
      } catch (err) {
        setResources((prev) => ({
          ...prev,
          [resource]: {
            ...prev[resource],
            loading: false,
            error: errorMessage(err),
          },
        }));
      }
    },
    [profile],
  );

  useEffect(() => {
    void Promise.all(RESOURCES.map((item) => loadResource(item.key)));
  }, [loadResource]);

  const summary = useMemo(() => {
    const firstStatus = resources.memory.status || resources.soul.status;
    if (!firstStatus) return null;
    return {
      enabled: Boolean(firstStatus.enabled),
      endpoint: firstStatus.endpoint || "",
      bucket: firstStatus.bucket || "",
      prefix: firstStatus.prefix || "",
    };
  }, [resources.memory.status, resources.soul.status]);

  async function runBackup(resource: CloudBackupResource): Promise<void> {
    setResources((prev) => ({
      ...prev,
      [resource]: { ...prev[resource], busy: true, error: "", message: "" },
    }));
    try {
      const result = await window.hermesAPI.runCloudBackup(resource, profile);
      setResources((prev) => ({
        ...prev,
        [resource]: {
          ...prev[resource],
          busy: false,
          message: result.object_key
            ? `Uploaded ${result.object_key}`
            : "Backup completed",
        },
      }));
      await loadResource(resource);
    } catch (err) {
      setResources((prev) => ({
        ...prev,
        [resource]: {
          ...prev[resource],
          busy: false,
          error: errorMessage(err),
        },
      }));
    }
  }

  async function saveSchedule(resource: CloudBackupResource): Promise<void> {
    const cadence = resources[resource].cadence;
    setResources((prev) => ({
      ...prev,
      [resource]: { ...prev[resource], busy: true, error: "", message: "" },
    }));
    try {
      await window.hermesAPI.scheduleCloudBackup(resource, cadence, profile);
      setResources((prev) => ({
        ...prev,
        [resource]: {
          ...prev[resource],
          busy: false,
          message:
            cadence === "off" ? "Schedule disabled" : `Scheduled ${cadence}`,
        },
      }));
      await loadResource(resource);
    } catch (err) {
      setResources((prev) => ({
        ...prev,
        [resource]: {
          ...prev[resource],
          busy: false,
          error: errorMessage(err),
        },
      }));
    }
  }

  return (
    <div className="cloud-backup-container">
      <div className="cloud-backup-header">
        <div>
          <h2 className="settings-header cloud-backup-title">Cloud Backup</h2>
          <p className="memory-subtitle">
            Personal memory and local soul backups are handled through Hermes
            Agent Bridge.
          </p>
        </div>
        <button
          className="btn btn-secondary btn-sm"
          onClick={() =>
            void Promise.all(RESOURCES.map((item) => loadResource(item.key)))
          }
        >
          <Refresh size={14} />
          Refresh
        </button>
      </div>

      {summary && (
        <div className="cloud-backup-summary">
          <div>
            <span className="cloud-backup-label">Status</span>
            <strong>{summary.enabled ? "Configured" : "Not configured"}</strong>
          </div>
          <div>
            <span className="cloud-backup-label">Endpoint</span>
            <strong>{summary.endpoint || "-"}</strong>
          </div>
          <div>
            <span className="cloud-backup-label">Bucket</span>
            <strong>{summary.bucket || "-"}</strong>
          </div>
          <div>
            <span className="cloud-backup-label">Prefix</span>
            <strong>{summary.prefix || "-"}</strong>
          </div>
        </div>
      )}

      <div className="cloud-backup-grid">
        {RESOURCES.map((item) => {
          const state = resources[item.key];
          const lastKey = lastKeyFor(item.key, state.status);
          const history = state.status?.history ?? [];
          return (
            <section
              className="cloud-backup-card"
              data-testid={`cloud-backup-${item.key}`}
              key={item.key}
            >
              <div className="cloud-backup-card-head">
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                </div>
                <span className="cloud-backup-cadence">
                  {state.loading ? "Loading" : state.cadence}
                </span>
              </div>

              {state.error && (
                <div className="memory-error cloud-backup-error">
                  {state.error}
                </div>
              )}
              {state.message && (
                <div className="cloud-backup-message">{state.message}</div>
              )}

              <div className="cloud-backup-actions">
                <button
                  className="btn btn-primary btn-sm"
                  data-testid="cloud-backup-run"
                  disabled={state.busy || state.loading}
                  onClick={() => void runBackup(item.key)}
                >
                  <Download size={14} />
                  Back Up Now
                </button>
                <select
                  className="settings-select cloud-backup-select"
                  data-testid="cloud-backup-cadence"
                  value={state.cadence}
                  disabled={state.busy}
                  onChange={(event) => {
                    const cadence = event.target.value as CloudBackupCadence;
                    setResources((prev) => ({
                      ...prev,
                      [item.key]: { ...prev[item.key], cadence },
                    }));
                  }}
                >
                  {CADENCES.map((cadence) => (
                    <option key={cadence} value={cadence}>
                      {cadence}
                    </option>
                  ))}
                </select>
                <button
                  className="btn btn-secondary btn-sm"
                  data-testid="cloud-backup-schedule"
                  disabled={state.busy}
                  onClick={() => void saveSchedule(item.key)}
                >
                  <Timer size={14} />
                  Schedule
                </button>
              </div>

              <div className="cloud-backup-last">
                <span>Last backup</span>
                <code>{lastKey || "-"}</code>
              </div>

              <div className="cloud-backup-history">
                <span className="cloud-backup-label">History</span>
                {history.length === 0 ? (
                  <p>No backup objects reported.</p>
                ) : (
                  history.slice(0, 5).map((object) => (
                    <div className="cloud-backup-object" key={object.key}>
                      <code>{object.key}</code>
                      <span>
                        {[formatBytes(object.size), object.last_modified]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export default CloudBackup;
