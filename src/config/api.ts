// Configuración de la API desde variables de entorno
const API_BASE_URL = "https://api-soloclick-wuxn.onrender.com";
export const API_CONFIG = {
  BASE_URL: API_BASE_URL,
  TIMEOUT: 60000, // 60 segundos

  // Endpoints
  ENDPOINTS: {
    PROFESSIONALS: "/professionals",
    APPOINTMENTS: "/appointments",
    USERS: "/users",
    AUTH: "/auth",
  },
};

// Función para obtener la URL completa de un endpoint
export const getApiUrl = (endpoint: string): string => {
  return `${API_CONFIG.BASE_URL}${endpoint}`;
};

export default API_CONFIG;
