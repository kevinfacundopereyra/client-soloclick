import React, { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { fetchProfessionalById } from "../services/professionalsService";
import { servicesService } from "../../services/servicesService";
import type { Professional } from "../components/ProfessionalCard";
import type { Service } from "../../services/servicesService";
import { authService } from "../../services/authService"; // Importación de tu servicio de autenticación
import { API_CONFIG } from "../../config/api"; // Importación de configuración de API
import profileService from "../../services/profileService";
import { compressImageToBase64 } from "../../utils/imageUtils";

// 🚨 NUEVOS IMPORTS para reseñas
import type { Review as ReviewType } from "../../services/reviewsService";
import { reviewsService } from "../../services/reviewsService";
// 1. IMPORTAR EL MAPA
import InteractiveMap from "../../components/ProfessionalDetailMap";
import ReviewForm from "../../components/ReviewForm";

const ProfessionalDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [professional, setProfessional] = useState<Professional | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 🚨 ESTADO PARA LAS RESEÑAS
  const [reviews, setReviews] = useState<ReviewType[]>([]);
  const [gallerySaving, setGallerySaving] = useState(false);
  const [galleryError, setGalleryError] = useState("");
  const [selectedGalleryImage, setSelectedGalleryImage] = useState<string | null>(
    null,
  );
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // 🚨 FUNCIÓN UNIFICADA PARA CARGAR TODOS LOS DATOS (usamos useCallback para eficiencia)
  const loadProfessionalData = useCallback(async () => {
    if (!id) return;
    try {
      setLoading(true);
      setError(null);

      const [professionalData, servicesData, reviewsData] = await Promise.all([
        fetchProfessionalById(id),
        servicesService.getServicesByProfessional(id),
        // 🚨 1. Llama al nuevo endpoint de reseñas
        reviewsService.getReviewsByProfessional(id),
      ]);

      setProfessional(professionalData);
      setServices(servicesData);
      setReviews(reviewsData); // 🚨 2. Guarda las reseñas en el estado
    } catch (err: any) {
      console.error("❌ Error cargando datos del perfil:", err);
      setError("Error al cargar la información del profesional y sus reseñas.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadProfessionalData();
  }, [loadProfessionalData]); // Dependencia del useCallback

  // 🚨 FUNCIÓN DE ENVÍO DE RESEÑA (ACTUALIZADA Y CORREGIDA)
  const handleReviewSubmit = async (data: {
    rating: number;
    comment: string;
  }) => {
    const professionalId = professional?.id;
    const userToken = authService.getToken();

    if (!professionalId) {
      throw new Error("No se pudo obtener el ID del profesional.");
    }
    if (!userToken) {
      // Usamos navigate si no está logueado
      navigate("/login");
      throw new Error("Debes iniciar sesión para dejar una reseña.");
    }

    const API_URL = `${API_CONFIG.BASE_URL}/reviews`;

    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        professionalId: professionalId,
        rating: data.rating,
        comment: data.comment,
      }),
    });

    if (response.ok) {
      // 🚨 3. Recarga los datos (incluyendo las nuevas reseñas) tras el éxito
      await loadProfessionalData();
      return;
    }

    let errorMessage = "Error al guardar la reseña. Inténtalo de nuevo.";
    try {
      const errorData = await response.json();
      errorMessage = errorData.message || errorData.error || errorMessage;
    } catch (e) {
      console.error(
        "Error inesperado del servidor. HTTP Status:",
        response.status
      );
      errorMessage = `Error del servidor (${response.status}). Revisa la consola del backend.`;
    }

    throw new Error(errorMessage);
  };

  const handleBookService = () => {
    navigate(`/reservar/servicios/${id}`);
  };

  const currentUser = authService.getCurrentUser();
  const currentUserId = currentUser?._id || currentUser?.id || currentUser?.userId;
  const professionalId = professional?._id || professional?.id;
  const isProfileOwner =
    currentUser?.userType === "professional" &&
    !!currentUserId &&
    !!professionalId &&
    String(currentUserId) === String(professionalId);

  const persistGalleryImages = async (images: string[]) => {
    const response = await profileService.updateProfileImages(images);
    if (!response.success) {
      throw new Error(response.message || "No se pudo actualizar la galería.");
    }
    const savedImages = response.profile?.images ?? images;
    setProfessional((current) =>
      current ? { ...current, images: savedImages } : current,
    );
  };

  const handleGalleryFiles = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (!files.length || !professional || !isProfileOwner) return;

    setGallerySaving(true);
    setGalleryError("");
    try {
      const newImages = await Promise.all(
        files.map((file) => compressImageToBase64(file)),
      );
      await persistGalleryImages([...(professional.images ?? []), ...newImages]);
    } catch (uploadError) {
      setGalleryError(
        uploadError instanceof Error
          ? uploadError.message
          : "No se pudieron guardar las imágenes.",
      );
    } finally {
      setGallerySaving(false);
    }
  };

  const handleRemoveGalleryImage = async (imageIndex: number) => {
    if (!professional || !isProfileOwner || gallerySaving) return;
    setGallerySaving(true);
    setGalleryError("");
    try {
      await persistGalleryImages(
        (professional.images ?? []).filter((_, index) => index !== imageIndex),
      );
    } catch (updateError) {
      setGalleryError(
        updateError instanceof Error
          ? updateError.message
          : "No se pudo eliminar la imagen.",
      );
    } finally {
      setGallerySaving(false);
    }
  };

  if (loading) {
    // ... (Tu JSX de carga) ...
    return (
      <div
        style={{
          minHeight: "100vh",
          background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div
          style={{ color: "white", fontSize: "1.2rem", textAlign: "center" }}
        >
          Cargando información del profesional...
        </div>
      </div>
    );
  }

  if (error || !professional) {
    // ... (Tu JSX de error) ...
    return (
      <div
        style={{
          minHeight: "100vh",
          background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "column",
          padding: "2rem",
        }}
      >
        <div
          style={{
            color: "white",
            fontSize: "1.2rem",
            textAlign: "center",
            marginBottom: "2rem",
          }}
        >
          {error || "Profesional no encontrado"}
        </div>
        <button
          onClick={() => navigate(-1)}
          style={{
            background: "rgba(255, 255, 255, 0.2)",
            border: "1px solid rgba(255, 255, 255, 0.3)",
            color: "white",
            padding: "0.75rem 1.5rem",
            borderRadius: "25px",
            cursor: "pointer",
            fontSize: "1rem",
          }}
        >
          ← Volver
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
        padding: "2rem 0",
      }}
    >
      <div style={{ maxWidth: "800px", margin: "0 auto", padding: "0 2rem" }}>
        <div
          style={{
            background: "white",
            borderRadius: "20px",
            overflow: "hidden",
            boxShadow: "0 10px 30px rgba(0, 0, 0, 0.3)",
            marginBottom: "2rem",
          }}
        >
          {/* ... Header y Cuerpo del Profesional (sin cambios) ... */}
          <div
            style={{
              position: "relative",
              background: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
              padding: "2rem",
              color: "white",
              textAlign: "center",
            }}
          >
            {/* Botón en esquina superior derecha que redirige al inicio */}
            <button
              onClick={() => navigate("/")}
              style={{
                position: "absolute",
                top: 12,
                right: 12,
                background: "rgba(255, 255, 255, 0.12)",
                border: "1px solid rgba(255, 255, 255, 0.25)",
                color: "white",
                padding: "0.45rem 1rem",
                borderRadius: 20,
                cursor: "pointer",
                fontWeight: 600,
                zIndex: 1000,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              Volver al inicio
            </button>
            <div
              style={{
                position: "relative",
                width: "80px",
                height: "80px",
                borderRadius: "50%",
                background: "white",
                color: "#667eea",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "2rem",
                fontWeight: "bold",
                marginBottom: "1rem",
                overflow: "hidden",
              }}
            >
              {professional.profileImage || professional.avatarUrl ? (
                <img
                  src={professional.profileImage || professional.avatarUrl}
                  alt={`Foto de ${professional.name}`}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                  }}
                />
              ) : (
                professional.name.substring(0, 2).toUpperCase()
              )}
            </div>
            <h1 style={{ fontSize: "2rem", margin: "0 0 0.5rem 0" }}>
              {professional.name}
            </h1>
            <p style={{ opacity: 0.9, margin: 0 }}>{professional.specialty}</p>
          </div>

          <div style={{ padding: "2rem" }}>
            {/* Sección de Información y Estadísticas (sin cambios) */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "1.5rem",
                marginBottom: "2rem",
              }}
            >
              <div>
                <h3 style={{ margin: "0 0 1rem 0" }}>Información</h3>
                <p>
                  <strong>Ciudad:</strong> {professional.city}
                </p>
                <p>
                  <strong>Teléfono:</strong> {professional.phone}
                </p>
                <p>
                  <strong>Email:</strong> {professional.email}
                </p>
              </div>
              <div>
                <h3 style={{ margin: "0 0 1rem 0" }}>Estadísticas</h3>
                <p>
                  <strong>Servicios disponibles:</strong> {services.length}
                </p>
                <p>
                  <strong>Especialidad:</strong> {professional.specialty}
                </p>
              </div>
            </div>

            {(isProfileOwner || (professional.images?.length ?? 0) > 0) && (
              <section className="mb-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <h2 className="text-xl font-extrabold text-slate-900">
                      {isProfileOwner
                        ? "Fotos de mi local y trabajos"
                        : "Nuestro local y trabajos realizados"}
                    </h2>
                    {isProfileOwner && (
                      <p className="mt-1 text-sm text-slate-500">
                        Mostrá tu espacio y algunos de tus trabajos.
                      </p>
                    )}
                  </div>
                  {isProfileOwner && (
                    <>
                      <input
                        ref={galleryInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleGalleryFiles}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={gallerySaving}
                        onClick={() => galleryInputRef.current?.click()}
                        className="rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-violet-800 disabled:cursor-wait disabled:opacity-60"
                      >
                        {gallerySaving ? "Guardando..." : "+ Agregar fotos"}
                      </button>
                    </>
                  )}
                </div>

                {galleryError && (
                  <p
                    role="alert"
                    className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                  >
                    {galleryError}
                  </p>
                )}

                {(professional.images?.length ?? 0) > 0 ? (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {professional.images?.map((image, index) => (
                      <div
                        key={`${index}-${image.slice(0, 24)}`}
                        className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-sm"
                      >
                        <button
                          type="button"
                          aria-label={`Ampliar foto ${index + 1}`}
                          onClick={() => setSelectedGalleryImage(image)}
                          className="block aspect-square w-full overflow-hidden"
                        >
                          <img
                            src={image}
                            alt={`Local o trabajo realizado ${index + 1}`}
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                          />
                        </button>
                        {isProfileOwner && (
                          <button
                            type="button"
                            disabled={gallerySaving}
                            onClick={() => void handleRemoveGalleryImage(index)}
                            className="absolute right-2 top-2 rounded-lg bg-slate-950/70 px-2.5 py-1.5 text-xs font-bold text-white transition hover:bg-red-600 disabled:opacity-60"
                          >
                            Eliminar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  isProfileOwner && (
                    <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
                      Todavía no agregaste fotos a tu galería.
                    </p>
                  )
                )}
              </section>
            )}

            {/* Sección de Servicios Disponibles (sin cambios) */}
            <div style={{ marginBottom: "2rem" }}>
              <h3 style={{ textAlign: "center", margin: "0 0 1.5rem 0" }}>
                Servicios Disponibles
              </h3>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "1rem",
                }}
              >
                {services.map((service) => (
                  <div
                    key={service.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      background: "#f8f9fa",
                      padding: "1rem",
                      borderRadius: "8px",
                      marginBottom: "0.5rem",
                    }}
                  >
                    <div>
                      <h4 style={{ margin: 0 }}>{service.name}</h4>
                      <p style={{ margin: "0.25rem 0 0 0", color: "#6c757d" }}>
                        {service.description}
                      </p>
                      <span style={{ fontSize: "0.9rem", color: "#6c757d" }}>
                        🕒 {service.duration} min
                      </span>
                    </div>
                    <div style={{ color: "#667eea", fontWeight: "bold" }}>
                      ${service.price.toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Botón de reservar (sin cambios) */}
            {services.some((s) => s.isActive) && (
              <div style={{ textAlign: "center", marginBottom: "2rem" }}>
                <button
                  onClick={handleBookService}
                  style={{
                    background:
                      "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
                    color: "white",
                    border: "none",
                    padding: "0.8rem 2.5rem",
                    borderRadius: "50px",
                    fontSize: "1.1rem",
                    fontWeight: "bold",
                    cursor: "pointer",
                  }}
                >
                  Reservar Cita
                </button>
              </div>
            )}

            {/* ✅ SECCIÓN DEL MAPA (sin cambios) */}
            <div
              className="map-section"
              style={{ borderTop: "1px solid #eee", paddingTop: "2rem" }}
            >
              <h3 style={{ textAlign: "center", margin: "0 0 1.5rem 0" }}>
                Ubicación
              </h3>
              {professional.locations && professional.locations.length > 0 ? (
                <InteractiveMap professional={professional} />
              ) : (
                <div
                  style={{
                    textAlign: "center",
                    color: "#6c757d",
                    padding: "1rem",
                    background: "#f8f9fa",
                    borderRadius: "8px",
                  }}
                >
                  Este profesional no ha registrado ninguna ubicación.
                </div>
              )}
            </div>

            {/* --- SECCIÓN DE RESEÑAS (NUEVA) --- */}
            <div
              className="reviews-list-section"
              style={{ borderTop: "1px solid #eee", paddingTop: "2rem" }}
            >
              <h3 style={{ margin: "0 0 1.5rem 0" }}>
                Opiniones de clientes ({reviews.length})
              </h3>

              {reviews.length > 0 ? (
                reviews.map((review) => (
                  <div
                    key={review._id}
                    style={{
                      border: "1px solid #e9ecef",
                      padding: "1rem",
                      borderRadius: "8px",
                      marginBottom: "1rem",
                      background: "#f8f9fa",
                    }}
                  >
                    <div
                      style={{
                        fontWeight: "bold",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <span>{review.userName || "Usuario Anónimo"}</span>
                      <span style={{ color: "#f59e0b", fontSize: "1.2rem" }}>
                        {Array(review.rating).fill("★").join("")}
                      </span>
                    </div>
                    <p style={{ margin: "0.5rem 0" }}>{review.comment}</p>
                    <small style={{ color: "#6c757d" }}>
                      {review.createdAt
                        ? `Enviado el: ${new Date(
                            review.createdAt
                          ).toLocaleDateString()}`
                        : ""}
                    </small>
                  </div>
                ))
              ) : (
                <p style={{ color: "#6c757d" }}>
                  Aún no hay reseñas para este profesional. ¡Sé el primero!
                </p>
              )}
            </div>

            {/* Sección del Formulario de Reseñas (sin cambios en la llamada) */}
            <div
              className="review-section"
              style={{ borderTop: "1px solid #eee", paddingTop: "2rem" }}
            >
              {professional && (
                <ReviewForm
                  key={professional.id}
                  professionalName={professional.name}
                  onSubmit={handleReviewSubmit}
                />
              )}
            </div>
          </div>
        </div>
      </div>
      {selectedGalleryImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedGalleryImage(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Foto ampliada"
            className="relative max-h-full max-w-5xl"
          >
            <button
              type="button"
              aria-label="Cerrar foto ampliada"
              onClick={() => setSelectedGalleryImage(null)}
              className="absolute -right-2 -top-2 z-10 rounded-full bg-white px-3 py-1 text-xl font-bold text-slate-800 shadow-lg hover:bg-slate-100"
            >
              ×
            </button>
            <img
              src={selectedGalleryImage}
              alt="Foto ampliada del local o de un trabajo realizado"
              className="max-h-[90vh] max-w-full rounded-xl object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </div>
  );
};
export default ProfessionalDetailPage;
