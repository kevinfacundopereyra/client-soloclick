import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import authService from "../services/authService"; // ✅ Import correcto
import useFeaturedPayments from "../hooks/useFeaturedPayments";
import paymentMethodsService from "../services/paymentMethodsService";
import profileService from "../services/profileService";
import { compressImageToBase64 } from "../utils/imageUtils";
import { fetchProfessionalById } from "../professionals/services/professionalsService";

export interface User {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  city?: string;
  userType: "user" | "professional" | "profesional";
  specialty?: string;
  avatarUrl?: string;
  profileImage?: string;
  images?: string[];
}

const ProfilePage: React.FC = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [gallerySaving, setGallerySaving] = useState(false);
  const [galleryError, setGalleryError] = useState("");
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [selectedPreviewImage, setSelectedPreviewImage] = useState<string | null>(
    null,
  );
  const { paymentMethods, featuredPayments, isFeatured, toggleFeatured } =
    useFeaturedPayments();

  useEffect(() => {
    // ✅ Usar las funciones correctas del authService
    const userData = authService.getCurrentUser();
    const isAuth = authService.isAuthenticated();

    // LOGS DE DEBUGGING
    console.log("🔍 DEBUGGING ProfilePage:");
    console.log("🔍 isAuthenticated:", isAuth);
    console.log("🔍 userData completo:", userData);
    console.log("🔍 userData.userType:", userData?.userType);
    console.log("🔍 ¿Es professional?:", userData?.userType === "professional");
    console.log("🔍 localStorage user:", localStorage.getItem("user"));
    console.log("🔍 localStorage token:", localStorage.getItem("token"));

    if (!isAuth) {
      console.log("❌ Usuario no autenticado, redirigiendo a login");
      navigate("/login");
      return;
    }

    setUser(userData);
    const userIsProfessional =
      userData?.userType === "professional" ||
      userData?.userType === "profesional";
    if (userIsProfessional) {
      setGalleryImages(userData.images ?? []);
      let isCurrent = true;
      void fetchProfessionalById(userData._id)
        .then((professional) => {
          if (!isCurrent) return;
          const images = Array.isArray(professional.images)
            ? professional.images
            : [];
          const profileImage =
            [professional.profileImage, professional.avatarUrl].find(
              (image): image is string =>
                typeof image === "string" && image.trim().length > 0,
            ) ?? "";
          const updatedUser = authService.updateCurrentUser({
            images,
            profileImage,
            avatarUrl: profileImage,
          });
          setGalleryImages(images);
          setUser(updatedUser as User);
        })
        .catch((error: unknown) => {
          if (!isCurrent) return;
          console.error("Error al sincronizar el perfil profesional:", error);
          setGalleryError(
            error instanceof Error
              ? error.message
              : "No se pudieron cargar las fotos del perfil.",
          );
        });
      return () => {
        isCurrent = false;
      };
    }
  }, [navigate]);

  const handleAvatarChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !user) return;

    setAvatarUploading(true);
    setAvatarError("");
    try {
      const avatarUrl = await compressImageToBase64(file);
      const response = await profileService.updateAvatar(
        user.userType,
        avatarUrl,
      );
      const responseData =
        response && typeof response === "object"
          ? (response as Record<string, unknown>)
          : {};
      if (responseData.success === false) {
        throw new Error(
          typeof responseData.message === "string"
            ? responseData.message
            : "No se pudo actualizar la foto de perfil.",
        );
      }

      const updatedProfile = (
        user.userType === "user"
          ? [responseData.user, responseData.profile, responseData.professional]
          : [
              responseData.professional,
              responseData.profile,
              responseData.user,
            ]
      ).find(
        (value): value is Record<string, unknown> =>
          !!value && typeof value === "object",
      );
      const savedProfileImage =
        [
          updatedProfile?.profileImage,
          responseData.profileImage,
          updatedProfile?.avatarUrl,
          responseData.avatarUrl,
        ].find(
          (value): value is string =>
            typeof value === "string" && value.trim().length > 0,
        ) ?? avatarUrl;
      const updatedUser = authService.updateCurrentUser({
        ...(updatedProfile ?? {}),
        profileImage: savedProfileImage,
        avatarUrl: savedProfileImage,
      });
      setUser(updatedUser as User);
    } catch (uploadError) {
      setAvatarError(
        uploadError instanceof Error
          ? uploadError.message
          : "No se pudo actualizar la foto de perfil.",
      );
    } finally {
      setAvatarUploading(false);
    }
  };

  const saveGalleryImages = async (images: string[]) => {
    const response = await profileService.updateProfileImages(images);
    if (!response.success) {
      throw new Error(response.message || "No se pudo actualizar la galería.");
    }
    const savedImages = response.profile?.images ?? images;
    setGalleryImages(savedImages);
    const updatedUser = authService.updateCurrentUser({ images: savedImages });
    setUser(updatedUser as User);
  };

  const handleGalleryUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files.length) return;

    setGallerySaving(true);
    setGalleryError("");
    try {
      const compressedImages = await Promise.all(
        files.map((file) => compressImageToBase64(file)),
      );
      const currentImages = galleryImages;
      const updatedImages = [...currentImages, ...compressedImages];
      await saveGalleryImages(updatedImages);
    } catch (uploadError) {
      setGalleryError(
        uploadError instanceof Error
          ? uploadError.message
          : "No se pudieron guardar las fotos.",
      );
    } finally {
      setGallerySaving(false);
    }
  };

  const handleGalleryDelete = async (imageIndex: number) => {
    if (gallerySaving) return;
    setGallerySaving(true);
    setGalleryError("");
    try {
      await saveGalleryImages(
        galleryImages.filter((_, index) => index !== imageIndex),
      );
    } catch (updateError) {
      setGalleryError(
        updateError instanceof Error
          ? updateError.message
          : "No se pudo eliminar la foto.",
      );
    } finally {
      setGallerySaving(false);
    }
  };

  const handleLogout = () => {
    authService.logout();
    navigate("/");
  };

  // ✅ Verificar isProfessional con logs adicionales
  const isProfessional =
    user?.userType === "professional" || user?.userType === "profesional";

  // MÁS LOGS para debugging
  /*   console.log("🔍 Variable isProfessional:", isProfessional);
  console.log("🔍 user en render:", user);
  console.log("🔍 user.userType:", user?.userType); */

  if (!user) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
          color: "white",
          fontSize: "1.2rem",
        }}
      >
        Cargando perfil...
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
        padding: "2rem",
      }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "2rem",
          color: "white",
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          <button
            onClick={() => navigate("/")}
            style={{
              background: "rgba(255, 255, 255, 0.2)",
              border: "1px solid rgba(255, 255, 255, 0.3)",
              color: "white",
              padding: "0.5rem 1rem",
              borderRadius: "6px",
              cursor: "pointer",
              marginRight: "1rem",
            }}
          >
            ← Volver
          </button>
          <h1 style={{ color: "white", margin: 0 }}>Mi Perfil</h1>
        </div>

        {/* Botón en esquina superior derecha que redirige al inicio */}
        <button
          onClick={() => navigate("/")}
          style={{
            background: "rgba(255, 255, 255, 0.12)",
            border: "1px solid rgba(255, 255, 255, 0.25)",
            color: "white",
            padding: "0.5rem 1rem",
            borderRadius: "20px",
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          Volver al inicio
        </button>
      </div>

      {/* Profile Card */}
      <div
        style={{
          maxWidth: 600,
          margin: "0 auto",
          padding: "2rem",
          background: "#fff",
          borderRadius: 12,
          boxShadow: "0 4px 20px rgba(0,0,0,0.1)",
        }}
      >
        {/* Avatar and Name */}
        <div style={{ textAlign: "center", marginBottom: "2rem" }}>
          <div
            style={{
              position: "relative",
              width: 120,
              height: 120,
              margin: "0 auto 1rem",
            }}
          >
            {user.profileImage || user.avatarUrl ? (
              <button
                type="button"
                aria-label={`Ampliar foto de perfil de ${user.name}`}
                onClick={() =>
                  setSelectedPreviewImage(user.profileImage || user.avatarUrl || null)
                }
                style={{
                  width: "100%",
                  height: "100%",
                  padding: 0,
                  border: "none",
                  borderRadius: "50%",
                  background: "transparent",
                  cursor: "zoom-in",
                }}
              >
                <img
                  src={user.profileImage || user.avatarUrl}
                  alt={`Foto de perfil de ${user.name}`}
                  style={{
                    width: "100%",
                    height: "100%",
                    borderRadius: "50%",
                    objectFit: "cover",
                    border: "4px solid #667eea",
                  }}
                />
              </button>
            ) : (
              <div
                aria-label={`Iniciales de ${user.name}`}
                style={{
                  width: "100%",
                  height: "100%",
                  borderRadius: "50%",
                  border: "4px solid #667eea",
                  background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
                  color: "white",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "2rem",
                  fontWeight: "bold",
                }}
              >
                {user.name
                  ?.trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part.charAt(0).toUpperCase())
                  .join("") || "U"}
              </div>
            )}
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              style={{ display: "none" }}
            />
            <button
              type="button"
              title="Cambiar foto"
              aria-label="Cambiar foto"
              disabled={avatarUploading}
              onClick={() => avatarInputRef.current?.click()}
              style={{
                position: "absolute",
                right: 0,
                bottom: 0,
                width: 40,
                height: 40,
                border: "2px solid white",
                borderRadius: "50%",
                background: avatarUploading ? "#94a3b8" : "#6d28d9",
                color: "white",
                cursor: avatarUploading ? "wait" : "pointer",
                boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
              }}
            >
              {avatarUploading ? "…" : "📷"}
            </button>
          </div>
          {avatarError && (
            <p role="alert" style={{ color: "#b91c1c", margin: "0 0 1rem" }}>
              {avatarError}
            </p>
          )}
          <div
            style={{ fontSize: "1.8rem", fontWeight: "bold", color: "#2d3748" }}
          >
            {user.name}
          </div>
          <div
            style={{
              color: "#667eea",
              marginBottom: "1rem",
              fontSize: "1.1rem",
              fontWeight: "500",
            }}
          >
            {user.userType === "user"
              ? "Cliente"
              : user.userType === "professional" ||
                  user.userType === "profesional"
              ? "Profesional"
              : `Tipo: ${user.userType}`}
          </div>
        </div>

        {/* User Information */}
        <div style={{ marginBottom: "2rem" }}>
          <div
            style={{
              display: "grid",
              gap: "1rem",
              gridTemplateColumns: "1fr",
            }}
          >
            <div
              style={{
                padding: "1rem",
                background: "#f8f9fa",
                borderRadius: "8px",
                border: "1px solid #e9ecef",
              }}
            >
              <strong style={{ color: "#2d3748" }}>Email:</strong>
              <span style={{ marginLeft: "0.5rem", color: "#4a5568" }}>
                {user.email}
              </span>
            </div>

            <div
              style={{
                padding: "1rem",
                background: "#f8f9fa",
                borderRadius: "8px",
                border: "1px solid #e9ecef",
              }}
            >
              <strong style={{ color: "#2d3748" }}>Tipo de Usuario:</strong>
              <span style={{ marginLeft: "0.5rem", color: "#4a5568" }}>
                {user.userType}
              </span>
            </div>

            {user.phone && (
              <div
                style={{
                  padding: "1rem",
                  background: "#f8f9fa",
                  borderRadius: "8px",
                  border: "1px solid #e9ecef",
                }}
              >
                <strong style={{ color: "#2d3748" }}>Teléfono:</strong>
                <span style={{ marginLeft: "0.5rem", color: "#4a5568" }}>
                  {user.phone}
                </span>
              </div>
            )}

            {user.city && (
              <div
                style={{
                  padding: "1rem",
                  background: "#f8f9fa",
                  borderRadius: "8px",
                  border: "1px solid #e9ecef",
                }}
              >
                <strong style={{ color: "#2d3748" }}>Ciudad:</strong>
                <span style={{ marginLeft: "0.5rem", color: "#4a5568" }}>
                  {user.city}
                </span>
              </div>
            )}

            {user.specialty && (
              <div
                style={{
                  padding: "1rem",
                  background: "#f8f9fa",
                  borderRadius: "8px",
                  border: "1px solid #e9ecef",
                }}
              >
                <strong style={{ color: "#2d3748" }}>Especialidad:</strong>
                <span style={{ marginLeft: "0.5rem", color: "#4a5568" }}>
                  {user.specialty}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* DEBUG INFO - TEMPORAL para ver qué está pasando */}
        {/*         <div
          style={{
            backgroundColor: "#f0f8ff",
            border: "1px solid #4CAF50",
            borderRadius: "8px",
            padding: "1rem",
            marginBottom: "1.5rem",
            fontSize: "0.9rem",
          }}
        >
          <strong>🔍 Debug Info:</strong>
          <br />
          userType: {user.userType}
          <br />
          isProfessional: {isProfessional ? "SÍ" : "NO"}
          <br />
          ¿Debería mostrar botón?: {isProfessional ? "SÍ" : "NO"}
        </div> */}

        {/* Services Management Section - Only for Professionals */}
        {isProfessional && (
          <div
            style={{
              backgroundColor: "#e8f5e8",
              borderRadius: "12px",
              padding: "1.5rem",
              marginBottom: "1.5rem",
              boxShadow: "0 4px 6px rgba(0, 0, 0, 0.1)",
              border: "2px solid #4CAF50",
            }}
          >
            <h3 style={{ margin: "0 0 1rem 0", color: "#2e7d2e" }}>
              ⚙️ Gestión Profesional
            </h3>
            <p
              style={{
                color: "#4a5568",
                marginBottom: "1rem",
                fontSize: "0.9rem",
              }}
            >
              Gestiona tus servicios, precios, citas y pagos
            </p>

            {/* ✅ ACTUALIZAR: Botones en grid de 2x2 */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                gap: "1rem",
              }}
            >
              {/* Gestionar Servicios */}
              <button
                onClick={() => {
                  console.log("🔍 Navegando a /profile/services");
                  navigate("/profile/services");
                }}
                style={{
                  backgroundColor: "#4CAF50",
                  color: "white",
                  border: "none",
                  padding: "12px 16px",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontSize: "14px",
                  fontWeight: "bold",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  transition: "all 0.2s",
                  minHeight: "48px",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "#45a049";
                  e.currentTarget.style.transform = "translateY(-1px)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "#4CAF50";
                  e.currentTarget.style.transform = "translateY(0)";
                }}
              >
                ⚙️ Gestionar Servicios
              </button>

              {/* Ver mi Agenda */}
              <button
                onClick={() => navigate("/dashboard-profesional")}
                style={{
                  backgroundColor: "#10b981",
                  color: "white",
                  border: "none",
                  padding: "12px 16px",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontSize: "14px",
                  fontWeight: "bold",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  transition: "all 0.2s",
                  minHeight: "48px",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "#059669";
                  e.currentTarget.style.transform = "translateY(-1px)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "#10b981";
                  e.currentTarget.style.transform = "translateY(0)";
                }}
              >
                📅 Ver mi Agenda
              </button>

              {/* ✅ NUEVO: Historial de Pagos */}
              <button
                onClick={() => {
                  console.log("🔍 Navegando a /profile/payments");
                  navigate("/profile/payments");
                }}
                style={{
                  backgroundColor: "#f59e0b",
                  color: "white",
                  border: "none",
                  padding: "12px 16px",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontSize: "14px",
                  fontWeight: "bold",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  transition: "all 0.2s",
                  minHeight: "48px",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "#d97706";
                  e.currentTarget.style.transform = "translateY(-1px)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "#f59e0b";
                  e.currentTarget.style.transform = "translateY(0)";
                }}
              >
                💰 Historial de Pagos
              </button>

              {/* ✅ NUEVO: Estadísticas (opcional) */}
              <button
                onClick={() => {
                  console.log("🔍 Navegando a /profile/stats");
                  navigate("/profile/stats");
                }}
                style={{
                  backgroundColor: "#8b5cf6",
                  color: "white",
                  border: "none",
                  padding: "12px 16px",
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontSize: "14px",
                  fontWeight: "bold",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  transition: "all 0.2s",
                  minHeight: "48px",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "#7c3aed";
                  e.currentTarget.style.transform = "translateY(-1px)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "#8b5cf6";
                  e.currentTarget.style.transform = "translateY(0)";
                }}
              >
                📊 Mis Estadísticas
              </button>
            </div>

            {/* ✅ AGREGAR: Resumen rápido de estadísticas */}
            <div
              style={{
                marginTop: "1.5rem",
                padding: "1rem",
                background: "rgba(76, 175, 80, 0.1)",
                borderRadius: "8px",
                border: "1px solid rgba(76, 175, 80, 0.2)",
              }}
            >
              <h4
                style={{
                  margin: "0 0 0.5rem 0",
                  color: "#2e7d2e",
                  fontSize: "0.95rem",
                }}
              >
                📈 Resumen Rápido
              </h4>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
                  gap: "0.75rem",
                  fontSize: "0.85rem",
                  color: "#4a5568",
                }}
              >
                <div style={{ textAlign: "center", padding: "0.5rem" }}>
                  <div
                    style={{
                      fontWeight: "bold",
                      color: "#2e7d2e",
                      fontSize: "1.2rem",
                    }}
                  >
                    12
                  </div>
                  <div>Citas este mes</div>
                </div>
                <div style={{ textAlign: "center", padding: "0.5rem" }}>
                  <div
                    style={{
                      fontWeight: "bold",
                      color: "#f59e0b",
                      fontSize: "1.2rem",
                    }}
                  >
                    $450.000
                  </div>
                  <div>Ingresos mensuales</div>
                </div>
                <div style={{ textAlign: "center", padding: "0.5rem" }}>
                  <div
                    style={{
                      fontWeight: "bold",
                      color: "#8b5cf6",
                      fontSize: "1.2rem",
                    }}
                  >
                    4.8★
                  </div>
                  <div>Calificación</div>
                </div>
                <div style={{ textAlign: "center", padding: "0.5rem" }}>
                  <div
                    style={{
                      fontWeight: "bold",
                      color: "#10b981",
                      fontSize: "1.2rem",
                    }}
                  >
                    95%
                  </div>
                  <div>Puntualidad</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {isProfessional && (
          <section
            style={{
              marginBottom: "1.5rem",
              padding: "1.5rem",
              borderRadius: "12px",
              border: "1px solid #ddd6fe",
              background: "white",
              boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "1rem",
                flexWrap: "wrap",
                marginBottom: "1rem",
              }}
            >
              <div>
                <h3 style={{ margin: 0, color: "#4c1d95" }}>
                  Fotos de mi local y trabajos
                </h3>
                <p style={{ margin: "0.4rem 0 0", color: "#64748b" }}>
                  Estas fotos también se muestran en tu perfil público.
                </p>
              </div>
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={handleGalleryUpload}
                style={{ display: "none" }}
              />
              <button
                type="button"
                disabled={gallerySaving}
                onClick={() => galleryInputRef.current?.click()}
                style={{
                  border: "none",
                  borderRadius: "8px",
                  padding: "0.7rem 1rem",
                  color: "white",
                  background: gallerySaving ? "#94a3b8" : "#6d28d9",
                  fontWeight: 700,
                  cursor: gallerySaving ? "wait" : "pointer",
                }}
              >
                {gallerySaving
                  ? "Guardando..."
                  : "+ Agregar fotos"}
              </button>
            </div>

            {galleryError && (
              <p
                role="alert"
                style={{
                  margin: "0 0 1rem",
                  borderRadius: "8px",
                  padding: "0.75rem",
                  background: "#fef2f2",
                  color: "#b91c1c",
                }}
              >
                {galleryError}
              </p>
            )}

            {galleryImages.length > 0 ? (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))",
                  gap: "0.75rem",
                }}
              >
                {galleryImages.map((image, index) => (
                  <div
                    key={`${index}-${image.slice(0, 20)}`}
                    style={{
                      position: "relative",
                      overflow: "hidden",
                      aspectRatio: "1",
                      borderRadius: "10px",
                      border: "1px solid #e2e8f0",
                      background: "#f1f5f9",
                    }}
                  >
                    <button
                      type="button"
                      aria-label={`Ampliar foto ${index + 1}`}
                      onClick={() => setSelectedPreviewImage(image)}
                      style={{
                        display: "block",
                        width: "100%",
                        height: "100%",
                        padding: 0,
                        border: "none",
                        background: "transparent",
                        cursor: "zoom-in",
                      }}
                    >
                      <img
                        src={image}
                        alt={`Foto del local o trabajo ${index + 1}`}
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                        }}
                      />
                    </button>
                    <button
                      type="button"
                      aria-label={`Eliminar foto ${index + 1}`}
                      title="Eliminar"
                      disabled={gallerySaving}
                      onClick={() => void handleGalleryDelete(index)}
                      style={{
                        position: "absolute",
                        top: "0.5rem",
                        right: "0.5rem",
                        width: "32px",
                        height: "32px",
                        border: "none",
                        borderRadius: "50%",
                        background: "rgba(185, 28, 28, 0.95)",
                        color: "white",
                        fontSize: "1.1rem",
                        cursor: gallerySaving ? "wait" : "pointer",
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p
                style={{
                  margin: 0,
                  border: "1px dashed #cbd5e1",
                  borderRadius: "10px",
                  padding: "1.5rem",
                  color: "#64748b",
                  textAlign: "center",
                }}
              >
                Todavía no agregaste fotos a tu galería.
              </p>
            )}
          </section>
        )}

        {/* Si NO es profesional, mostrar mensaje explicativo */}
        {!isProfessional && (
          <div
            style={{
              backgroundColor: "#f0f8ff",
              borderRadius: "12px",
              padding: "1.5rem",
              marginBottom: "1.5rem",
              border: "1px solid #667eea",
            }}
          >
            <h3 style={{ margin: "0 0 1rem 0", color: "#667eea" }}>
              👤 Perfil de Cliente
            </h3>
            <p style={{ color: "#4a5568", margin: 0 }}>
              Como cliente puedes reservar citas con profesionales y gestionar
              tus favoritos.
            </p>
          </div>
        )}

        {/* Payment Methods Section */}
        <div style={{ marginBottom: "2rem" }}>
          <h3
            style={{
              color: "#2d3748",
              marginBottom: "1rem",
              fontSize: "1.3rem",
              fontWeight: "600",
            }}
          >
            Métodos de Pago
          </h3>

          {/* Featured Payments */}
          {featuredPayments.length > 0 && (
            <div style={{ marginBottom: "1.5rem" }}>
              <h4
                style={{
                  color: "#667eea",
                  marginBottom: "0.75rem",
                  fontSize: "1rem",
                  fontWeight: "500",
                }}
              >
                ⭐ Destacados ({featuredPayments.length}/3)
              </h4>
              <div style={{ display: "grid", gap: "0.75rem" }}>
                {featuredPayments.map((method) => (
                  <div
                    key={method.id}
                    style={{
                      padding: "1rem",
                      background:
                        "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
                      color: "white",
                      borderRadius: "8px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.5rem",
                      }}
                    >
                      <span style={{ fontSize: "1.2rem" }}>
                        {paymentMethodsService.getPaymentIcon(method.type)}
                      </span>
                      <div>
                        <div style={{ fontWeight: "600" }}>{method.name}</div>
                        {method.isDefault && (
                          <div style={{ fontSize: "0.8rem", opacity: 0.8 }}>
                            Por defecto
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => toggleFeatured(method.id)}
                      style={{
                        background: "rgba(255,255,255,0.2)",
                        border: "1px solid rgba(255,255,255,0.3)",
                        color: "white",
                        padding: "0.5rem",
                        borderRadius: "6px",
                        cursor: "pointer",
                        fontSize: "0.9rem",
                      }}
                    >
                      ⭐ Quitar
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* All Payment Methods */}
          <h4
            style={{
              color: "#4a5568",
              marginBottom: "0.75rem",
              fontSize: "1rem",
              fontWeight: "500",
            }}
          >
            Todos los métodos
          </h4>
          <div style={{ display: "grid", gap: "0.75rem" }}>
            {paymentMethods.map((method) => (
              <div
                key={method.id}
                style={{
                  padding: "1rem",
                  background: "#f8f9fa",
                  borderRadius: "8px",
                  border: "1px solid #e9ecef",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                  }}
                >
                  <span style={{ fontSize: "1.2rem" }}>
                    {paymentMethodsService.getPaymentIcon(method.type)}
                  </span>
                  <div>
                    <div style={{ fontWeight: "600", color: "#2d3748" }}>
                      {method.name}
                    </div>
                    {method.isDefault && (
                      <div style={{ fontSize: "0.8rem", color: "#667eea" }}>
                        Por defecto
                      </div>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => toggleFeatured(method.id)}
                  style={{
                    background: isFeatured(method.id)
                      ? "#f59e0b"
                      : "transparent",
                    border: `1px solid ${
                      isFeatured(method.id) ? "#f59e0b" : "#d1d5db"
                    }`,
                    color: isFeatured(method.id) ? "white" : "#4a5568",
                    padding: "0.5rem 0.75rem",
                    borderRadius: "6px",
                    cursor: "pointer",
                    fontSize: "0.9rem",
                    fontWeight: "500",
                  }}
                >
                  {isFeatured(method.id) ? "⭐ Destacado" : "☆ Destacar"}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* ✅ MEJORAR - Botón Mis Reservas con contador */}
        {!isProfessional && (
          <div
            style={{
              background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
              borderRadius: "16px",
              padding: "1.5rem",
              marginBottom: "2rem",
              color: "white",
            }}
          >
            <h3
              style={{
                margin: "0 0 1rem 0",
                fontSize: "1.2rem",
                fontWeight: "600",
              }}
            >
              📅 Mis Citas
            </h3>
            <p
              style={{
                margin: "0 0 1.5rem 0",
                opacity: 0.9,
                fontSize: "0.95rem",
              }}
            >
              Gestiona tus reservas y citas programadas
            </p>
            <button
              onClick={() => navigate("/mis-reservas")}
              style={{
                background: "rgba(255, 255, 255, 0.15)",
                backdropFilter: "blur(10px)",
                border: "1px solid rgba(255, 255, 255, 0.2)",
                color: "white",
                padding: "0.75rem 1.5rem",
                borderRadius: "10px",
                cursor: "pointer",
                fontSize: "1rem",
                fontWeight: "500",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                width: "100%",
                transition: "all 0.2s ease",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "rgba(255, 255, 255, 0.25)";
                e.currentTarget.style.transform = "translateY(-1px)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "rgba(255, 255, 255, 0.15)";
                e.currentTarget.style.transform = "translateY(0)";
              }}
            >
              <span>Ver mis reservas</span>
              <span
                style={{
                  background: "rgba(255, 255, 255, 0.3)",
                  borderRadius: "20px",
                  padding: "0.25rem 0.75rem",
                  fontSize: "0.85rem",
                  fontWeight: "600",
                }}
              >
                →
              </span>
            </button>
          </div>
        )}

        {/* Actions */}
        <div
          style={{
            display: "flex",
            gap: "1rem",
            justifyContent: "center",
            flexWrap: "wrap",
          }}
        >
          <button
            style={{
              padding: "0.75rem 1.5rem",
              borderRadius: 8,
              background: "#e53e3e",
              color: "#fff",
              border: "none",
              cursor: "pointer",
              fontSize: "1rem",
              fontWeight: "500",
            }}
            onClick={handleLogout}
          >
            Cerrar Sesión
          </button>
        </div>
      </div>
      {selectedPreviewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedPreviewImage(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Foto ampliada"
            className="relative"
          >
            <button
              type="button"
              aria-label="Cerrar foto ampliada"
              onClick={() => setSelectedPreviewImage(null)}
              className="absolute -right-2 -top-2 z-10 rounded-full bg-white px-3 py-1 text-xl font-bold text-slate-800 shadow-lg hover:bg-slate-100"
            >
              ×
            </button>
            <img
              src={selectedPreviewImage}
              alt="Foto ampliada del perfil"
              className="max-h-[85vh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default ProfilePage;
