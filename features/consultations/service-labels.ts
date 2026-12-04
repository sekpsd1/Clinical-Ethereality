// The customer directory and the doctor queue display the same service specialties.
export const CONSULT_SERVICE_CATEGORIES = [
  { id: "gynecology", label: "สูตินรีแพทย์", href: "/consult?specialty=gynecology" },
  { id: "genetics", label: "พันธุศาสตร์", href: "/consult?specialty=genetics" }
] as const;
