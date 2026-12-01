import axios from 'axios';
import { API_CONFIG } from '../config/api';

const api = axios.create({
  baseURL: API_CONFIG.BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor para agregar el token automáticamente
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export interface WorkingHoursDay {
  open: string;
  close: string;
}

export interface WorkingHours {
  monday: WorkingHoursDay;
  tuesday: WorkingHoursDay;
  wednesday: WorkingHoursDay;
  thursday: WorkingHoursDay;
  friday: WorkingHoursDay;
  saturday: WorkingHoursDay;
  sunday: WorkingHoursDay;
}

export interface ProfileData {
  description: string;
  address: string;
  workingHours: WorkingHours;
  images?: string[];
}

export interface ProfessionalProfileData {
  description?: string;
  address?: string;
  workingHours?: WorkingHours;
  images?: string[];
  avatarUrl?: string;
  profileImage?: string;
  isProfileComplete?: boolean;
}

export interface ProfileResponse {
  success: boolean;
  message: string;
  profile?: ProfessionalProfileData;
}

interface ProfileEndpointData extends ProfessionalProfileData {
  success?: boolean;
  message?: string;
  profile?: ProfessionalProfileData;
  professional?: ProfessionalProfileData;
}

interface ProfileEndpointResponse extends ProfileEndpointData {
  data?: ProfileEndpointData;
}

const normalizeProfileResponse = (
  data: ProfileEndpointResponse,
  defaultMessage = "Perfil obtenido exitosamente",
): ProfileResponse => {
  const payload = data.data ?? data;
  return {
    success: data.success !== false && payload.success !== false,
    message: data.message ?? payload.message ?? defaultMessage,
    profile:
      data.profile ??
      data.professional ??
      payload.profile ??
      payload.professional ??
      payload,
  };
};

class ProfileService {
  /**
   * Actualiza el avatar del usuario autenticado.
   */
  async updateAvatar(
    userType: "user" | "professional" | "profesional",
    imageData: string,
  ): Promise<unknown> {
    const isProfessional =
      userType === "professional" || userType === "profesional";
    const endpoint = isProfessional
      ? "/professionals/profile"
      : "/users/profile";
    const response = await api.patch(endpoint, { profileImage: imageData });
    return response.data;
  }

  /**
   * Reemplaza la galería de imágenes del perfil profesional.
   */
  async updateProfileImages(images: string[]): Promise<ProfileResponse> {
    const response = await api.patch<ProfileEndpointResponse>(
      "/professionals/profile",
      { images },
    );
    return normalizeProfileResponse(
      response.data,
      "Galería actualizada exitosamente",
    );
  }

  /**
   * Obtiene el perfil del profesional logueado
   */
  async getProfile(): Promise<ProfileResponse> {
    try {
      const response = await api.get<ProfileEndpointResponse>(
        "/professionals/profile",
      );
      return normalizeProfileResponse(response.data);
    } catch (error: any) {
      console.error('Error al obtener perfil:', error);
      return {
        success: false,
        message: error.response?.data?.message || 'Error al obtener perfil'
      };
    }
  }

  /**
   * Actualiza el perfil del profesional
   */
  async updateProfile(profileData: ProfileData): Promise<ProfileResponse> {
    try {
      const response = await api.put('/professionals/profile', profileData);
      return {
        success: true,
        message: 'Perfil actualizado exitosamente',
        profile: response.data.profile
      };
    } catch (error: any) {
      console.error('Error al actualizar perfil:', error);
      return {
        success: false,
        message: error.response?.data?.message || 'Error al actualizar perfil'
      };
    }
  }

  /**
   * Sube imágenes del perfil
   */
  async uploadImages(files: FileList): Promise<ProfileResponse> {
    try {
      const formData = new FormData();
      
      // Agregar archivos al FormData
      for (let i = 0; i < files.length; i++) {
        formData.append('images', files[i]);
      }

      const response = await api.post('/professionals/profile/images', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });

      return {
        success: true,
        message: 'Imágenes subidas exitosamente',
        profile: response.data.profile
      };
    } catch (error: any) {
      console.error('Error al subir imágenes:', error);
      return {
        success: false,
        message: error.response?.data?.message || 'Error al subir imágenes'
      };
    }
  }

  /**
   * Verifica si el profesional tiene el perfil completo
   */
  async checkProfileCompletion(): Promise<{ isComplete: boolean; percentage: number }> {
    try {
      const response = await this.getProfile();
      
      if (!response.success || !response.profile) {
        return { isComplete: false, percentage: 0 };
      }

      const profile = response.profile;
      let completedFields = 0;
      const totalFields = 3; // description, address, workingHours

      // Verificar campos completados
      if (profile.description && profile.description.trim().length > 0) completedFields++;
      if (profile.address && profile.address.trim().length > 0) completedFields++;
      if (profile.workingHours) completedFields++;

      const percentage = Math.round((completedFields / totalFields) * 100);
      const isComplete = percentage >= 100;

      return { isComplete, percentage };
    } catch (error) {
      console.error('Error verificando completitud del perfil:', error);
      return { isComplete: false, percentage: 0 };
    }
  }
}

export const profileService = new ProfileService();
export default profileService;