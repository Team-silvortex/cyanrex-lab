export const DOCS_LINK_STYLE = {
  textDecoration: "none",
  border: "1px solid var(--input-line)",
  borderRadius: 10,
  padding: "10px 14px",
  background: "var(--panel)",
  color: "var(--accent)",
};

export const DOCS_QUICK_LINKS = [
  { href: "/learn/teacher-guide", titleKey: "settings.docsTeacherGuide" },
  { href: "/learn/student-guide", titleKey: "settings.docsStudentGuide" },
  { href: "/learn/concepts", titleKey: "settings.docsConcepts" },
  { href: "/learn/labs/01-first-program", titleKey: "settings.docsFirstLab" },
] as const;
