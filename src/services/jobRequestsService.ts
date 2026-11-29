import axios from "axios";
import { API_CONFIG } from "../config/api";

const api = axios.create({
  baseURL: API_CONFIG.BASE_URL,
  timeout: API_CONFIG.TIMEOUT,
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export type JobCategory =
  | "Plomería"
  | "Electricidad"
  | "Servicio Técnico"
  | "Barbería"
  | "Peluquería"
  | "Manicura";

export type JobUrgency = "Baja" | "Media" | "Alta" | "Urgente";
export type JobRequestStatus = "ABIERTA" | "ASIGNADA" | "FINALIZADA";

export interface CreateJobRequestData {
  title: string;
  category: JobCategory;
  location: string;
  lat?: number;
  lng?: number;
  urgency: JobUrgency;
  budget?: number;
  description: string;
  clientId: string;
  clientPhone: string;
}

export interface JobRequestFilters {
  category?: JobCategory | "";
  urgency?: JobUrgency | "";
  status?: JobRequestStatus | "";
}

export interface AddProposalData {
  price: number;
  message: string;
  professionalId: string;
  professionalName: string;
  professionalSpecialty: string;
}

export interface JobProposal {
  _id?: string;
  id?: string;
  professionalId?: string | { _id?: string; id?: string };
  price: number;
  message: string;
  status?: string;
  isAccepted?: boolean;
  professional?: string | { _id?: string; id?: string; name?: string };
  professionalName?: string;
}

export interface JobRequestUserReference {
  _id?: string;
  id?: string;
  name?: string;
}

export interface JobRequest {
  _id?: string;
  id?: string;
  title: string;
  category: JobCategory;
  location: string;
  lat?: number;
  lng?: number;
  urgency: JobUrgency;
  budget?: number;
  description: string;
  status: JobRequestStatus;
  client?: string | JobRequestUserReference;
  clientId?: string | JobRequestUserReference;
  clientName?: string;
  clientPhone?: string;
  proposals?: JobProposal[];
  acceptedProposal?: JobProposal | string;
  selectedProposal?: JobProposal | string;
  createdAt?: string;
}

const unwrapRequests = (data: unknown): JobRequest[] => {
  let value = data;
  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.isArray(value)) return value as JobRequest[];
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      const collection = record.jobRequests ?? record.requests ?? record.data;
      if (collection !== undefined) {
        value = collection;
        continue;
      }
    }
    break;
  }
  throw new Error("El servidor devolvió un formato de solicitudes inesperado.");
};

const unwrapRequest = (data: unknown): JobRequest => {
  if (data && typeof data === "object") {
    const record = data as Record<string, unknown>;
    const request = record.jobRequest ?? record.request ?? record.data;
    if (request && typeof request === "object") return request as JobRequest;
  }
  return data as JobRequest;
};

export const createJobRequest = async (
  data: CreateJobRequestData,
): Promise<JobRequest> => {
  const response = await api.post("/job-requests", data);
  return unwrapRequest(response.data);
};

export const getJobRequests = async (
  filters: JobRequestFilters = {},
): Promise<JobRequest[]> => {
  const response = await api.get("/job-requests", { params: filters });
  return unwrapRequests(response.data);
};

export const getClientJobRequests = async (
  clientId: string,
): Promise<JobRequest[]> => {
  const response = await api.get(
    `/job-requests/client/${encodeURIComponent(clientId)}`,
  );
  return unwrapRequests(response.data);
};

export const addProposal = async (
  requestId: string,
  proposalData: AddProposalData,
): Promise<JobRequest> => {
  const response = await api.post(
    `/job-requests/${requestId}/proposals`,
    proposalData,
  );
  return unwrapRequest(response.data);
};

export const acceptProposal = async (
  requestId: string,
  proposalId: string,
): Promise<JobRequest> => {
  const response = await api.patch(
    `/job-requests/${requestId}/accept-proposal/${proposalId}`,
  );
  return unwrapRequest(response.data);
};

export const updateRequestStatus = async (
  requestId: string,
  status: JobRequestStatus,
): Promise<JobRequest> => {
  const response = await api.patch(`/job-requests/${requestId}/status`, {
    status,
  });
  return unwrapRequest(response.data);
};
