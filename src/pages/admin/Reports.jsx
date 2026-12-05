import { useEffect, useState } from "react";
import { downloadReport, fetchReport } from "../../data/reportsAPI";
import { fetchServices } from "../../data/servicesApi";
import "./AdminDashboard.css";
import "./QueueManagement.css";
import "./Reports.css";

const TABS = [
  { id: "users", label: "Users and history" },
  { id: "usage", label: "Usage statistics" },
  { id: "services", label: "Service activity" },
];

const NO_FILTERS = { from: "", to: "", serviceId: "" };
const EMPTY_REPORT = { columns: [], rows: [], summary: [] };
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function formatCell(value) {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "string" && ISO_TIME.test(value)) {
    return new Date(value).toLocaleString([], {
      dateStyle: "medium",
      timeStyle: "short",
    });
  }
  return String(value);
}

// Draws whatever columns and rows the server sends, so a new report needs no
// changes to this page.
function ReportTable({ report }) {
  if (report.columns.length === 0) {
    return <p>This report has not been built yet.</p>;
  }

  return (
    <>
      {report.summary.length > 0 && (
        <dl className="report-summary">
          {report.summary.map((item) => (
            <div key={item.label}>
              <dt>{item.label}</dt>
              <dd>{formatCell(item.value)}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              {report.columns.map((column) => (
                <th key={column.key} scope="col">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.rows.length === 0 ? (
              <tr>
                <td colSpan={report.columns.length}>
                  No data for these filters.
                </td>
              </tr>
            ) : (
              report.rows.map((row, index) => (
                <tr key={index}>
                  {report.columns.map((column) => (
                    <td key={column.key}>{formatCell(row[column.key])}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function Reports() {
  const [tab, setTab] = useState("users");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [serviceList, setServiceList] = useState([]);
  const [report, setReport] = useState(EMPTY_REPORT);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);

  // The list of services for the filter dropdown.
  useEffect(() => {
    let ignore = false;

    async function loadServices() {
      const result = await fetchServices();
      if (!ignore && result.ok) setServiceList(result.services);
    }

    loadServices();
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    let ignore = false;

    async function loadReport() {
      const result = await fetchReport(tab, filters);
      if (ignore) return;

      if (result.ok) {
        setReport(result);
        setError("");
      } else {
        setReport(EMPTY_REPORT);
        setError(result.message);
      }
      setLoading(false);
    }

    loadReport();
    return () => {
      ignore = true;
    };
  }, [tab, filters, reloadCount]);

  function startLoading() {
    setLoading(true);
    setDownloadError("");
  }

  function chooseTab(id) {
    if (id === tab) return;
    startLoading();
    setTab(id);
  }

  function changeFilter(event) {
    const { name, value } = event.target;
    startLoading();
    setFilters((current) => ({ ...current, [name]: value }));
  }

  function clearFilters() {
    startLoading();
    setFilters(NO_FILTERS);
  }

  function refresh() {
    startLoading();
    setReloadCount((n) => n + 1);
  }

  async function handleDownload() {
    setDownloading(true);
    setDownloadError("");

    const result = await downloadReport(tab, filters);
    if (!result.ok) setDownloadError(result.message);

    setDownloading(false);
  }

  const message = error || downloadError;

  return (
    <main className="admin-page">
      <header className="admin-header">
        <h1>Reports</h1>
        <p>
          View queue reports and download them as CSV. Date filters apply to the
          day a user joined the queue (UTC).
        </p>
      </header>

      <section className="admin-card">
        <div className="report-tabs" role="group" aria-label="Report type">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={t.id === tab ? "admin-btn primary" : "admin-btn"}
              aria-pressed={t.id === tab}
              onClick={() => chooseTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="qm-toolbar">
          <div className="qm-field report-field">
            <label htmlFor="report-from">From</label>
            <input
              id="report-from"
              name="from"
              type="date"
              value={filters.from}
              onChange={changeFilter}
            />
          </div>

          <div className="qm-field report-field">
            <label htmlFor="report-to">To</label>
            <input
              id="report-to"
              name="to"
              type="date"
              value={filters.to}
              onChange={changeFilter}
            />
          </div>

          <div className="qm-field">
            <label htmlFor="report-service">Service</label>
            <select
              id="report-service"
              name="serviceId"
              value={filters.serviceId}
              onChange={changeFilter}
            >
              <option value="">All services</option>
              {serviceList.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name}
                </option>
              ))}
            </select>
          </div>

          <button type="button" className="admin-btn" onClick={clearFilters}>
            Clear filters
          </button>
          <button type="button" className="admin-btn" onClick={refresh}>
            Refresh
          </button>
          <button
            type="button"
            className="admin-btn primary"
            onClick={handleDownload}
            disabled={loading || downloading || report.rows.length === 0}
          >
            {downloading ? "Downloading..." : "Download CSV"}
          </button>
        </div>

        {message && (
          <p role="alert" className="qm-message qm-error">
            {message}
          </p>
        )}

        {loading ? (
          <p>Loading report...</p>
        ) : (
          !error && <ReportTable report={report} />
        )}
      </section>
    </main>
  );
}
