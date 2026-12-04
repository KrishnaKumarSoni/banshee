import { t } from "../strings";

/** Disclaimer and dataset attribution, shown on every view after the start screen (Req 1.4). */
export function Footer() {
  return (
    <footer className="footer">
      <p className="footer-disclaimer">
        <span className="footer-flag" aria-hidden="true" />
        {t("disclaimer.short")}
        <span className="footer-sep" aria-hidden="true">
          ·
        </span>
        <span className="footer-scope">{t("disclaimer.scope")}</span>
      </p>
      <p className="footer-attribution">
        {t("attribution.prefix")}{" "}
        <a href={t("attribution.licenseUrl")} target="_blank" rel="noopener noreferrer">
          {t("attribution.licenseLink")}
        </a>
        .{" "}
        <a href={t("attribution.datasetUrl")} target="_blank" rel="noopener noreferrer">
          {t("attribution.datasetLink")}
        </a>
      </p>
    </footer>
  );
}
