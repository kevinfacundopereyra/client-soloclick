import { useCallback, useEffect, useState } from "react";
import { authService } from "../services/authService";

type EmergencyToggleProps = {
  initialValue?: boolean;
  professionalId?: string;
  onSuccess?: (enabled: boolean) => void;
  onError?: (message: string) => void;
};

export const EmergencyToggle: React.FC<EmergencyToggleProps> = ({
  initialValue = false,
  professionalId,
  onSuccess,
  onError,
}) => {
  const [enabled, setEnabled] = useState<boolean>(initialValue);
  const [loading, setLoading] = useState<boolean>(false);
  const [resolvedProfessionalId, setResolvedProfessionalId] = useState<
    string | null
  >(professionalId ?? null);

  useEffect(() => {
    const currentUser = authService.getCurrentUser() as {
      _id?: string;
      id?: string;
      sub?: string;
      emergencyAvailable?: boolean;
    } | null;

    const idFromUser =
      currentUser?._id ?? currentUser?.id ?? currentUser?.sub ?? null;

    if (idFromUser) {
      setResolvedProfessionalId(idFromUser);
    }

    if (typeof currentUser?.emergencyAvailable === "boolean") {
      setEnabled(currentUser.emergencyAvailable);
    }
  }, [professionalId]);

  const handleToggle = useCallback(async () => {
    const currentUser = authService.getCurrentUser() as {
      _id?: string;
      id?: string;
      sub?: string;
    } | null;

    const safeProfessionalId =
      resolvedProfessionalId ??
      professionalId ??
      currentUser?._id ??
      currentUser?.id ??
      currentUser?.sub ??
      null;

    const token = authService.getToken();

    if (!safeProfessionalId) {
      const msg = "No se pudo identificar el profesional logueado.";
      onError?.(msg);
      return;
    }

    if (!token) {
      const msg = "No hay sesión activa. Iniciá sesión nuevamente.";
      onError?.(msg);
      return;
    }

    const nextValue = !enabled;
    setEnabled(nextValue);
    setLoading(true);

    try {
      const response = await fetch(
        `${import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000"}/professionals/${safeProfessionalId}/emergency-toggle`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
        },
      );

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(
          `No se pudo actualizar el estado de emergencia: ${response.status} - ${errorText}`,
        );
      }

      onSuccess?.(nextValue);
    } catch (err) {
      setEnabled(!nextValue);
      const msg =
        err instanceof Error
          ? err.message
          : "Error al cambiar el estado de emergencia";
      onError?.(msg);
    } finally {
      setLoading(false);
    }
  }, [enabled, onError, onSuccess, professionalId, resolvedProfessionalId]);

  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div>
        <p className="text-sm font-semibold text-gray-800">
          Estado de emergencia
        </p>
        <p className="text-xs text-gray-500">
          {enabled ? "Activo y visible para clientes" : "Inactivo"}
        </p>
      </div>

      <button
        type="button"
        onClick={handleToggle}
        disabled={loading}
        aria-label="Toggle emergency status"
        className={[
          "relative inline-flex h-7 w-12 items-center rounded-full transition-colors duration-300 focus:outline-none focus:ring-4",
          enabled
            ? "bg-red-500 focus:ring-red-200"
            : "bg-gray-300 focus:ring-gray-200",
          loading ? "cursor-not-allowed opacity-70" : "",
        ].join(" ")}
      >
        <span
          className={[
            "inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition-transform duration-300",
            enabled ? "translate-x-6" : "translate-x-1",
          ].join(" ")}
        />
      </button>
    </div>
  );
};

export default EmergencyToggle;
