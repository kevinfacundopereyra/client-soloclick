export type EmergencyCoordinates = {
  lat: number;
  lng: number;
};

export type EmergencySearchParams = EmergencyCoordinates & {
  profession: string;
  radius?: number;
};

export type EmergencyProfessional = {
  _id?: string;
  id?: string;
  name: string;
  specialty?: string;
  profession?: string;
  lat: number;
  lng: number;
  distanceKm?: number;
  avatarUrl?: string;
};

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000";

export async function searchEmergencyProfessionals({
  lat,
  lng,
  profession,
  radius = 20000,
}: EmergencySearchParams): Promise<EmergencyProfessional[]> {
  const query = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
    profession: profession.trim(),
    radius: String(radius),
  });

  const response = await fetch(
    `${API_BASE_URL}/professionals/emergency?${query.toString()}`,
    {
      method: "GET",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
      },
    },
  );

  if (response.status === 204 || response.status === 304) {
    return [];
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Error al buscar profesionales de emergencia: ${response.status} - ${errorText}`,
    );
  }

  const responseText = await response.text();

  if (!responseText.trim()) {
    return [];
  }

  const data = JSON.parse(responseText);

  if (Array.isArray(data)) {
    return data as EmergencyProfessional[];
  }

  if (Array.isArray(data?.professionals)) {
    return data.professionals as EmergencyProfessional[];
  }

  if (Array.isArray(data?.data)) {
    return data.data as EmergencyProfessional[];
  }

  return [];
}
