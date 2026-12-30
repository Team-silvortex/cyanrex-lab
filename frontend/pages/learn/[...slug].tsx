import Link from "next/link";
import { useRouter } from "next/router";

import SidebarLayout from "../../src/components/SidebarLayout";
import { courseEditorUrl } from "../../src/domainPacks/teachingViews";
import CourseReader from "../../src/features/learning/CourseReader";
import { courseRoute } from "../../src/features/learning/courseDocument";
import { useI18n } from "../../src/i18n/context";

export default function CourseDocumentPage() {
  const { t } = useI18n();
  const router = useRouter();
  const value = router.query.slug;
  const slug = Array.isArray(value) && value.every((part) => /^[a-z0-9-]+$/i.test(part)) ? value.join("/") : "";
  const editorUrl = courseEditorUrl(courseRoute(slug).slug);

  return (
    <SidebarLayout title={t("learn.slugTitle")}>
      <section className="panel course-reader">
        {router.isReady && <CourseReader slug={slug} />}
        {editorUrl && (
          <div className="row" style={{ marginTop: 20 }}>
            <Link href={editorUrl} className="button-link">
              {t("learn.openEditor")}
            </Link>
          </div>
        )}
        {slug && <p className="meta document-path">{slug}</p>}
      </section>
    </SidebarLayout>
  );
}
