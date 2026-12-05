import { authFetch } from "./authFetch";

const API_URL = "http://localhost:3001/api/reports";
const NO_CONNECTION = "Unable to connect to the server.";

function reportUrl(name, filters, format) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  if (format) params.set("format", format);

  const query = params.toString();
  return `${API_URL}/${name}${query ? `?${query}` : ""}`;
}

function errorMessage(data) {
  const message = data.details
    ? Object.values(data.details).join(" ")
    : data.message;
  return message || "Could not load the report.";
}

// `name` is "users", "usage" or "services".
export async function fetchReport(name, filters) {
  try {
    const response = await authFetch(reportUrl(name, filters));
    const data = await response.json();

    if (!response.ok) return { ok: false, message: errorMessage(data) };
    return { ok: true, ...data };
  } catch {
    return { ok: false, message: NO_CONNECTION };
  }
}

// A plain link cannot send the login token, so the file is fetched here and
// then saved from code.
export async function downloadReport(name, filters) {
  try {
    const response = await authFetch(reportUrl(name, filters, "csv"));
    if (!response.ok) {
      return { ok: false, message: errorMessage(await response.json()) };
    }

    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = `queuesmart-${name}-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    return { ok: true };
  } catch {
    return { ok: false, message: NO_CONNECTION };
  }
}
