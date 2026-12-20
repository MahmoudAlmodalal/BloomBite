import { CatalogPage, type CatalogRoute } from "@/components/catalog/catalog-page";

export default function Page(props: CatalogRoute) {
  return <CatalogPage {...props} lang="ar" dark={false} />;
}
