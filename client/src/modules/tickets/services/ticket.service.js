import apiClient from "../../../services/api/apiClient";
import { API_CONFIG } from "../../../config/api.config";

import {
  mapTicketsFromApi,
  mapTicketFromApi,
  mapLifecycleFromApi,
  mapCommentsFromApi,
} from "../utils/ticketMappers";
import { fileNameFromDisposition } from "../../../utils/fileDownload";
import { getTicketFields } from "../../../config/ticket.config";

function getErrorMessage(error, fallback) {
  return error?.response?.data?.message ?? error?.message ?? fallback;
}

export const ticketService = {
  async getFields(context) {
    return getTicketFields(context);
  },

  async listTickets(params = {}) {
    const response = await apiClient.get(API_CONFIG.endpoints.tickets, {
      params,
    });

    const responseData = response.data;

    if (Array.isArray(responseData?.data)) {
      return {
        rows: mapTicketsFromApi(responseData.data),
        total: Number(responseData.meta?.total ?? responseData.data.length),
      };
    }

    // Backward compatibility for a direct array response.
    if (Array.isArray(responseData)) {
      return {
        rows: mapTicketsFromApi(responseData),
        total: responseData.length,
      };
    }

    // Backward compatibility for older wrapped payloads.
    const payload = responseData?.data ?? responseData;

    const rows = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.rows)
        ? payload.rows
        : [];

    const total = Number(
      payload?.meta?.total ??
        payload?.total ??
        payload?.totalCount ??
        payload?.count ??
        rows.length,
    );

    return {
      rows: mapTicketsFromApi(rows),
      total,
    };
  },

  async getTicket(ticketId) {
    try {
      const response = await apiClient.get(
        `${API_CONFIG.endpoints.tickets}/${ticketId}`,
      );

      return mapTicketFromApi(response.data?.data ?? response.data);
    } catch (error) {
      if (error.response?.status === 404) {
        return null;
      }

      throw error;
    }
  },

  async createTicket(values) {
    const response = await apiClient.post(API_CONFIG.endpoints.tickets, values);

    return mapTicketFromApi(response.data?.data ?? response.data);
  },

  async updateTicket(ticketId, values) {
    const response = await apiClient.patch(
      `${API_CONFIG.endpoints.tickets}/${ticketId}`,
      values,
    );

    return mapTicketFromApi(response.data?.data ?? response.data);
  },

  async bulkUpdateTickets(payload) {
    const response = await apiClient.patch(
      `${API_CONFIG.endpoints.tickets}/bulk`,
      payload,
    );

    return response.data?.data ?? response.data;
  },

  async addComment(ticketId, body) {
    const response = await apiClient.post(
      `${API_CONFIG.endpoints.tickets}/${ticketId}/comments`,
      { comment: body },
    );

    return response.data?.data ?? null;
  },

  async updateComment(ticketId, commentId, body) {
    const response = await apiClient.patch(
      `${API_CONFIG.endpoints.tickets}/${ticketId}/comments/${commentId}`,
      { comment: body },
    );

    return response.data?.data ?? null;
  },

  async listComments(ticketId) {
    const response = await apiClient.get(
      `${API_CONFIG.endpoints.tickets}/${ticketId}/comments`,
    );

    return mapCommentsFromApi(response.data?.data);
  },

  async listLifecycle(ticketId) {
    const response = await apiClient.get(
      `${API_CONFIG.endpoints.tickets}/${ticketId}/lifecycle`,
    );

    return mapLifecycleFromApi(response.data?.data);
  },

  async listAttachments(ticketId) {
    const response = await apiClient.get(
      `${API_CONFIG.endpoints.tickets}/${ticketId}/attachments`,
    );

    return response.data?.data ?? [];
  },

  async uploadAttachment(ticketId, file, onUploadProgress) {
    if (!(file instanceof File)) {
      throw new TypeError("A valid file is required.");
    }

    const formData = new FormData();
    formData.append("file", file);

    const response = await apiClient.post(
      `${API_CONFIG.endpoints.tickets}/${ticketId}/attachments`,
      formData,
      { onUploadProgress },
    );

    return response.data?.data ?? null;
  },

  async viewAttachment(ticketId, attachmentId) {
    const response = await apiClient.get(
      `${API_CONFIG.endpoints.tickets}/${ticketId}/attachments/${attachmentId}/view`,
      { responseType: "blob" },
    );

    return response.data;
  },

  async downloadAttachment(ticketId, attachmentId) {
    const response = await apiClient.get(
      `${API_CONFIG.endpoints.tickets}/${ticketId}/attachments/${attachmentId}/download`,
      { responseType: "blob" },
    );

    return {
      blob: response.data,
      contentDisposition: response.headers["content-disposition"] ?? "",
    };
  },

  async deleteAttachment(ticketId, attachmentId) {
    const response = await apiClient.delete(
      `${API_CONFIG.endpoints.tickets}/${ticketId}/attachments/${attachmentId}`,
    );

    return response.data;
  },

  async lookupPublicTicketStatus(values) {
    const response = await apiClient.post(
      API_CONFIG.endpoints.public.ticketStatus,
      values,
    );

    return response.data?.data ?? [];
  },

  async exportTickets(payload) {
    const response = await apiClient.post(
      API_CONFIG.endpoints.ticketExport,
      payload,
      {
        responseType: "blob",
        timeout: 0,
        headers: {
          Accept: "text/csv",
        },
      },
    );

    const fallbackFilename = "tickets-export.csv";

    return {
      blob: response.data,
      filename: fileNameFromDisposition(
        response.headers["content-disposition"],
        fallbackFilename,
      ),
    };
  },

  async findTicketsByBillReferenceNo(billReferenceNo) {
    const normalizedReference = String(billReferenceNo ?? "").trim();

    if (!normalizedReference) {
      return [];
    }

    const response = await apiClient.get(
      `${API_CONFIG.endpoints.tickets}/bill-reference/${encodeURIComponent(
        normalizedReference,
      )}`,
    );

    const payload = response.data?.data ?? response.data;

    return Array.isArray(payload) ? payload : [];
  },

  getErrorMessage,
};
