import { useState, useEffect, useRef, useCallback } from "react";
import { Refresh } from "../../assets/icons";
import { useI18n } from "../../components/useI18n";
import type { SoulState } from "../../../../shared/team-bridge";

interface SoulProps {
  profile?: string;
}

function Soul({ profile }: SoulProps): React.JSX.Element {
  const { t } = useI18n();
  const [content, setContent] = useState("");
  const [soulState, setSoulState] = useState<SoulState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [showReset, setShowReset] = useState(false);
  const loaded = useRef(false);
  const skipNextSave = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applySoulState = useCallback((state: SoulState): void => {
    const localContent = state.local_soul?.content ?? "";
    skipNextSave.current = true;
    setSoulState(state);
    setContent(localContent);
  }, []);

  const loadSoul = useCallback(async (): Promise<void> => {
    loaded.current = false;
    setLoading(true);
    setError("");
    try {
      const state = await window.hermesAPI.getSoulState(profile);
      applySoulState(state);
    } catch (err) {
      const text = await window.hermesAPI.readSoul(profile);
      applySoulState({
        mode: "local",
        local_soul: { exists: Boolean(text), content: text },
        team_parent_soul: null,
        effective_soul: { content: text, merge_status: "local" },
        merge: { status: "local" },
        bridge_unavailable: true,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setLoading(false);
      loaded.current = true;
    }
  }, [applySoulState, profile]);

  useEffect(() => {
    loadSoul();
  }, [loadSoul]);

  const saveSoul = useCallback(
    async (text: string) => {
      if (!loaded.current) return;
      setError("");
      try {
        const teamMode = soulState?.mode === "team";
        if (teamMode) {
          await window.hermesAPI.writeLocalSoul(text, profile);
          const refreshed = await window.hermesAPI.getSoulState(profile);
          applySoulState(refreshed);
        } else if (window.hermesAPI.writeLocalSoul) {
          const next = await window.hermesAPI.writeLocalSoul(text, profile);
          applySoulState(next);
        } else {
          await window.hermesAPI.writeSoul(text, profile);
        }
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    },
    [applySoulState, profile, soulState?.mode],
  );

  useEffect(() => {
    if (!loaded.current) return;
    if (skipNextSave.current) {
      skipNextSave.current = false;
      return;
    }
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveSoul(content);
    }, 500);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [content, saveSoul]);

  async function handleReset(): Promise<void> {
    const newContent = await window.hermesAPI.resetSoul(profile);
    loaded.current = false;
    skipNextSave.current = true;
    setContent(newContent);
    setShowReset(false);
    if (soulState?.mode === "team") {
      try {
        await window.hermesAPI.writeLocalSoul(newContent, profile);
        const refreshed = await window.hermesAPI.getSoulState(profile);
        applySoulState(refreshed);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
    setSaved(true);
    setTimeout(() => {
      loaded.current = true;
      setSaved(false);
    }, 2000);
  }

  if (loading) {
    return (
      <div className="soul-container">
        <div className="soul-loading">
          <div className="loading-spinner" />
        </div>
      </div>
    );
  }

  const isTeamMode = soulState?.mode === "team";
  const teamParentContent = soulState?.team_parent_soul?.content ?? "";
  const effectiveContent = soulState?.effective_soul?.content ?? content;
  const mergeStatus =
    soulState?.merge?.status ||
    soulState?.effective_soul?.merge_status ||
    soulState?.mode ||
    "local";

  return (
    <div className="soul-container">
      <div className="soul-header">
        <div>
          <h2 className="soul-title">
            {t("soul.title")}
            {saved && <span className="soul-saved">{t("common.saved")}</span>}
          </h2>
          <p className="soul-subtitle">{t("soul.subtitle")}</p>
        </div>
        <button
          className="btn btn-secondary btn-sm"
          onClick={() => setShowReset(true)}
          title={t("soul.resetTitle")}
        >
          <Refresh size={14} />
          {t("soul.reset")}
        </button>
      </div>

      {error && <div className="memory-error">{error}</div>}

      {showReset && (
        <div className="soul-reset-confirm">
          <span>{t("soul.resetConfirm")}</span>
          <div className="soul-reset-actions">
            <button className="btn btn-primary btn-sm" onClick={handleReset}>
              {t("soul.reset")}
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setShowReset(false)}
            >
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}

      {isTeamMode ? (
        <div className="soul-team-grid">
          <section className="soul-panel">
            <div className="soul-panel-header">
              <h3>{t("soul.teamParentTitle")}</h3>
              <span>{t("soul.readonly")}</span>
            </div>
            <textarea
              className="soul-editor soul-editor-panel"
              value={teamParentContent}
              disabled
              readOnly
              spellCheck={false}
            />
          </section>

          <section className="soul-panel soul-panel-local">
            <div className="soul-panel-header">
              <h3>{t("soul.localTitle")}</h3>
              <span>{saved ? t("common.saved") : t("soul.editable")}</span>
            </div>
            <textarea
              className="soul-editor soul-editor-panel"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={t("soul.placeholder")}
              spellCheck={false}
            />
          </section>

          <section className="soul-panel">
            <div className="soul-panel-header">
              <h3>{t("soul.effectiveTitle")}</h3>
              <span>{mergeStatus}</span>
            </div>
            <textarea
              className="soul-editor soul-editor-panel"
              value={effectiveContent}
              disabled
              readOnly
              spellCheck={false}
            />
          </section>
        </div>
      ) : (
        <textarea
          className="soul-editor"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder={t("soul.placeholder")}
          spellCheck={false}
        />
      )}

      <div className="soul-hint">{t("soul.hint")}</div>
    </div>
  );
}

export default Soul;
