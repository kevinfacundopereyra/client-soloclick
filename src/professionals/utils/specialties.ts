export const SPECIALTY_OPTIONS = [
  { value: "Barbería", label: "Barbería", aliases: ["Barbería"] },
  { value: "Peluquería", label: "Peluquería", aliases: ["Peluquería"] },
  {
    value: "Manicura",
    label: "Manicure",
    aliases: ["Manicura", "Manicura/Pedicura"],
  },
  { value: "Plomería", label: "Plomería", aliases: ["Plomería", "Plomero"] },
  {
    value: "Electricidad",
    label: "Electricidad",
    aliases: ["Electricidad", "Electricista"],
  },
  {
    value: "Servicio Técnico",
    label: "Servicio Técnico",
    aliases: ["Servicio Técnico", "Técnico"],
  },
] as const;

const normalizeSpecialty = (specialty: string) =>
  specialty.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

export const matchesSpecialty = (
  professionalSpecialty: string,
  selectedSpecialty: string,
) => {
  const normalizedSelected = normalizeSpecialty(selectedSpecialty);
  const selectedOption = SPECIALTY_OPTIONS.find(
    (option) =>
      normalizeSpecialty(option.value) === normalizedSelected ||
      option.aliases.some(
        (alias) => normalizeSpecialty(alias) === normalizedSelected,
      ),
  );
  const aliases = selectedOption?.aliases || [selectedSpecialty];
  const normalizedProfessional = normalizeSpecialty(professionalSpecialty);

  return aliases.some((alias) =>
    normalizedProfessional.includes(normalizeSpecialty(alias)),
  );
};

export const matchesSpecialtySearch = (
  professionalSpecialty: string,
  searchText: string,
) => {
  const normalizedSearch = normalizeSpecialty(searchText);
  if (!normalizedSearch) return false;

  const matchingOption = SPECIALTY_OPTIONS.find((option) =>
    option.aliases.some((alias) =>
      normalizeSpecialty(alias).startsWith(normalizedSearch),
    ),
  );

  return Boolean(
    matchingOption &&
      matchesSpecialty(professionalSpecialty, matchingOption.value),
  );
};
