import apiClient from "../../../services/api/apiClient";
import { fileNameFromDisposition } from "../../../utils/fileDownload";

const unwrap = (response) => response?.data?.data ?? response?.data ?? response;
const base = (dashboardType) => `/dashboard/${encodeURIComponent(dashboardType)}`;

/** A generated file: the Blob and the name the server gave it. */
async function downloadFile(url, params, fallbackName) {
  const response = await apiClient.get(url, { params, responseType: "blob" });
  return {
    blob: response.data,
    fileName: fileNameFromDisposition(response.headers?.["content-disposition"], fallbackName),
  };
}

export const dashboardApi = Object.freeze({
  getAvailable: async () => unwrap(await apiClient.get("/dashboard/available")),
  getDashboard: async (dashboardType, filters = {}) =>
    unwrap(await apiClient.get(`/dashboard/${encodeURIComponent(dashboardType)}`, { params: filters })),
  getMetric: async (dashboardType, metricCode, filters = {}) =>
    unwrap(await apiClient.get(
      `/dashboard/${encodeURIComponent(dashboardType)}/metrics/${encodeURIComponent(metricCode)}`,
      { params: filters },
    )),
  getLayout: async (dashboardType) =>
    unwrap(await apiClient.get(`/dashboard/${encodeURIComponent(dashboardType)}/layout`)),
  saveLayout: async (dashboardType, layout) =>
    unwrap(await apiClient.put(`/dashboard/${encodeURIComponent(dashboardType)}/layout`, layout)),
  resetLayout: async (dashboardType) =>
    unwrap(await apiClient.post(`/dashboard/${encodeURIComponent(dashboardType)}/layout/reset`)),
  /** The dashboard's metrics (`filters.widgets`, else the visible ones) as an Excel workbook. */
  exportExcel: (dashboardType, filters = {}) =>
    downloadFile(`${base(dashboardType)}/export/excel`, filters, `${dashboardType}-dashboard.xlsx`),
  /** One metric as an Excel workbook. */
  exportMetricExcel: (dashboardType, metricCode, filters = {}) =>
    downloadFile(
      `${base(dashboardType)}/metrics/${encodeURIComponent(metricCode)}/export/excel`,
      filters,
      `${metricCode}.xlsx`,
    ),
});

export default dashboardApi;
