const MAX_COMPRESSED_IMAGE_BYTES = 150_000;

export const compressImageToBase64 = (
  file: File,
  maxWidth = 800,
  quality = 0.75,
): Promise<string> =>
  new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("El archivo seleccionado no es una imagen."));
      return;
    }
    if (!Number.isFinite(maxWidth) || maxWidth <= 0) {
      reject(new Error("El ancho máximo de la imagen debe ser mayor a cero."));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      try {
        const sourceWidth = image.naturalWidth;
        const sourceHeight = image.naturalHeight;
        if (!sourceWidth || !sourceHeight) {
          reject(new Error("No se pudieron leer las dimensiones de la imagen."));
          return;
        }

        const preferredQuality = Number.isFinite(quality)
          ? Math.min(1, Math.max(0.1, quality))
          : 0.75;
        const qualities = [
          ...new Set(
            [preferredQuality, 0.65, 0.55, 0.45, 0.35, 0.25].map((value) =>
              Math.min(preferredQuality, value),
            ),
          ),
        ];
        let width = Math.max(1, Math.min(sourceWidth, Math.floor(maxWidth)));
        let height = Math.max(
          1,
          Math.round(sourceHeight * (width / sourceWidth)),
        );
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("El navegador no pudo preparar la imagen."));
          return;
        }

        for (let attempt = 0; attempt < 16; attempt += 1) {
          canvas.width = width;
          canvas.height = height;
          context.fillStyle = "#fff";
          context.fillRect(0, 0, width, height);
          context.drawImage(image, 0, 0, width, height);

          for (const currentQuality of qualities) {
            const dataUrl = canvas.toDataURL("image/jpeg", currentQuality);
            const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
            const padding = base64.endsWith("==")
              ? 2
              : base64.endsWith("=")
                ? 1
                : 0;
            const imageBytes = Math.floor((base64.length * 3) / 4) - padding;
            if (imageBytes < MAX_COMPRESSED_IMAGE_BYTES) {
              resolve(dataUrl);
              return;
            }
          }

          if (width === 1 && height === 1) break;
          width = Math.max(1, Math.floor(width * 0.8));
          height = Math.max(1, Math.floor(height * 0.8));
        }

        reject(
          new Error("No se pudo comprimir la imagen por debajo de 150 KB."),
        );
      } catch (error) {
        reject(
          error instanceof Error
            ? error
            : new Error("No se pudo comprimir la imagen."),
        );
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("No se pudo cargar la imagen seleccionada."));
    };
    image.src = objectUrl;
  });
