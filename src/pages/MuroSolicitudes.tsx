import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import L from "leaflet";
import {
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import "leaflet-routing-machine";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import {
  acceptProposal,
  addProposal,
  createJobRequest,
  getClientJobRequests,
  getJobRequests,
  updateRequestStatus,
} from "../services/jobRequestsService";
import type {
  JobCategory,
  JobProposal,
  JobRequest,
  JobRequestStatus,
  JobUrgency,
} from "../services/jobRequestsService";
import { authService } from "../services/authService";
import { reviewsService } from "../services/reviewsService";

const categories: JobCategory[] = [
  "Plomería",
  "Electricidad",
  "Servicio Técnico",
  "Barbería",
  "Peluquería",
  "Manicura",
];
const urgencies: JobUrgency[] = ["Baja", "Media", "Alta", "Urgente"];
const MENDOZA_CENTER: [number, number] = [-32.976, -68.786];
const categoryAliases: Record<string, string> = {
  electricista: "electricidad",
  plomero: "plomeria",
  barbero: "barberia",
  peluquero: "peluqueria",
  manicure: "manicura",
  tecnico: "servicio tecnico",
};

// Importar los iconos evita que Leaflet intente resolver sus imágenes por URL en Vite.
// @ts-expect-error Leaflet exposes this private property for default icon URL overrides.
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

interface Coordinates {
  lat: number;
  lng: number;
}

interface RequestToRate {
  request: JobRequest;
  acceptedProposal: JobProposal;
  reviewSubmitted: boolean;
}

interface CurrentUser {
  _id?: string;
  id?: string;
  sub?: string;
  userId?: string;
  email?: string;
  phone?: string;
  telefono?: string;
  name?: string;
  nombre?: string;
  fullName?: string;
  username?: string;
  specialty?: string;
  especialidad?: string;
  userType?: "user" | "professional" | "profesional";
  role?: string;
  locations?: Array<{ latitude?: number; longitude?: number }>;
  user?: CurrentUser;
}

const urgencyStyles: Record<JobUrgency, string> = {
  Baja: "bg-slate-100 text-slate-700",
  Media: "bg-blue-100 text-blue-700",
  Alta: "bg-amber-100 text-amber-800",
  Urgente: "bg-red-100 text-red-700 ring-1 ring-red-200",
};

const statusStyles: Record<JobRequestStatus, string> = {
  ABIERTA: "bg-blue-100 text-blue-700",
  ASIGNADA: "bg-emerald-100 text-emerald-700",
  FINALIZADA: "bg-slate-100 text-slate-600",
};

const getCoordinates = (lat: unknown, lng: unknown): Coordinates | null => {
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return { lat, lng };
};

const getProfessionalOrigin = (
  ...users: Array<CurrentUser | undefined>
): Coordinates => {
  for (const user of users) {
    const location = user?.locations?.[0];
    const coordinates = getCoordinates(location?.latitude, location?.longitude);
    if (coordinates) return coordinates;
  }
  return { lat: MENDOZA_CENTER[0], lng: MENDOZA_CENTER[1] };
};

const normalizeCategory = (category: string) => {
  const normalized = category
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  return categoryAliases[normalized] || normalized;
};

const getApproximateDistanceKm = (start: Coordinates, end: Coordinates) => {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDifference = radians(end.lat - start.lat);
  const longitudeDifference = radians(end.lng - start.lng);
  const haversine =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(start.lat)) *
      Math.cos(radians(end.lat)) *
      Math.sin(longitudeDifference / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
};

const getIdString = (value: unknown): string => {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (value && typeof value === "object") {
    const reference = value as { _id?: unknown; id?: unknown };
    return getIdString(reference._id ?? reference.id);
  }
  return "";
};
const getRequestId = (request: JobRequest) =>
  getIdString(request._id) || getIdString(request.id);
const getReferenceId = (
  reference: JobRequest["clientId"] | JobRequest["client"],
): string => {
  if (typeof reference === "string") return reference;
  return reference?._id || reference?.id || "";
};
const mergeFetchedRequests = (
  existing: JobRequest[],
  fetched: JobRequest[],
): JobRequest[] => {
  const fetchedIds = new Set(
    fetched.map(getRequestId).filter((requestId) => requestId.length > 0),
  );
  const fetchedRequests = new Set(fetched);
  const localOnly = existing.filter((request) => {
    const requestId = getRequestId(request);
    return requestId
      ? !fetchedIds.has(requestId)
      : !fetchedRequests.has(request);
  });
  return [...localOnly, ...fetched];
};
const getProposalId = (proposal: JobProposal) =>
  proposal._id || proposal.id || "";
const getErrorMessage = (error: unknown) => {
  if (axios.isAxiosError<{ message?: string | string[] }>(error)) {
    const message = error.response?.data?.message;
    if (Array.isArray(message)) return message.join(", ");
    if (message) return message;
  }
  return error instanceof Error ? error.message : "Ocurrió un error inesperado.";
};
const formatPrice = (price: number) =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 0,
  }).format(price);

const firstNonEmptyString = (...values: Array<string | undefined>) =>
  values.find((value) => typeof value === "string" && value.trim())?.trim() ||
  "";

const parseProposalPrice = (value: string): number | null => {
  const raw = value.trim().replace(/[$\s]/g, "");
  if (!/^\d+(?:[.,]\d+)*$/.test(raw)) return null;

  const lastDot = raw.lastIndexOf(".");
  const lastComma = raw.lastIndexOf(",");
  let normalized: string;

  if (lastDot !== -1 && lastComma !== -1) {
    const decimalIndex = Math.max(lastDot, lastComma);
    const integerPart = raw.slice(0, decimalIndex).replace(/[.,]/g, "");
    const decimalPart = raw.slice(decimalIndex + 1);
    normalized = `${integerPart}.${decimalPart}`;
  } else {
    const separator = lastDot !== -1 ? "." : lastComma !== -1 ? "," : "";
    if (!separator) {
      normalized = raw;
    } else {
      const groups = raw.split(separator);
      if (groups.length > 2) {
        if (groups.slice(1).some((group) => group.length !== 3)) return null;
        normalized = groups.join("");
      } else if (groups[1].length === 3) {
        normalized = groups.join("");
      } else {
        normalized = `${groups[0]}.${groups[1]}`;
      }
    }
  }

  const price = Number(normalized);
  return Number.isFinite(price) && price > 0 ? price : null;
};

const getProfessionalName = (proposal: JobProposal) => {
  if (proposal.professionalName) return proposal.professionalName;
  if (proposal.professional && typeof proposal.professional === "object") {
    return proposal.professional.name || "Profesional";
  }
  return "Profesional";
};

const getProposalProfessionalId = (proposal: JobProposal) => {
  const proposalProfessionalId = getIdString(proposal.professionalId);
  if (proposalProfessionalId) return proposalProfessionalId;
  if (typeof proposal.professional === "string") return proposal.professional;
  if (proposal.professional && typeof proposal.professional === "object") {
    return getIdString(proposal.professional);
  }
  return "";
};

const getProposalProfessionalName = (proposal: JobProposal) =>
  proposal.professionalName ||
  (proposal.professional && typeof proposal.professional === "object"
    ? proposal.professional.name
    : "") ||
  "";

const getChosenProposal = (request: JobRequest): JobProposal | undefined => {
  const selected = request.acceptedProposal || request.selectedProposal;
  if (selected && typeof selected === "object") return selected;
  if (typeof selected === "string") {
    return request.proposals?.find(
      (proposal) => getProposalId(proposal) === selected,
    );
  }
  return request.proposals?.find(
    (proposal) =>
      proposal.isAccepted ||
      ["accepted", "aceptado", "aceptada", "asignada"].includes(
        proposal.status?.toLowerCase() || "",
      ),
  );
};
const getClientName = (request: JobRequest) => {
  const client =
    typeof request.client === "object" ? request.client : request.clientId;
  return (
    request.clientName ||
    (client && typeof client === "object" ? client.name : "") ||
    "Cliente"
  );
};

const getClientWhatsAppUrl = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";
  const whatsappNumber = digits.startsWith("549") ? digits : `549${digits}`;
  return `https://wa.me/${whatsappNumber}`;
};

function MuroSolicitudes() {
  const navigate = useNavigate();
  const currentUser = authService.getCurrentUser() as CurrentUser | null;
  const nestedUser = currentUser?.user;
  const professionalOrigin = getProfessionalOrigin(
    currentUser ?? undefined,
    nestedUser,
  );
  const isAuthenticated = authService.isAuthenticated() && currentUser !== null;
  const isClient =
    isAuthenticated &&
    (currentUser?.userType === "user" || nestedUser?.userType === "user");
  const currentUserRole = String(
    currentUser?.userType ??
      currentUser?.role ??
      nestedUser?.userType ??
      nestedUser?.role ??
      "",
  )
    .trim()
    .toLowerCase();
  const isProfessional =
    isAuthenticated &&
    (currentUserRole === "professional" || currentUserRole === "profesional");
  const currentUserId =
    firstNonEmptyString(
      currentUser?._id,
      currentUser?.id,
      currentUser?.sub,
      nestedUser?._id,
      nestedUser?.id,
      nestedUser?.sub,
      currentUser?.userId,
      nestedUser?.userId,
      currentUser?.email,
      nestedUser?.email,
    );
  const userName = firstNonEmptyString(
    currentUser?.name,
    currentUser?.nombre,
    currentUser?.fullName,
    currentUser?.username,
    nestedUser?.name,
    nestedUser?.nombre,
    nestedUser?.fullName,
    nestedUser?.username,
    currentUser?.email?.split("@")[0],
    nestedUser?.email?.split("@")[0],
  );
  const clientPhone = firstNonEmptyString(
    currentUser?.phone,
    currentUser?.telefono,
    nestedUser?.phone,
    nestedUser?.telefono,
  );
  const professionalName = userName || "Profesional";
  const professionalId = firstNonEmptyString(
    currentUser?._id,
    currentUser?.id,
    currentUser?.sub,
    nestedUser?._id,
    nestedUser?.id,
    nestedUser?.sub,
  );
  const professionalSpecialty = firstNonEmptyString(
    currentUser?.specialty || currentUser?.especialidad,
    nestedUser?.specialty || nestedUser?.especialidad,
  );
  const [clientRequests, setClientRequests] = useState<JobRequest[]>([]);
  const [boardRequests, setBoardRequests] = useState<JobRequest[]>([]);
  const [submittedProposals, setSubmittedProposals] = useState<
    Record<string, JobProposal>
  >({});
  const [loadingClient, setLoadingClient] = useState(false);
  const [loadingBoard, setLoadingBoard] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [proposalRequestId, setProposalRequestId] = useState("");
  const [locationMapRequestId, setLocationMapRequestId] = useState("");
  const [locationError, setLocationError] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [requestToRate, setRequestToRate] = useState<RequestToRate | null>(null);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [showClientHistory, setShowClientHistory] = useState(false);
  const [showProfessionalHistory, setShowProfessionalHistory] = useState(false);
  const [collapsedRequestCards, setCollapsedRequestCards] = useState<
    Record<string, boolean>
  >({});
  const [urgencyFilter, setUrgencyFilter] = useState<JobUrgency | "">("");
  const [newRequest, setNewRequest] = useState({
    title: "",
    category: "Plomería" as JobCategory,
    location: "",
    clientPhone,
    lat: null as number | null,
    lng: null as number | null,
    urgency: "Media" as JobUrgency,
    budget: "",
    description: "",
  });
  const [proposal, setProposal] = useState({ price: "", message: "" });

  const loadClientRequests = useCallback(async () => {
    if (!currentUserId) return;
    setLoadingClient(true);
    try {
      let requests = await getClientJobRequests(currentUserId);
      if (requests.length === 0) {
        requests = (await getJobRequests()).filter(
          (request) =>
            getReferenceId(request.clientId) === currentUserId ||
            getReferenceId(request.client) === currentUserId ||
            (!!userName && request.clientName === userName),
        );
      }
      setClientRequests((existing) =>
        mergeFetchedRequests(existing, requests),
      );
    } catch (loadError) {
      setError(getErrorMessage(loadError));
    } finally {
      setLoadingClient(false);
    }
  }, [currentUserId, userName]);

  const loadBoardRequests = useCallback(async () => {
    setLoadingBoard(true);
    try {
      setBoardRequests(await getJobRequests());
    } catch (loadError) {
      setError(getErrorMessage(loadError));
    } finally {
      setLoadingBoard(false);
    }
  }, []);

  useEffect(() => {
    if (isClient) void loadClientRequests();
    if (isProfessional) void loadBoardRequests();
  }, [isClient, isProfessional, loadBoardRequests, loadClientRequests]);

  const specialtyRequests = useMemo(
    () =>
      boardRequests.filter(
        (request) =>
          request.status === "ABIERTA" &&
          !!professionalSpecialty &&
          normalizeCategory(request.category) ===
            normalizeCategory(professionalSpecialty),
      ),
    [boardRequests, professionalSpecialty],
  );
  const filteredRequests = useMemo(
    () =>
      specialtyRequests.filter(
        (request) => !urgencyFilter || request.urgency === urgencyFilter,
      ),
    [specialtyRequests, urgencyFilter],
  );
  const assignedRequests = useMemo(
    () =>
      boardRequests.filter((request) => {
        if (request.status !== "ASIGNADA" && request.status !== "FINALIZADA") {
          return false;
        }
        const acceptedProposal = getChosenProposal(request);
        if (!acceptedProposal) return false;
        return (
          (!!professionalId &&
            getProposalProfessionalId(acceptedProposal) === professionalId) ||
          (!!professionalName &&
            getProposalProfessionalName(acceptedProposal).trim().toLowerCase() ===
              professionalName.trim().toLowerCase())
        );
      }),
    [boardRequests, professionalId, professionalName],
  );
  const activeClientRequests = useMemo(
    () =>
      clientRequests.filter(
        (request) =>
          request.status === "ABIERTA" || request.status === "ASIGNADA",
      ),
    [clientRequests],
  );
  const finalizedClientRequests = useMemo(
    () => clientRequests.filter((request) => request.status === "FINALIZADA"),
    [clientRequests],
  );
  const activeAssignedRequests = useMemo(
    () => assignedRequests.filter((request) => request.status === "ASIGNADA"),
    [assignedRequests],
  );
  const finalizedAssignedRequests = useMemo(
    () => assignedRequests.filter((request) => request.status === "FINALIZADA"),
    [assignedRequests],
  );

  const toggleRequestCard = (requestId: string) => {
    setCollapsedRequestCards((current) => ({
      ...current,
      [requestId]: !current[requestId],
    }));
  };

  const runAction = async (
    actionKey: string,
    action: () => Promise<void>,
    successMessage: string,
  ) => {
    setBusyAction(actionKey);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(successMessage);
    } catch (actionError) {
      setError(getErrorMessage(actionError));
    } finally {
      setBusyAction("");
    }
  };

  const handleCreateRequest = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!currentUserId) {
      setError("Iniciá sesión como cliente para publicar una solicitud.");
      return;
    }
    void runAction(
      "create",
      async () => {
        const { lat, lng, ...requestData } = newRequest;
        const createdRequest = await createJobRequest({
          ...requestData,
          lat: lat ?? undefined,
          lng: lng ?? undefined,
          budget: newRequest.budget ? Number(newRequest.budget) : undefined,
          clientId: currentUserId,
        });
        const createdRequestId = getRequestId(createdRequest);
        setClientRequests((existing) => [
          createdRequest,
          ...existing.filter(
            (request) =>
              !createdRequestId || getRequestId(request) !== createdRequestId,
          ),
        ]);
        setNewRequest({
          title: "",
          category: "Plomería",
          location: "",
          clientPhone,
          lat: null,
          lng: null,
          urgency: "Media",
          budget: "",
          description: "",
        });
        setLocationError("");
        setShowCreateForm(false);
        await loadClientRequests();
      },
      "¡Solicitud publicada! Ya está visible para los profesionales.",
    );
  };

  const handleUseCurrentLocation = () => {
    setLocationError("");
    if (!navigator.geolocation) {
      setLocationError("Tu navegador no permite obtener la ubicación actual.");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setNewRequest((request) => ({
          ...request,
          lat: coords.latitude,
          lng: coords.longitude,
        }));
      },
      (geolocationError) => {
        setLocationError(
          geolocationError.code === geolocationError.PERMISSION_DENIED
            ? "Permiso de ubicación denegado. Podés elegir el punto manualmente en el mapa."
            : "No se pudo obtener tu ubicación. Podés elegir el punto manualmente en el mapa.",
        );
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleSendProposal = (
    event: FormEvent<HTMLFormElement>,
    requestId: string,
  ) => {
    event.preventDefault();
    if (!professionalId) {
      setError("Iniciá sesión como profesional para enviar un presupuesto.");
      return;
    }
    const price = parseProposalPrice(proposal.price);
    if (price === null) {
      setError("Ingresá un precio válido mayor a cero.");
      return;
    }
    void runAction(
      `proposal-${requestId}`,
      async () => {
        await addProposal(requestId, {
          price,
          message: proposal.message,
          professionalId,
          professionalName,
          professionalSpecialty,
        });
        setSubmittedProposals((existing) => ({
          ...existing,
          [requestId]: {
            price,
            message: proposal.message,
            professionalId,
            professionalName,
            status: "PENDIENTE",
          },
        }));
        setProposal({ price: "", message: "" });
        setProposalRequestId("");
        await loadBoardRequests();
      },
      "¡Presupuesto enviado correctamente!",
    );
  };

  const handleAcceptProposal = (requestId: string, proposalId: string) => {
    void runAction(
      `accept-${requestId}`,
      async () => {
        await acceptProposal(requestId, proposalId);
        await loadClientRequests();
      },
      "Presupuesto aceptado. La solicitud quedó asignada.",
    );
  };

  const handleFinishRequest = (
    request: JobRequest,
    acceptedProposal: JobProposal,
  ) => {
    const requestId = getRequestId(request);
    const acceptedProfessionalId =
      getProposalProfessionalId(acceptedProposal);
    if (!requestId || !acceptedProfessionalId) {
      setError("No se pudieron identificar la solicitud y el profesional elegido.");
      return;
    }

    setError("");
    setNotice("");
    setReviewError("");
    setReviewRating(0);
    setReviewComment("");
    setRequestToRate({ request, acceptedProposal, reviewSubmitted: false });
  };

  const continueToCheckout = async (submitReview: boolean) => {
    if (!requestToRate) return;

    const { request, acceptedProposal } = requestToRate;
    const requestId = getRequestId(request);
    const acceptedProfessionalId =
      getProposalProfessionalId(acceptedProposal);
    if (!requestId || !acceptedProfessionalId) {
      setReviewError(
        "No se pudieron identificar la solicitud y el profesional elegido.",
      );
      return;
    }

    setBusyAction(`finish-${requestId}`);
    setReviewError("");
    setError("");
    try {
      if (submitReview && !requestToRate.reviewSubmitted) {
        if (!currentUserId) {
          throw new Error("No se pudo identificar al cliente para guardar la reseña.");
        }
        await reviewsService.submitReview({
          professionalId: acceptedProfessionalId,
          rating: reviewRating,
          comment: reviewComment.trim(),
          clientId: currentUserId,
          clientName: userName || "Cliente",
        });
        setRequestToRate((current) =>
          current ? { ...current, reviewSubmitted: true } : current,
        );
      }

      await updateRequestStatus(requestId, "FINALIZADA");
      const now = new Date();
      const serviceDate = new Date(
        now.getTime() - now.getTimezoneOffset() * 60_000,
      )
        .toISOString()
        .slice(0, 10);
      const checkoutData = {
        requestId,
        professionalId: acceptedProfessionalId,
        professionalName: getProfessionalName(acceptedProposal),
        serviceName: request.title,
        price: Number(acceptedProposal.price),
        location: request.location,
        description: request.description,
        clientId: currentUserId,
        serviceDate,
      };
      localStorage.setItem(
        "jobRequestCheckoutData",
        JSON.stringify(checkoutData),
      );
      navigate(
        `/reservar/confirmar/${encodeURIComponent(requestId)}?origen=solicitud`,
        { state: { jobRequestCheckout: checkoutData } },
      );
      setRequestToRate(null);
    } catch (actionError) {
      setReviewError(getErrorMessage(actionError));
    } finally {
      setBusyAction("");
    }
  };

  const renderClientRequestCard = (request: JobRequest) => {
    const requestId = getRequestId(request);
    const chosenProposal = getChosenProposal(request);
    const isCollapsed = !!collapsedRequestCards[requestId];

    return (
      <article
        key={requestId}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="min-w-0">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${statusStyles[request.status]}`}>
                {request.status}
              </span>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                {request.category}
              </span>
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${urgencyStyles[request.urgency]}`}>
                {request.urgency}
              </span>
            </div>
            <h3 className="text-xl font-extrabold text-slate-900">
              {request.title}
            </h3>
          </div>
          <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
            <div className="text-left sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                {chosenProposal ? "Monto acordado" : "Presupuesto estimado"}
              </p>
              <p className="mt-1 font-bold text-slate-800">
                {chosenProposal
                  ? formatPrice(chosenProposal.price)
                  : request.budget
                    ? formatPrice(request.budget)
                    : "A convenir"}
              </p>
            </div>
            <button
              type="button"
              aria-expanded={!isCollapsed}
              onClick={() => toggleRequestCard(requestId)}
              className="rounded-lg px-3 py-2 text-sm font-bold text-violet-700 hover:bg-violet-50"
            >
              {isCollapsed ? "Expandir" : "Minimizar"}
            </button>
          </div>
        </div>

        {!isCollapsed && (
          <>
            <p className="mt-1 text-sm text-slate-500">{request.location}</p>
            <p className="mt-4 whitespace-pre-line text-sm leading-6 text-slate-600">
              {request.description}
            </p>

            {request.status === "ASIGNADA" && chosenProposal && (
              <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                  Profesional elegido
                </p>
                <div className="mt-2 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <p className="font-bold text-emerald-950">
                      {getProfessionalName(chosenProposal)}
                    </p>
                    <p className="mt-1 text-sm text-emerald-800">
                      {chosenProposal.message}
                    </p>
                  </div>
                  <p className="text-lg font-black text-emerald-800">
                    {formatPrice(chosenProposal.price)}
                  </p>
                </div>
                <button
                  disabled={busyAction === `finish-${requestId}`}
                  onClick={() => handleFinishRequest(request, chosenProposal)}
                  className="mt-4 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {busyAction === `finish-${requestId}`
                    ? "Preparando pago..."
                    : "Finalizar y Pagar"}
                </button>
              </div>
            )}

            <div className="mt-6 border-t border-slate-100 pt-5">
              <h4 className="font-bold text-slate-900">
                Presupuestos Recibidos ({request.proposals?.length || 0})
              </h4>
              {request.proposals?.length ? (
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  {request.proposals.map((item, index) => {
                    const proposalId = getProposalId(item);
                    const chosenProposalId = chosenProposal
                      ? getProposalId(chosenProposal)
                      : "";
                    const isChosen =
                      chosenProposal === item ||
                      (!!proposalId && proposalId === chosenProposalId);
                    return (
                      <div
                        key={proposalId || index}
                        className={`rounded-xl border p-4 ${isChosen ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-slate-50"}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-bold text-slate-900">
                              {getProfessionalName(item)}
                            </p>
                            <p className="mt-1 text-sm leading-5 text-slate-600">
                              {item.message}
                            </p>
                          </div>
                          <p className="shrink-0 font-extrabold text-violet-700">
                            {formatPrice(item.price)}
                          </p>
                        </div>
                        {request.status === "ABIERTA" && proposalId && (
                          <button
                            disabled={busyAction === `accept-${requestId}`}
                            onClick={() => handleAcceptProposal(requestId, proposalId)}
                            className="mt-4 rounded-lg bg-violet-700 px-4 py-2 text-sm font-bold text-white hover:bg-violet-800 disabled:opacity-60"
                          >
                            {busyAction === `accept-${requestId}`
                              ? "Aceptando..."
                              : "Aceptar Presupuesto"}
                          </button>
                        )}
                        {isChosen && (
                          <span className="mt-3 inline-block text-xs font-bold text-emerald-700">
                            Presupuesto aceptado
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-2 text-sm text-slate-500">
                  Aún no recibiste presupuestos.
                </p>
              )}
            </div>
          </>
        )}
      </article>
    );
  };

  const renderProfessionalRequestCard = (request: JobRequest) => {
    const acceptedProposal = getChosenProposal(request);
    if (!acceptedProposal) return null;

    const requestId = getRequestId(request);
    const isCollapsed = !!collapsedRequestCards[requestId];
    const clientPhone = request.clientPhone?.trim();
    const whatsappUrl = clientPhone ? getClientWhatsAppUrl(clientPhone) : "";
    const requestCoordinates = getCoordinates(request.lat, request.lng);

    return (
      <article
        key={requestId}
        className="overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm"
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="min-w-0">
            <h3 className="text-lg font-extrabold text-slate-900">
              {request.title}
            </h3>
            <span className={`mt-2 inline-block rounded-full px-3 py-1 text-xs font-bold ${statusStyles[request.status]}`}>
              {request.status}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="text-sm font-black text-emerald-700">
              {formatPrice(acceptedProposal.price)}
            </span>
            <button
              type="button"
              aria-expanded={!isCollapsed}
              onClick={() => toggleRequestCard(requestId)}
              className="rounded-lg px-3 py-2 text-sm font-bold text-violet-700 hover:bg-violet-50"
            >
              {isCollapsed ? "Expandir" : "Minimizar"}
            </button>
          </div>
        </div>
        {!isCollapsed && (
          <>
            <div
              className={`px-5 py-3 text-sm font-extrabold text-white ${
                request.status === "ASIGNADA"
                  ? "bg-emerald-600"
                  : "bg-slate-500"
              }`}
            >
              {request.status === "ASIGNADA"
                ? "¡Presupuesto aceptado! El cliente te espera"
                : "Trabajo finalizado"}
            </div>
            <div className="p-5">
              <p className="text-sm font-semibold text-slate-600">
                Cliente: {getClientName(request)}
              </p>
              {clientPhone && (
                <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                  <span className="text-slate-600">Teléfono: {clientPhone}</span>
                  {whatsappUrl && (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-bold text-emerald-700 hover:text-emerald-900"
                    >
                      Contactar por WhatsApp
                    </a>
                  )}
                </div>
              )}
              <p className="mt-3 text-sm text-slate-600">
                📍 {request.location}
              </p>
              <p className="mt-3 whitespace-pre-line text-sm leading-6 text-slate-600">
                {request.description}
              </p>
              {requestCoordinates && (
                <AssignedJobRouteMap
                  origin={professionalOrigin}
                  destination={requestCoordinates}
                />
              )}
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
                <span className="text-sm font-semibold text-slate-500">
                  Monto acordado
                </span>
                <span className="text-lg font-black text-emerald-700">
                  {formatPrice(acceptedProposal.price)}
                </span>
              </div>
            </div>
          </>
        )}
      </article>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <button
            onClick={() => navigate("/")}
            className="text-2xl font-black tracking-tight text-violet-700"
          >
            soloclick
          </button>
          <div className="flex items-center gap-3">
            {currentUser ? (
              <span className="hidden text-sm text-slate-600 sm:inline">
                Hola, {userName || "Usuario"}
              </span>
            ) : (
              <button
                onClick={() => navigate("/signin")}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold hover:bg-slate-50"
              >
                Iniciar sesión
              </button>
            )}
            <button
              onClick={() => navigate("/")}
              className="rounded-xl bg-violet-50 px-4 py-2 text-sm font-semibold text-violet-700 hover:bg-violet-100"
            >
              Inicio
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-violet-700 via-violet-600 to-indigo-600 px-6 py-8 text-white shadow-xl sm:px-10 sm:py-10">
          <div className="relative z-10 max-w-2xl">
            <p className="mb-3 text-sm font-bold uppercase tracking-[0.18em] text-violet-200">
              {isProfessional
                ? "Oportunidades en tu zona"
                : "Soluciones cerca tuyo"}
            </p>
            <h1 className="text-3xl font-black leading-tight sm:text-4xl">
              {isProfessional
                ? "Encontrá nuevos clientes y enviá tus presupuestos al instante."
                : isClient
                  ? "Resolvé lo que necesitás con profesionales de tu zona."
                  : "Conectá con profesionales y oportunidades cerca tuyo."}
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-violet-100 sm:text-base">
              {isProfessional
                ? "Encontrá trabajos disponibles en tu zona y enviá tu presupuesto directamente."
                : isClient
                  ? "Publicá lo que necesitás en minutos y recibí presupuestos de profesionales verificados en tu zona."
                  : "Iniciá sesión para publicar una necesidad o postularte a trabajos disponibles."}
            </p>
            {!isAuthenticated && (
              <button
                onClick={() => navigate("/signin")}
                className="mt-5 rounded-xl bg-white px-5 py-3 text-sm font-bold text-violet-700 shadow transition hover:bg-violet-50"
              >
                Iniciar sesión
              </button>
            )}
          </div>
          <div className="pointer-events-none absolute -right-10 -top-20 h-72 w-72 rounded-full border-[36px] border-white/10" />
          <div className="pointer-events-none absolute -bottom-36 right-28 h-64 w-64 rounded-full bg-fuchsia-400/20 blur-2xl" />
        </section>

        {isAuthenticated && error && (
          <div role="alert" className="mt-5 flex items-start justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <span>{error}</span>
            <button onClick={() => setError("")} aria-label="Cerrar error">×</button>
          </div>
        )}
        {isAuthenticated && notice && (
          <div role="status" className="mt-5 flex items-start justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <span>{notice}</span>
            <button onClick={() => setNotice("")} aria-label="Cerrar mensaje">×</button>
          </div>
        )}

        {isClient ? (
          <section className="pt-6">
            <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <h2 className="text-2xl font-extrabold text-slate-900">
                  Mis solicitudes
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Seguí el estado y elegí el presupuesto que mejor se adapte.
                </p>
              </div>
              <button
                onClick={() => setShowCreateForm(true)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-700 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-violet-200 transition hover:bg-violet-800"
              >
                <span className="text-lg leading-none">+</span> Publicar Necesidad / Urgencia
              </button>
            </div>

            {!currentUserId ? (
              <EmptyState
                title="Iniciá sesión para ver tus solicitudes"
                message="Podés explorar el muro profesional mientras tanto, o iniciar sesión para publicar una necesidad."
              />
            ) : loadingClient ? (
              <LoadingState />
            ) : clientRequests.length === 0 ? (
              <EmptyState
                title="Todavía no publicaste solicitudes"
                message="Contanos qué necesitás y recibí presupuestos de profesionales de tu zona."
              />
            ) : (
              <>
                {activeClientRequests.length > 0 ? (
                  <div className="grid gap-5">
                    {activeClientRequests.map(renderClientRequestCard)}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-6 text-sm text-slate-500">
                    No tenés solicitudes activas por ahora.
                  </p>
                )}
                {finalizedClientRequests.length > 0 && (
                  <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    <div className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                      <h3 className="font-extrabold text-slate-800">
                        Solicitudes finalizadas y pagadas ({finalizedClientRequests.length})
                      </h3>
                      <button
                        type="button"
                        aria-expanded={showClientHistory}
                        onClick={() =>
                          setShowClientHistory((showing) => !showing)
                        }
                        className="self-start rounded-lg px-3 py-2 text-sm font-bold text-violet-700 hover:bg-violet-50 sm:self-auto"
                      >
                        {showClientHistory ? "Ocultar" : "Ver historial"}
                      </button>
                    </div>
                    {showClientHistory && (
                      <div className="border-t border-slate-100 p-4">
                        <div className="grid gap-5">
                          {finalizedClientRequests.map(renderClientRequestCard)}
                        </div>
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </section>
        ) : isProfessional ? (
          <section className="pt-6">
            <div className="mb-10">
              <div className="mb-4">
                <h2 className="text-2xl font-extrabold text-slate-900">
                  Mis Trabajos Asignados / Presupuestos Aceptados
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Seguimiento de los presupuestos que aceptaron los clientes.
                </p>
              </div>
              {loadingBoard ? (
                <LoadingState />
              ) : assignedRequests.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-6 text-sm text-slate-500">
                  Todavía no tenés presupuestos aceptados.
                </p>
              ) : (
                <>
                  {activeAssignedRequests.length > 0 ? (
                    <div className="grid gap-4 md:grid-cols-2">
                      {activeAssignedRequests.map(renderProfessionalRequestCard)}
                    </div>
                  ) : (
                    <p className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-6 text-sm text-slate-500">
                      No tenés trabajos en curso por ahora.
                    </p>
                  )}
                  {finalizedAssignedRequests.length > 0 && (
                    <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                      <div className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                        <h3 className="font-extrabold text-slate-800">
                          Historial de trabajos finalizados ({finalizedAssignedRequests.length})
                        </h3>
                        <button
                          type="button"
                          aria-expanded={showProfessionalHistory}
                          onClick={() =>
                            setShowProfessionalHistory((showing) => !showing)
                          }
                          className="self-start rounded-lg px-3 py-2 text-sm font-bold text-violet-700 hover:bg-violet-50 sm:self-auto"
                        >
                          {showProfessionalHistory
                            ? "Ocultar historial"
                            : "Mostrar historial"}
                        </button>
                      </div>
                      {showProfessionalHistory && (
                        <div className="border-t border-slate-100 p-4">
                          <div className="grid gap-4 md:grid-cols-2">
                            {finalizedAssignedRequests.map(
                              renderProfessionalRequestCard,
                            )}
                          </div>
                        </div>
                      )}
                    </section>
                  )}
                </>
              )}
            </div>

            <div className="mb-6">
              <h2 className="text-2xl font-extrabold text-slate-900">Trabajos disponibles en tu zona</h2>
              <p className="mt-1 text-sm text-slate-500">Encontrá trabajos activos y enviá tu propuesta directamente.</p>
            </div>
            <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
              <span className="flex-1 rounded-xl bg-violet-50 px-4 py-2.5 text-sm font-bold text-violet-700">
                Mostrando trabajos de: {professionalSpecialty || "tu especialidad"}
              </span>
              <label className="flex flex-1 items-center gap-3 text-sm font-semibold text-slate-600">
                Urgencia
                <select
                  value={urgencyFilter}
                  onChange={(event) => setUrgencyFilter(event.target.value as JobUrgency | "")}
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-violet-500"
                >
                  <option value="">Todas</option>
                  {urgencies.map((urgency) => <option key={urgency}>{urgency}</option>)}
                </select>
              </label>
              <button
                onClick={() => setUrgencyFilter("")}
                className="rounded-xl px-3 py-2.5 text-sm font-bold text-violet-700 hover:bg-violet-50"
              >
                Limpiar urgencia
              </button>
            </div>
            {loadingBoard ? (
              <LoadingState />
            ) : filteredRequests.length === 0 ? (
              <EmptyState
                title={
                  specialtyRequests.length > 0
                    ? "No hay resultados con esos filtros"
                    : `No hay trabajos disponibles de ${professionalSpecialty || "tu especialidad"} por ahora`
                }
                message={
                  specialtyRequests.length > 0
                    ? "Probá cambiar o quitar el filtro de urgencia."
                    : "Cuando se publiquen nuevas solicitudes, las vas a encontrar acá."
                }
              />
            ) : (
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {filteredRequests.map((request) => {
                  const requestId = getRequestId(request);
                  const isUrgent = request.urgency === "Urgente";
                  const requestCoordinates = getCoordinates(
                    request.lat,
                    request.lng,
                  );
                  const sentProposal =
                    submittedProposals[requestId] ||
                    request.proposals?.find(
                      (item) =>
                        getProposalProfessionalId(item) === professionalId,
                    );
                  return (
                    <article key={requestId} className={`flex flex-col rounded-2xl border bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${isUrgent ? "border-red-300 ring-1 ring-red-100" : "border-slate-200"}`}>
                      <div className="flex items-start justify-between gap-3">
                        <span className="rounded-full bg-violet-50 px-3 py-1 text-xs font-bold text-violet-700">{request.category}</span>
                        <span className={`rounded-full px-3 py-1 text-xs font-extrabold ${urgencyStyles[request.urgency]}`}>{isUrgent ? "URGENTE" : request.urgency}</span>
                      </div>
                      <h3 className="mt-4 text-lg font-extrabold text-slate-900">{request.title}</h3>
                      <p className="mt-1 text-sm font-medium text-slate-500">{request.location}</p>
                      {requestCoordinates && (
                        <div className="mt-3">
                          <button
                            type="button"
                            aria-expanded={locationMapRequestId === requestId}
                            onClick={() =>
                              setLocationMapRequestId((current) =>
                                current === requestId ? "" : requestId,
                              )
                            }
                            className="text-sm font-bold text-violet-700 hover:text-violet-900"
                          >
                            🗺️ {locationMapRequestId === requestId
                              ? "Ocultar ubicación en el mapa"
                              : "Ver ubicación en el mapa"}
                          </button>
                          {locationMapRequestId === requestId && (
                            <RequestLocationMap
                              position={requestCoordinates}
                            />
                          )}
                        </div>
                      )}
                      <p className="mt-4 flex-1 whitespace-pre-line text-sm leading-6 text-slate-600">{request.description}</p>
                      <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-sm">
                        <span className="text-slate-500">Presupuesto estimado</span>
                        <span className="font-bold text-slate-800">{request.budget ? formatPrice(request.budget) : "A convenir"}</span>
                      </div>
                      {sentProposal ? (
                        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                          <div className="flex items-center justify-between gap-3">
                            <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                              PROPUESTA ENVIADA
                            </span>
                            <span className="text-sm font-bold text-emerald-800">
                              PENDIENTE
                            </span>
                          </div>
                          <p className="mt-3 text-lg font-extrabold text-emerald-950">
                            {formatPrice(sentProposal.price)}
                          </p>
                        </div>
                      ) : proposalRequestId === requestId ? (
                        <form onSubmit={(event) => handleSendProposal(event, requestId)} className="mt-4 space-y-3 rounded-xl bg-slate-50 p-4">
                          <label className="block text-xs font-bold text-slate-700">
                            Tu precio
                            <input
                              required
                              type="text"
                              inputMode="decimal"
                              value={proposal.price}
                              onChange={(event) => setProposal({ ...proposal, price: event.target.value })}
                              placeholder="$ 150.000"
                              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-violet-500"
                            />
                          </label>
                          <label className="block text-xs font-bold text-slate-700">
                            Mensaje de disponibilidad
                            <textarea
                              required
                              rows={3}
                              value={proposal.message}
                              onChange={(event) => setProposal({ ...proposal, message: event.target.value })}
                              placeholder="Puedo pasar hoy a las 16hs..."
                              className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-violet-500"
                            />
                          </label>
                          <div className="flex gap-2">
                            <button disabled={busyAction === `proposal-${requestId}`} className="flex-1 rounded-lg bg-violet-700 px-3 py-2.5 text-sm font-bold text-white hover:bg-violet-800 disabled:opacity-60">
                              {busyAction === `proposal-${requestId}` ? "Enviando..." : "Enviar presupuesto"}
                            </button>
                            <button type="button" onClick={() => setProposalRequestId("")} className="rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-600">Cancelar</button>
                          </div>
                        </form>
                      ) : (
                        <button
                          onClick={() => {
                            if (!currentUserId) {
                              setError("Iniciá sesión como profesional para enviar un presupuesto.");
                              return;
                            }
                            setProposalRequestId(requestId);
                          }}
                          className="mt-5 w-full rounded-xl bg-violet-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-violet-800"
                        >
                          Enviar Presupuesto
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}
      </main>

      {showCreateForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setShowCreateForm(false);
        }}>
          <div role="dialog" aria-modal="true" aria-labelledby="create-request-title" className="my-auto w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 id="create-request-title" className="text-xl font-extrabold text-slate-900">Publicar una necesidad</h2>
                <p className="mt-1 text-sm text-slate-500">Contanos qué trabajo necesitás resolver.</p>
              </div>
              <button onClick={() => setShowCreateForm(false)} aria-label="Cerrar" className="rounded-lg px-2 text-2xl leading-none text-slate-400 hover:bg-slate-100">×</button>
            </div>
            <form onSubmit={handleCreateRequest} className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-bold text-slate-700 sm:col-span-2">
                Título
                <input required maxLength={100} value={newRequest.title} onChange={(event) => setNewRequest({ ...newRequest, title: event.target.value })} placeholder="Ej. Reparación de pérdida de agua" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-violet-500" />
              </label>
              <label className="text-sm font-bold text-slate-700">
                Categoría
                <select value={newRequest.category} onChange={(event) => setNewRequest({ ...newRequest, category: event.target.value as JobCategory })} className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-normal outline-none focus:border-violet-500">
                  {categories.map((category) => <option key={category}>{category}</option>)}
                </select>
              </label>
              <label className="text-sm font-bold text-slate-700">
                Ubicación / Zona
                <input required value={newRequest.location} onChange={(event) => setNewRequest({ ...newRequest, location: event.target.value })} placeholder="Ej. Palermo, CABA" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-violet-500" />
              </label>
              <div className="sm:col-span-2">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-slate-700">
                    Marcá el domicilio exacto en el mapa
                  </p>
                  <button
                    type="button"
                    onClick={handleUseCurrentLocation}
                    className="rounded-lg border border-violet-200 px-3 py-2 text-sm font-bold text-violet-700 hover:bg-violet-50"
                  >
                    📍 Usar mi ubicación actual
                  </button>
                </div>
                <RequestLocationPicker
                  position={
                    getCoordinates(newRequest.lat, newRequest.lng) ?? undefined
                  }
                  onSelect={(coordinates) => {
                    setNewRequest((request) => ({
                      ...request,
                      lat: coordinates.lat,
                      lng: coordinates.lng,
                    }));
                    setLocationError("");
                  }}
                />
                <p className="mt-2 text-xs text-slate-500">
                  {newRequest.lat !== null && newRequest.lng !== null
                    ? `Coordenadas: ${newRequest.lat.toFixed(5)}, ${newRequest.lng.toFixed(5)}`
                    : "Hacé clic en el mapa para seleccionar el domicilio."}
                </p>
                {locationError && (
                  <p role="alert" className="mt-2 text-sm text-red-600">
                    {locationError}
                  </p>
                )}
              </div>
              <fieldset className="sm:col-span-2">
                <legend className="mb-2 text-sm font-bold text-slate-700">Nivel de urgencia</legend>
                <div className="flex flex-wrap gap-2">
                  {urgencies.map((urgency) => (
                    <button key={urgency} type="button" onClick={() => setNewRequest({ ...newRequest, urgency })} className={`rounded-full px-4 py-2 text-sm font-bold transition ${urgencyStyles[urgency]} ${newRequest.urgency === urgency ? "ring-2 ring-violet-500 ring-offset-2" : "opacity-70 hover:opacity-100"}`}>
                      {urgency}
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="text-sm font-bold text-slate-700">
                Presupuesto estimado <span className="font-normal text-slate-400">(opcional)</span>
                <input type="number" min="0" value={newRequest.budget} onChange={(event) => setNewRequest({ ...newRequest, budget: event.target.value })} placeholder="$ 0" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-violet-500" />
              </label>
              <label className="text-sm font-bold text-slate-700">
                Teléfono de contacto
                <input
                  required
                  type="tel"
                  autoComplete="tel"
                  maxLength={25}
                  value={newRequest.clientPhone}
                  onChange={(event) =>
                    setNewRequest({
                      ...newRequest,
                      clientPhone: event.target.value,
                    })
                  }
                  placeholder="Ej. 2615551234"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-violet-500"
                />
              </label>
              <label className="text-sm font-bold text-slate-700 sm:col-span-2">
                Descripción detallada
                <textarea required rows={4} value={newRequest.description} onChange={(event) => setNewRequest({ ...newRequest, description: event.target.value })} placeholder="Agregá detalles, medidas o cuándo necesitás el trabajo..." className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-violet-500" />
              </label>
              <div className="flex flex-col-reverse gap-3 pt-1 sm:col-span-2 sm:flex-row sm:justify-end">
                <button type="button" onClick={() => setShowCreateForm(false)} className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50">Cancelar</button>
                <button disabled={busyAction === "create"} className="rounded-xl bg-violet-700 px-5 py-3 text-sm font-bold text-white hover:bg-violet-800 disabled:opacity-60">
                  {busyAction === "create" ? "Publicando..." : "Publicar solicitud"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {requestToRate && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="rate-professional-title"
            className="my-auto w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl sm:p-7"
          >
            <h2
              id="rate-professional-title"
              className="text-xl font-extrabold text-slate-900"
            >
              Calificá el trabajo de{" "}
              {getProfessionalName(requestToRate.acceptedProposal)}
            </h2>
            <form
              className="mt-5 space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                if (reviewRating === 0) {
                  setReviewError("Por favor, seleccioná una calificación de estrellas.");
                  return;
                }
                if (reviewComment.trim().length < 10) {
                  setReviewError("Tu comentario debe tener al menos 10 caracteres.");
                  return;
                }
                void continueToCheckout(true);
              }}
            >
              <fieldset>
                <legend className="text-sm font-bold text-slate-700">
                  Tu calificación
                </legend>
                <div className="mt-2 flex gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      aria-label={`${star} ${star === 1 ? "estrella" : "estrellas"}`}
                      aria-pressed={reviewRating === star}
                      onClick={() => {
                        setReviewRating(star);
                        setReviewError("");
                      }}
                      disabled={busyAction.startsWith("finish-")}
                      className={`text-4xl leading-none transition hover:scale-110 disabled:cursor-not-allowed ${
                        star <= reviewRating
                          ? "text-amber-400"
                          : "text-slate-300"
                      }`}
                    >
                      ★
                    </button>
                  ))}
                </div>
              </fieldset>
              <label className="block text-sm font-bold text-slate-700">
                Tu comentario
                <textarea
                  rows={4}
                  value={reviewComment}
                  onChange={(event) => {
                    setReviewComment(event.target.value);
                    setReviewError("");
                  }}
                  placeholder="Contanos tu experiencia con el profesional..."
                  disabled={busyAction.startsWith("finish-")}
                  className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 font-normal outline-none focus:border-violet-500 disabled:bg-slate-50"
                />
              </label>
              {requestToRate.reviewSubmitted && (
                <p className="text-sm font-semibold text-emerald-700">
                  La reseña se guardó. Podés continuar al pago.
                </p>
              )}
              {reviewError && (
                <p role="alert" className="text-sm font-semibold text-red-600">
                  {reviewError}
                </p>
              )}
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={busyAction.startsWith("finish-")}
                  onClick={() => void continueToCheckout(false)}
                  className="rounded-xl px-4 py-3 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
                >
                  Omitir e ir directo al pago
                </button>
                <button
                  type="submit"
                  disabled={busyAction.startsWith("finish-")}
                  className="rounded-xl bg-violet-700 px-5 py-3 text-sm font-bold text-white shadow transition hover:bg-violet-800 disabled:opacity-60"
                >
                  {busyAction.startsWith("finish-")
                    ? "Procesando..."
                    : requestToRate.reviewSubmitted
                      ? "Continuar al pago"
                      : "Enviar calificación y continuar al pago"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function MapCenterUpdater({ position }: { position?: Coordinates }) {
  const map = useMap();
  const lat = position?.lat;
  const lng = position?.lng;

  useEffect(() => {
    if (lat !== undefined && lng !== undefined) map.flyTo([lat, lng], 15);
  }, [map, lat, lng]);

  return null;
}

function MapClickSelector({
  onSelect,
}: {
  onSelect: (coordinates: Coordinates) => void;
}) {
  useMapEvents({
    click({ latlng }) {
      onSelect({ lat: latlng.lat, lng: latlng.lng });
    },
  });

  return null;
}

function RequestLocationPicker({
  position,
  onSelect,
}: {
  position?: Coordinates;
  onSelect: (coordinates: Coordinates) => void;
}) {
  return (
    <MapContainer
      center={position ? [position.lat, position.lng] : MENDOZA_CENTER}
      zoom={position ? 15 : 12}
      scrollWheelZoom
      style={{ height: 220, width: "100%", borderRadius: 12 }}
    >
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution="&copy; OpenStreetMap"
      />
      <MapCenterUpdater position={position} />
      <MapClickSelector onSelect={onSelect} />
      {position && (
        <Marker position={[position.lat, position.lng]}>
          <Popup>Domicilio del trabajo</Popup>
        </Marker>
      )}
    </MapContainer>
  );
}

function RequestLocationMap({ position }: { position: Coordinates }) {
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-slate-200">
      <MapContainer
        center={[position.lat, position.lng]}
        zoom={15}
        scrollWheelZoom={false}
        style={{ height: 220, width: "100%" }}
      >
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution="&copy; OpenStreetMap"
        />
        <Marker position={[position.lat, position.lng]}>
          <Popup>Domicilio del trabajo</Popup>
        </Marker>
      </MapContainer>
    </div>
  );
}

function RoutingMachine({
  origin,
  destination,
  onDistanceFound,
  onRouteError,
}: {
  origin: Coordinates;
  destination: Coordinates;
  onDistanceFound: (distanceMeters: number) => void;
  onRouteError: () => void;
}) {
  const map = useMap();

  useEffect(() => {
    const waypoints = [
      L.latLng(origin.lat, origin.lng),
      L.latLng(destination.lat, destination.lng),
    ];
    const routingControl = L.Routing.control({
      waypoints,
      plan: new L.Routing.Plan(waypoints, {
        addWaypoints: false,
        draggableWaypoints: false,
        createMarker: () => false,
      }),
      routeWhileDragging: false,
      addWaypoints: false,
      fitSelectedRoutes: true,
      show: false,
      lineOptions: {
        styles: [{ color: "#6d28d9", weight: 5, opacity: 0.8 }],
        extendToWaypoints: true,
        missingRouteTolerance: 10,
      },
    });
    const handleRoutesFound = (event: L.Routing.RoutingResultEvent) => {
      const distance = event.routes[0]?.summary?.totalDistance;
      if (typeof distance === "number" && Number.isFinite(distance)) {
        onDistanceFound(distance);
      }
    };

    routingControl.on("routesfound", handleRoutesFound);
    routingControl.on("routingerror", onRouteError);
    routingControl.addTo(map);

    return () => {
      map.removeControl(routingControl);
    };
  }, [
    map,
    origin.lat,
    origin.lng,
    destination.lat,
    destination.lng,
    onDistanceFound,
    onRouteError,
  ]);

  return null;
}

function AssignedJobRouteMap({
  origin,
  destination,
}: {
  origin: Coordinates;
  destination: Coordinates;
}) {
  const [routeDistanceKm, setRouteDistanceKm] = useState<number | null>(null);
  const [routeError, setRouteError] = useState(false);
  const handleDistanceFound = useCallback((distanceMeters: number) => {
    setRouteDistanceKm(distanceMeters / 1000);
    setRouteError(false);
  }, []);
  const handleRouteError = useCallback(() => setRouteError(true), []);
  const approximateDistanceKm = getApproximateDistanceKm(origin, destination);
  const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&travelmode=driving`;

  return (
    <div className="mt-5">
      <h4 className="mb-2 text-sm font-bold text-slate-800">
        Ruta hacia el domicilio
      </h4>
      <div className="overflow-hidden rounded-xl border border-slate-200">
        <MapContainer
          center={[origin.lat, origin.lng]}
          zoom={12}
          scrollWheelZoom={false}
          style={{ height: 220, width: "100%" }}
        >
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution="&copy; OpenStreetMap"
          />
          <Marker position={[origin.lat, origin.lng]}>
            <Popup>Ubicación del profesional</Popup>
          </Marker>
          <Marker position={[destination.lat, destination.lng]}>
            <Popup>Domicilio del trabajo</Popup>
          </Marker>
          <RoutingMachine
            origin={origin}
            destination={destination}
            onDistanceFound={handleDistanceFound}
            onRouteError={handleRouteError}
          />
        </MapContainer>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className={routeError ? "text-amber-700" : "text-slate-600"}>
          {routeDistanceKm !== null
            ? `Distancia estimada por ruta: ${routeDistanceKm.toFixed(1)} km`
            : routeError
              ? `No se pudo calcular la ruta. Distancia aproximada en línea recta: ${approximateDistanceKm.toFixed(1)} km`
              : `Calculando ruta… (aprox. ${approximateDistanceKm.toFixed(1)} km en línea recta)`}
        </p>
        <a
          href={googleMapsUrl}
          target="_blank"
          rel="noreferrer"
          className="font-bold text-violet-700 hover:text-violet-900"
        >
          Abrir en Google Maps
        </a>
      </div>
    </div>
  );
}

function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-violet-50 text-2xl text-violet-700">+</div>
      <h3 className="mt-4 font-extrabold text-slate-900">{title}</h3>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">{message}</p>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="flex items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-12 text-sm font-semibold text-slate-500">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-violet-200 border-t-violet-700" />
      Cargando solicitudes...
    </div>
  );
}

export default MuroSolicitudes;
