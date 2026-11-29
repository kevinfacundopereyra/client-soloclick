import { useCallback, useState } from "react";
import {
  searchEmergencyProfessionals,
  type EmergencyProfessional,
} from "../services/emergencyService";

type EmergencyButtonProps = {
  profession: string;
  onResults?: (professionals: EmergencyProfessional[]) => void;
  onError?: (message: string) => void;
  className?: string;
};

const getGeolocationErrorMessage = (
  geoError: GeolocationPositionError,
): string => {
  if (geoError.code === 1) {
    return "Necesitamos tu ubicación para buscar ayuda cercana. Permití el acceso a la geolocalización en tu navegador.";
  }

  if (geoError.code === 2) {
    return "La ubicación no está disponible en este momento. Intentá nuevamente en unos segundos.";
  }

  if (geoError.code === 3) {
    return "Se agotó el tiempo para obtener tu ubicación. Revisá tu conexión o intentá de nuevo.";
  }

  return "No se pudo acceder a tu ubicación.";
};

export const EmergencyButton: React.FC<EmergencyButtonProps> = ({
  profession,
  onResults,
  onError,
  className = "",
}) => {
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleEmergencySearch = useCallback(async () => {
    if (!profession?.trim()) {
      const msg = "Seleccioná un oficio antes de buscar ayuda";
      setError(msg);
      onError?.(msg);
      return;
    }

    if (!navigator.geolocation) {
      const msg =
        "Tu navegador no admite geolocalización. Probá desde Chrome, Edge o Safari con permisos habilitados.";
      setError(msg);
      onError?.(msg);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const permissionStatus = (
        navigator as Navigator & {
          permissions?: {
            query: (options: { name: string }) => Promise<{ state: string }>;
          };
        }
      ).permissions;

      if (permissionStatus?.query) {
        const permission = await permissionStatus.query({
          name: "geolocation",
        });
        if (permission.state === "denied") {
          const msg =
            "La geolocalización está bloqueada. Habilitá la ubicación para este sitio y volvés a intentar.";
          setError(msg);
          onError?.(msg);
          setLoading(false);
          return;
        }
      }
    } catch {
      // Si el navegador no expone permisos, seguimos con la solicitud normal.
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          const results = await searchEmergencyProfessionals({
            lat: position.coords.latitude,
            lng: position.coords.longitude,
            profession,
          });

          onResults?.(results);

          if (results.length === 0) {
            const msg =
              "No encontramos profesionales cercanos para este rubro en tu zona en este momento.";
            setError(msg);
            onError?.(msg);
            return;
          }

          setError(null);
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : "No se pudo buscar profesionales cercanos";

          setError(msg);
          onError?.(msg);
        } finally {
          setLoading(false);
        }
      },
      (geoError) => {
        const msg = getGeolocationErrorMessage(geoError);
        setError(msg);
        onError?.(msg);
        setLoading(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      },
    );
  }, [profession, onResults, onError]);

  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={handleEmergencySearch}
        disabled={loading}
        className={[
          "relative inline-flex items-center justify-center gap-3 rounded-full",
          "bg-red-600 px-6 py-3 text-base font-bold text-white shadow-lg",
          "transition-all duration-300 hover:scale-[1.02] hover:bg-red-500",
          "focus:outline-none focus:ring-4 focus:ring-red-300 disabled:cursor-not-allowed disabled:opacity-70",
          loading ? "animate-pulse" : "",
          className,
        ].join(" ")}
      >
        <span className="relative flex h-3 w-3 items-center justify-center">
          <span className="absolute h-5 w-5 rounded-full bg-red-300 opacity-75 animate-ping" />
          <span className="relative h-3 w-3 rounded-full bg-white" />
        </span>

        {loading ? "Buscando ayuda..." : "Botón de Emergencia"}
      </button>

      {error && (
        <p className="max-w-sm text-center text-sm text-red-700">{error}</p>
      )}
    </div>
  );
};

export default EmergencyButton;
